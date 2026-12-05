import { expect, mock, test } from 'bun:test'

interface Token {
  readonly text: string
}

const queued: Array<() => AsyncIterableIterator<Token>> = []

mock.module('./orpc', () => ({
  client: {
    agent: {
      stream: () => {
        const open = queued.shift()
        if (!open) {
          throw new Error('missing stream')
        }
        return open()
      }
    }
  }
}))

const { disposeAgentStream, getAgentStreamIsStreaming, getAgentStreamSnapshot, startAgentStream } =
  await import('./agent-stream')

function tokens(text: string, delayMs: number): AsyncGenerator<Token> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { text }
  })()
}

function failing(delayMs: number): AsyncGenerator<Token> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { text: 'stale' }
    throw new Error('late failure')
  })()
}

function pendingIterator(onReturn: () => void): AsyncIterableIterator<Token> {
  let resolveNext: ((result: IteratorResult<Token>) => void) | null = null
  const iterator: AsyncIterableIterator<Token> = {
    [Symbol.asyncIterator]() {
      return iterator
    },
    next() {
      return new Promise<IteratorResult<Token>>((resolve) => {
        resolveNext = resolve
      })
    },
    return() {
      onReturn()
      resolveNext?.({ done: true, value: undefined })
      resolveNext = null
      return Promise.resolve({ done: true, value: undefined })
    }
  }
  return iterator
}

test.serial('a slower earlier run cannot overwrite a later run', async () => {
  queued.push(
    () => tokens('first', 40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot()).toEqual({ phase: 'done', text: 'second' })
})

test.serial('a late failure cannot overwrite a newer result', async () => {
  queued.push(
    () => failing(40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot()).toEqual({ phase: 'done', text: 'second' })
})

test.serial('getAgentStreamIsStreaming reflects active stream phase', async () => {
  queued.push(() => tokens('ok', 20))

  const run = startAgentStream('hello')
  expect(getAgentStreamIsStreaming()).toEqual(true)

  await run
  expect(getAgentStreamIsStreaming()).toEqual(false)
})

test.serial('separate streamIds stay isolated and dispose cleanly', async () => {
  queued.push(
    () => tokens('main-reply', 10),
    () => tokens('side-reply', 10)
  )

  await Promise.all([
    startAgentStream('hello main', 'main'),
    startAgentStream('hello side', 'side-chat-1')
  ])

  expect(getAgentStreamSnapshot('main')).toEqual({ phase: 'done', text: 'main-reply' })
  expect(getAgentStreamSnapshot('side-chat-1')).toEqual({ phase: 'done', text: 'side-reply' })
  expect(getAgentStreamIsStreaming('side-chat-1')).toEqual(false)

  disposeAgentStream('side-chat-1')
  expect(getAgentStreamSnapshot('side-chat-1')).toEqual({ phase: 'idle' })
  expect(getAgentStreamSnapshot('main')).toEqual({ phase: 'done', text: 'main-reply' })
})

test.serial('disposeAgentStream immediately closes a pending iterator', async () => {
  let closed = false
  queued.push(() => pendingIterator(() => (closed = true)))

  const run = startAgentStream('stalled', 'panel-1')
  await Promise.resolve()
  disposeAgentStream('panel-1')
  await run

  expect(closed).toEqual(true)
  expect(getAgentStreamSnapshot('panel-1')).toEqual({ phase: 'idle' })
})

test.serial('starting a new run immediately closes the previous pending iterator', async () => {
  let closed = false
  queued.push(
    () => pendingIterator(() => (closed = true)),
    () => tokens('fresh', 5)
  )

  const first = startAgentStream('first', 'panel-2')
  await Promise.resolve()
  const second = startAgentStream('second', 'panel-2')
  await Promise.all([first, second])

  expect(closed).toEqual(true)
  expect(getAgentStreamSnapshot('panel-2')).toEqual({ phase: 'done', text: 'fresh' })
})
