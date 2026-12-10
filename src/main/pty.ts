import { chmodSync, existsSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export type TerminalOutputEvent =
  | { readonly type: 'data'; readonly data: string }
  | { readonly type: 'exit'; readonly exitCode: number }

export interface PtyDisposable {
  dispose(): void
}

export interface PtyProcess {
  readonly pid: number
  onData(listener: (data: string) => void): PtyDisposable
  onExit(listener: (event: { exitCode: number; signal?: number }) => void): PtyDisposable
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(signal?: string): void
}

export interface PtySpawnOptions {
  name: string
  cols: number
  rows: number
  cwd: string
  env: Record<string, string | undefined>
}

export type PtySpawnFn = (file: string, args: Array<string>, options: PtySpawnOptions) => PtyProcess

export interface TerminalEnsureInput {
  readonly id: string
  readonly cwd?: string | null
  readonly cols: number
  readonly rows: number
}

export interface TerminalSessionInfo {
  readonly id: string
  readonly pid: number
  readonly cwd: string
  readonly shell: string
}

export interface TerminalWriteResult {
  readonly ok: boolean
}

export interface TerminalKillResult {
  readonly killed: boolean
}

export interface TerminalManager {
  ensure(input: TerminalEnsureInput, launch?: TerminalLaunch): TerminalSessionInfo
  write(id: string, data: string): TerminalWriteResult
  resize(id: string, cols: number, rows: number): TerminalWriteResult
  kill(id: string): TerminalKillResult
  subscribe(id: string, signal?: AbortSignal): AsyncGenerator<TerminalOutputEvent>
  disposeAll(): void
}

interface TerminalLaunch {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly env: NodeJS.ProcessEnv
}

interface ManagedPty {
  readonly id: string
  readonly shell: string
  readonly cwd: string
  readonly process: PtyProcess
  cols: number
  rows: number
  exited: boolean
  exitCode: number | null
  chunks: Array<string>
  bufferedChars: number
  readonly listeners: Set<(event: TerminalOutputEvent) => void>
}

// Keep a bounded replay buffer (~256 KB of UTF-16 code units) so re-attaching restores recent output.
// 保留有界的回放缓冲区（约 256 KB 字符），以便切换 Session 或重连时恢复最近输出。
const MAX_BUFFERED_CHARS = 256 * 1024

const requireFromHere = createRequire(import.meta.url)
let spawnHelperChecked = false

function isPtyModule(value: unknown): value is { readonly spawn: PtySpawnFn } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'spawn' in value &&
    typeof value.spawn === 'function'
  )
}

function loadNodePtySpawn(): PtySpawnFn {
  ensureSpawnHelperExecutable()
  const mod: unknown = requireFromHere('@lydell/node-pty')
  if (!isPtyModule(mod)) {
    throw new Error('Failed to load @lydell/node-pty spawn export')
  }
  return mod.spawn
}

function ensureSpawnHelperExecutable(): void {
  if (spawnHelperChecked || process.platform === 'win32') {
    return
  }
  spawnHelperChecked = true

  try {
    const prebuildPkg = `@lydell/node-pty-${process.platform}-${process.arch}/package.json`
    const pkgDir = dirname(requireFromHere.resolve(prebuildPkg))
    const helperPath = join(
      pkgDir,
      'prebuilds',
      `${process.platform}-${process.arch}`,
      'spawn-helper'
    )
    if (!existsSync(helperPath)) {
      return
    }
    const mode = statSync(helperPath).mode
    if ((mode & 0o111) === 0) {
      chmodSync(helperPath, 0o755)
    }
  } catch {
    // Best-effort permission fix; @lydell/node-pty may use a custom path or fallback build.
    // 尽力修复可执行权限；@lydell/node-pty 在某些环境下可能使用自定义路径或回退构建。
  }
}

function resolveShell(): string {
  if (process.platform === 'win32') {
    return process.env['COMSPEC'] || 'powershell.exe'
  }
  const envShell = process.env['SHELL']
  if (envShell && existsSync(envShell)) {
    return envShell
  }
  return existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh'
}

function resolveWorkingDirectory(requested?: string | null): string {
  if (requested) {
    try {
      if (statSync(requested).isDirectory()) {
        return requested
      }
    } catch {
      // Fall back to home directory when the requested cwd is unavailable.
      // 请求的工作目录不存在或不可访问时，回退到用户主目录。
    }
  }
  return homedir()
}

function clampGridSize(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback
  }
  return Math.max(1, Math.floor(value))
}

function appendChunk(entry: ManagedPty, data: string): void {
  if (!data) {
    return
  }
  entry.chunks.push(data)
  entry.bufferedChars += data.length

  while (entry.bufferedChars > MAX_BUFFERED_CHARS && entry.chunks.length > 1) {
    const dropped = entry.chunks.shift()
    if (dropped) {
      entry.bufferedChars -= dropped.length
    }
  }
}

