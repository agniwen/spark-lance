import { expect, mock, test } from 'bun:test'
import { createAgentTurn, finishAgentTurn } from '../../../shared/agent-turn'
import type { AgentEventDto, AgentHistoryEventDto } from '../../../shared/contract'

const histories: Array<AsyncGenerator<AgentHistoryEventDto>> = []
const queued: Array<() => AsyncIterableIterator<AgentEventDto>> = []

mock.module('./orpc', () => ({
  client: {
    agent: {
      history: () => {
        const history = histories.shift()
        if (!history) {
          throw new Error('Unexpected history request')
        }
        return Promise.resolve(history)
      },
      stream: () => {
        const open = queued.shift()
        if (!open) {
          throw new Error('missing stream')
        }
        return open()
      },
      cancel: () => Promise.resolve({ cancelled: true }),
      respondPermission: () => Promise.resolve({ resolved: true }),
      dispose: () => Promise.resolve({ disposed: true })
    }
  }
}))

const {
  subscribeAgentStream,
  disposeAgentStream,
  getAgentStreamIsStreaming,
  getAgentStreamSnapshot,
  getQuestionSessions,
  subscribeQuestionSessions,
  startAgentStream
} = await import('./agent-stream')

function tokens(text: string, delayMs: number): AsyncGenerator<AgentEventDto> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { type: 'text', text }
  })()
}

function richEvents(): AsyncGenerator<AgentEventDto> {
  return (async function* () {
    yield { type: 'status', phase: 'ready', stopReason: null }
    yield { type: 'thought', text: 'Step 1' }
    yield {
      type: 'tool_call',
      toolCallId: 't-1',
      title: 'Inspecting files',
      kind: 'read',
      status: 'in_progress'
    }
    yield {
      type: 'tool_call',
      toolCallId: 't-1',
      title: 'Inspecting files',
      kind: 'read',
      status: 'completed'
    }
    yield { type: 'text', text: 'Done!' }
    yield { type: 'status', phase: 'completed', stopReason: 'end_turn' }
  })()
}

function failing(delayMs: number): AsyncGenerator<AgentEventDto> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { type: 'text', text: 'stale' }
    throw new Error('late failure')
  })()
}

