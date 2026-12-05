import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTerminalManager } from './pty'
import type { PtyProcess, PtySpawnOptions, TerminalOutputEvent } from './pty'

interface FakePtyControls {
  readonly process: PtyProcess
  readonly writes: Array<string>
  readonly resizes: Array<{ readonly cols: number; readonly rows: number }>
  readonly killedSignals: Array<string | undefined>
  readonly emitData: (data: string) => void
  readonly emitExit: (exitCode: number) => void
}

function createFakePty(pid: number): FakePtyControls {
  const dataListeners = new Set<(data: string) => void>()
  const exitListeners = new Set<(event: { exitCode: number }) => void>()
  const writes: Array<string> = []
  const resizes: Array<{ cols: number; rows: number }> = []
  const killedSignals: Array<string | undefined> = []

  return {
    writes,
    resizes,
    killedSignals,
    emitData(data: string) {
      for (const listener of dataListeners) {
        listener(data)
      }
    },
    emitExit(exitCode: number) {
      for (const listener of exitListeners) {
        listener({ exitCode })
      }
    },
    process: {
      pid,
      onData(listener) {
        dataListeners.add(listener)
        return {
          dispose() {
            dataListeners.delete(listener)
          }
        }
      },
      onExit(listener) {
        exitListeners.add(listener)
        return {
          dispose() {
            exitListeners.delete(listener)
          }
        }
      },
      write(data) {
        writes.push(data)
      },
      resize(cols, rows) {
        resizes.push({ cols, rows })
      },
      kill(signal) {
        killedSignals.push(signal)
      }
    }
  }
}

test('createTerminalManager ensure is idempotent and falls back to homedir on missing cwd', () => {
  const spawned: Array<{ readonly options: PtySpawnOptions; readonly fake: FakePtyControls }> = []
  let nextPid = 100
  const manager = createTerminalManager({
    spawn(_file, _args, options) {
      const fake = createFakePty(nextPid++)
      spawned.push({ options, fake })
      return fake.process
    }
  })

  const missingCwd = join(tmpdir(), `missing-pty-cwd-${Date.now()}`)
  const first = manager.ensure({ id: 'sess:term-1', cwd: missingCwd, cols: 80, rows: 24 })
  expect(first.pid).toEqual(100)
  expect(first.cwd).toEqual(homedir())
  expect(spawned.length).toEqual(1)

  // Calling ensure again with new dimensions resizes instead of spawning a second PTY.
  // 再次对存活终端调用 ensure 时仅调整尺寸，不重复拉起新进程。
  const second = manager.ensure({ id: 'sess:term-1', cwd: missingCwd, cols: 120, rows: 36 })
  expect(second.pid).toEqual(100)
  expect(spawned.length).toEqual(1)
  expect(spawned[0].fake.resizes).toEqual([{ cols: 120, rows: 36 }])

  manager.disposeAll()
})

test('createTerminalManager ensure uses requested directory when it exists', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-pty-'))
  try {
    const manager = createTerminalManager({
      spawn(_file, _args, options) {
        expect(options.cwd).toEqual(dir)
        return createFakePty(200).process
      }
    })

    const info = manager.ensure({ id: 'sess:term-1', cwd: dir, cols: 80, rows: 24 })
    expect(info.cwd).toEqual(dir)
    manager.disposeAll()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('createTerminalManager write, resize, subscribe replay, live stream, and exit', async () => {
  const fake = createFakePty(300)
  const manager = createTerminalManager({
    spawn() {
      return fake.process
    }
  })

  manager.ensure({ id: 'sess:term-1', cols: 80, rows: 24 })
  expect(manager.write('sess:term-1', 'ls\r')).toEqual({ ok: true })
  expect(manager.resize('sess:term-1', 100, 30)).toEqual({ ok: true })
  expect(fake.writes).toEqual(['ls\r'])
  expect(fake.resizes).toEqual([{ cols: 100, rows: 30 }])

  // Emit buffered output before subscribing.
  // 在订阅前先产生一段输出，验证回放缓冲。
  fake.emitData('hello ')

  const controller = new AbortController()
  const collected: Array<TerminalOutputEvent> = []
  const reader = (async () => {
    for await (const event of manager.subscribe('sess:term-1', controller.signal)) {
      collected.push(event)
    }
  })()

  // Yield microtasks so subscribe registers its listener, then emit live output & exit.
  // 让出微任务以完成监听注册，再发送实时输出与退出事件。
  await Promise.resolve()
  fake.emitData('world')
  fake.emitExit(0)
  await reader

  expect(collected).toEqual([
    { type: 'data', data: 'hello ' },
    { type: 'data', data: 'world' },
    { type: 'exit', exitCode: 0 }
  ])

  expect(manager.write('sess:term-1', 'pwd\r')).toEqual({ ok: false })
})

test('createTerminalManager kill and disposeAll clean up terminals', () => {
  const fakes: Array<FakePtyControls> = []
  let pid = 400
  const manager = createTerminalManager({
    spawn() {
      const fake = createFakePty(pid++)
      fakes.push(fake)
      return fake.process
    }
  })

  manager.ensure({ id: 'a', cols: 80, rows: 24 })
  manager.ensure({ id: 'b', cols: 80, rows: 24 })

  expect(manager.kill('a')).toEqual({ killed: true })
  expect(manager.kill('a')).toEqual({ killed: false })
  expect(fakes[0].killedSignals.length).toEqual(1)

  manager.disposeAll()
  expect(fakes[1].killedSignals.length).toEqual(1)
})