function notifyListeners(entry: ManagedPty, event: TerminalOutputEvent): void {
  for (const listener of entry.listeners) {
    listener(event)
  }
}

export function createTerminalManager(options?: { readonly spawn?: PtySpawnFn }): TerminalManager {
  const spawnPty = options?.spawn ?? loadNodePtySpawn()
  const entries = new Map<string, ManagedPty>()

  function ensure(input: TerminalEnsureInput, launch?: TerminalLaunch): TerminalSessionInfo {
    const cols = clampGridSize(input.cols, 80)
    const rows = clampGridSize(input.rows, 24)
    const existing = entries.get(input.id)

    if (existing && !existing.exited) {
      if (existing.cols !== cols || existing.rows !== rows) {
        existing.cols = cols
        existing.rows = rows
        existing.process.resize(cols, rows)
      }
      return {
        id: existing.id,
        pid: existing.process.pid,
        cwd: existing.cwd,
        shell: existing.shell
      }
    }

    const shell = launch?.command ?? resolveShell()
    const cwd = resolveWorkingDirectory(input.cwd)
    const env = {
      ...(launch?.env ?? process.env),
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor'
    }

    const proc = spawnPty(shell, [...(launch?.args ?? [])], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env
    })

    const entry: ManagedPty = {
      id: input.id,
      shell,
      cwd,
      process: proc,
      cols,
      rows,
      exited: false,
      exitCode: null,
      chunks: [],
      bufferedChars: 0,
      listeners: new Set()
    }
    entries.set(input.id, entry)

    proc.onData((data) => {
      appendChunk(entry, data)
      notifyListeners(entry, { type: 'data', data })
    })

    proc.onExit(({ exitCode }) => {
      entry.exited = true
      entry.exitCode = exitCode
      notifyListeners(entry, { type: 'exit', exitCode })
    })

    return {
      id: entry.id,
      pid: proc.pid,
      cwd: entry.cwd,
      shell: entry.shell
    }
  }

  function write(id: string, data: string): TerminalWriteResult {
    const entry = entries.get(id)
    if (!entry || entry.exited) {
      return { ok: false }
    }
    entry.process.write(data)
    return { ok: true }
  }

  function resize(id: string, cols: number, rows: number): TerminalWriteResult {
    const entry = entries.get(id)
    if (!entry || entry.exited) {
      return { ok: false }
    }
    const nextCols = clampGridSize(cols, entry.cols)
    const nextRows = clampGridSize(rows, entry.rows)
    if (entry.cols !== nextCols || entry.rows !== nextRows) {
      entry.cols = nextCols
      entry.rows = nextRows
      entry.process.resize(nextCols, nextRows)
    }
    return { ok: true }
  }

  function kill(id: string): TerminalKillResult {
    const entry = entries.get(id)
    if (!entry) {
      return { killed: false }
    }
    entries.delete(id)
    if (!entry.exited) {
      entry.exited = true
      entry.exitCode = 1
      notifyListeners(entry, { type: 'exit', exitCode: 1 })
      try {
        entry.process.kill()
      } catch {
        // Ignore ESRCH if the child already exited concurrently.
        // 若子进程刚好同时退出，忽略 ESRCH 异常。
      }
    }
    entry.listeners.clear()
    return { killed: true }
  }

  async function* subscribe(id: string, signal?: AbortSignal): AsyncGenerator<TerminalOutputEvent> {
    const entry = entries.get(id)
    if (!entry) {
      return
    }

    const queue: Array<TerminalOutputEvent> = entry.chunks.map((data) => ({ type: 'data', data }))
    if (entry.exited && entry.exitCode !== null) {
      queue.push({ type: 'exit', exitCode: entry.exitCode })
    }

    let wake: (() => void) | null = null
    let closed = signal?.aborted ?? false

    const flushWake = (): void => {
      const resolve = wake
      wake = null
      resolve?.()
    }

    const onEvent = (event: TerminalOutputEvent): void => {
      queue.push(event)
      flushWake()
    }

    const onAbort = (): void => {
      closed = true
      flushWake()
    }

    entry.listeners.add(onEvent)
    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      while (!closed) {
        while (queue.length > 0) {
          const next = queue.shift()
          if (next) {
            yield next
            if (next.type === 'exit') {
              return
            }
          }
        }
        if (entry.exited || !entries.has(id)) {
          return
        }
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    } finally {
      entry.listeners.delete(onEvent)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  function disposeAll(): void {
    for (const id of entries.keys()) {
      kill(id)
    }
  }

  return {
    ensure,
    write,
    resize,
    kill,
    subscribe,
    disposeAll
  }
}