function pendingIterator(onReturn: () => void): AsyncIterableIterator<AgentEventDto> {
  let resolveNext: ((result: IteratorResult<AgentEventDto>) => void) | null = null
  const iterator: AsyncIterableIterator<AgentEventDto> = {
    [Symbol.asyncIterator]() {
      return iterator
    },
    next() {
      return new Promise<IteratorResult<AgentEventDto>>((resolve) => {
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
  disposeAgentStream('main')
  queued.push(
    () => tokens('first', 40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot().phase).toEqual('done')
  expect(getAgentStreamSnapshot().text).toEqual('second')
})

test.serial('a late failure cannot overwrite a newer result', async () => {
  disposeAgentStream('main')
  queued.push(
    () => failing(40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot().phase).toEqual('done')
  expect(getAgentStreamSnapshot().text).toEqual('second')
})

test.serial('getAgentStreamIsStreaming reflects active stream phase', async () => {
  disposeAgentStream('main')
  queued.push(() => tokens('ok', 20))

  const run = startAgentStream('hello')
  expect(getAgentStreamIsStreaming()).toEqual(true)

  await run
  expect(getAgentStreamIsStreaming()).toEqual(false)
})

test.serial('separate streamIds stay isolated and dispose cleanly', async () => {
  disposeAgentStream('main')
  queued.push(
    () => tokens('main-reply', 10),
    () => tokens('side-reply', 10)
  )

  await Promise.all([
    startAgentStream('hello main', 'main'),
    startAgentStream('hello side', 'side-chat-1')
  ])

  expect(getAgentStreamSnapshot('main').phase).toEqual('done')
  expect(getAgentStreamSnapshot('main').text).toEqual('main-reply')
  expect(getAgentStreamSnapshot('side-chat-1').phase).toEqual('done')
  expect(getAgentStreamSnapshot('side-chat-1').text).toEqual('side-reply')
  expect(getAgentStreamIsStreaming('side-chat-1')).toEqual(false)

  disposeAgentStream('side-chat-1')
  expect(getAgentStreamSnapshot('side-chat-1')).toEqual({ phase: 'idle', turns: [], text: '' })
  expect(getAgentStreamSnapshot('main').text).toEqual('main-reply')
})

test.serial('upserts tool calls and accumulates thoughts across turns', async () => {
  queued.push(() => richEvents())
  await startAgentStream('inspect repo', 'panel-rich')
  const snap = getAgentStreamSnapshot('panel-rich')
  expect(snap.phase).toEqual('done')
  expect(snap.turns.length).toEqual(1)
  expect(snap.turns[0]?.parts).toEqual([
    { type: 'thought', text: 'Step 1' },
    {
      type: 'tool_call',
      toolCallId: 't-1',
      title: 'Inspecting files',
      kind: 'read',
      status: 'completed'
    },
    { type: 'text', text: 'Done!' }
  ])
  disposeAgentStream('panel-rich')
})

test.serial('disposeAgentStream immediately closes a pending iterator', async () => {
  let closed = false
  queued.push(() => pendingIterator(() => (closed = true)))

  const run = startAgentStream('stalled', 'panel-1')
  await Promise.resolve()
  disposeAgentStream('panel-1')
  await run

  expect(closed).toEqual(true)
  expect(getAgentStreamSnapshot('panel-1')).toEqual({ phase: 'idle', turns: [], text: '' })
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
  expect(getAgentStreamSnapshot('panel-2').phase).toEqual('done')
  expect(getAgentStreamSnapshot('panel-2').text).toEqual('fresh')
  disposeAgentStream('panel-2')
})

test.serial(
  'a fresh panel subscription restores history once and continues the in-flight turn',
  async () => {
    const streamId = 'session-reload:side-chat-1'
    const existing = finishAgentTurn(createAgentTurn('first', 'old prompt', 'codex'))
    const inProgress = createAgentTurn('second', 'next prompt', 'codex')
    async function* restore(): AsyncGenerator<AgentHistoryEventDto> {
      yield {
        type: 'history',
        turns: [existing, { ...inProgress, parts: [{ type: 'text', text: 'partial' }] }]
      }
      yield { type: 'text', text: ' reply' }
    }
    histories.push(restore())
    const done = Promise.withResolvers<void>()
    const unsubscribe = subscribeAgentStream(() => {
      if (getAgentStreamSnapshot(streamId).phase === 'done') {
        done.resolve()
      }
    }, streamId)
    const unsubscribeComposer = subscribeAgentStream(() => {}, streamId)
    await done.promise
    const snapshot = getAgentStreamSnapshot(streamId)
    expect(snapshot.turns.map((turn) => turn.prompt)).toEqual(['old prompt', 'next prompt'])
    expect(snapshot.text).toEqual('partial reply')
    unsubscribe()
    unsubscribeComposer()
    disposeAgentStream(streamId)
  }
)

test.serial('a send overlapping history loading appends to the restored messages', async () => {
  const streamId = 'session-reload:primary'
  const gate = Promise.withResolvers<void>()
  async function* restore(): AsyncGenerator<AgentHistoryEventDto> {
    await gate.promise
    yield { type: 'history', turns: [finishAgentTurn(createAgentTurn('old', 'old', 'codex'))] }
  }
  histories.push(restore())
  queued.push(() => tokens('response', 0))
  const unsubscribe = subscribeAgentStream(() => {}, streamId)
  const send = startAgentStream('next', streamId)
  gate.resolve()
  await send
  expect(getAgentStreamSnapshot(streamId).turns.map((turn) => turn.prompt)).toEqual(['old', 'next'])
  unsubscribe()
  disposeAgentStream(streamId)
})

test.serial(
  'the composer prioritizes blocking requests and clears attention after the last answer',
  async () => {
    const streamId = 'session-questions:side'
    const pending = {
      type: 'question_request' as const,
      requestId: 'later',
      message: 'Proceed?',
      async: true,
      questions: []
    }
    async function* restore(): AsyncGenerator<AgentHistoryEventDto> {
      yield {
        type: 'history',
        turns: [{ ...createAgentTurn('turn', 'ask', 'codex'), parts: [pending] }]
      }
      yield { ...pending, async: false, requestId: 'now' }
      yield { type: 'question_result', requestId: 'now', outcome: 'answered', answers: [] }
      yield { type: 'question_result', requestId: 'later', outcome: 'skipped', answers: [] }
    }

    histories.push(restore())
    const done = Promise.withResolvers<void>()
    const attention: Array<boolean> = []
    const requests: Array<string | undefined> = []
    const unsubscribeAttention = subscribeQuestionSessions(() => {
      attention.push(getQuestionSessions().has('questions'))
    })
    const unsubscribe = subscribeAgentStream(() => {
      const { phase, question } = getAgentStreamSnapshot(streamId)
      if (phase === 'done') {
        done.resolve()
      } else {
        requests.push(question?.requestId)
      }
    }, streamId)
    await done.promise
    unsubscribe()
    unsubscribeAttention()
    disposeAgentStream(streamId)
    expect(requests).toEqual(['later', 'now', 'later', undefined])
    expect(attention).toEqual([true, false])
  }
)
