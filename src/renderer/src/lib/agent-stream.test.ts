import { expect, mock, test } from 'bun:test'
import { createAgentTurn, finishAgentTurn } from '../../../shared/agent-turn'
import type { AgentEventDto, AgentHistoryEventDto } from '../../../shared/contract'

let onSteer: (input: { turnId: string; prompt: string }) => Promise<string> = async () =>
  'unsupported'
const histories: Array<AsyncGenerator<AgentHistoryEventDto>> = []
const queued: Array<() => AsyncIterableIterator<AgentEventDto>> = []

mock.module('./orpc', () => ({
  client: {
    agent: {
      steer: (input: { turnId: string; prompt: string }) => onSteer(input),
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
  sendAgentMessage,
  cancelAgentStream,
  getFollowUpQueue,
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

test.serial(
  'each chat keeps its first provider when the next message requests another',
  async () => {
    const primary = 'provider-primary'
    const side = 'provider-side'
    queued.push(richEvents, richEvents, richEvents)
    await startAgentStream('main', primary, { providerId: 'codex' })
    await startAgentStream('side', side, { providerId: 'claude' })
    await startAgentStream('continue', primary, { providerId: 'claude' })

    expect(getAgentStreamSnapshot(primary).turns.map((turn) => turn.providerId)).toEqual([
      'codex',
      'codex'
    ])
    expect(getAgentStreamSnapshot(side).lockedProviderId).toEqual('claude')
    disposeAgentStream(primary)
    disposeAgentStream(side)
  }
)

test.serial('a send overlapping history loading appends to the restored messages', async () => {
  const streamId = 'session-reload:primary'
  expect(getAgentStreamSnapshot(streamId).phase).toEqual('loading')
  const gate = Promise.withResolvers<void>()
  async function* restore(): AsyncGenerator<AgentHistoryEventDto> {
    await gate.promise
    yield {
      type: 'history',
      turns: [
        finishAgentTurn(createAgentTurn('old', 'old', 'codex')),
        finishAgentTurn(createAgentTurn('recent', 'recent', 'pi'))
      ]
    }
  }
  histories.push(restore())
  queued.push(() => tokens('response', 0))
  const unsubscribe = subscribeAgentStream(() => {}, streamId)
  const send = startAgentStream('next', streamId, { providerId: 'grok' })
  gate.resolve()
  await send
  const snapshot = getAgentStreamSnapshot(streamId)
  expect(snapshot.turns.map((turn) => turn.prompt)).toEqual(['old', 'recent', 'next'])
  expect(snapshot.turns.at(-1)?.providerId).toEqual('pi')
  expect(snapshot.lockedProviderId).toEqual('pi')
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

function heldReply(stopReason = 'end_turn') {
  const gate = Promise.withResolvers<void>()
  async function* stream(): AsyncGenerator<AgentEventDto> {
    yield { type: 'text', text: 'before' }
    await gate.promise
    yield { type: 'text', text: ' after' }
    yield { type: 'status', phase: 'completed', stopReason }
  }
  queued.push(stream)
  return gate.resolve
}

function waitForDone(id: string) {
  return new Promise<void>((resolve) => {
    const off = subscribeAgentStream(() => {
      if (getAgentStreamSnapshot(id).phase === 'done') {
        off()
        resolve()
      }
    }, id)
  })
}

test.serial(
  'a turn finishing during a drag waits for the final order and sends each item once',
  async () => {
    const id = 'queue-drag'
    const finish = heldReply()
    const next = heldReply()
    const last = heldReply()
    const first = startAgentStream('initial', id, { providerId: 'codex' })
    const queue = getFollowUpQueue(id)!
    const add = (text: string) =>
      sendAgentMessage(text, id, { providerId: 'claude', cwd: '/repo' }, 'queue')
    await add('A')
    await add('B')
    const [a, b] = queue.snapshot.items
    const release = queue.hold()
    await add('C')
    finish()
    await first
    expect(getAgentStreamSnapshot(id).text).toEqual('before after')
    expect(getAgentStreamSnapshot(id).turns.length).toEqual(1)
    expect(queue.recall(a.id)).toEqual('A')
    expect(queue.recall(a.id)).toEqual(undefined)
    queue.reorder([b.id, a.id, b.id])
    expect(queue.snapshot.items.map((i) => i.prompt)).toEqual(['B', 'C'])
    expect(queue.snapshot.items[0].cwd).toEqual('/repo')
    const [head, tail] = queue.snapshot.items
    queue.reorder([tail.id, head.id])
    release()
    release()
    await Promise.resolve()
    expect(getAgentStreamSnapshot(id).turns.map((t) => t.prompt)).toEqual(['initial', 'C'])
    expect(getAgentStreamSnapshot(id).turns[1].providerId).toEqual('codex')
    const done = waitForDone(id)
    next()
    await done
    expect(getAgentStreamSnapshot(id).turns.map((t) => t.prompt)).toEqual(['initial', 'C', 'B'])
    const final = waitForDone(id)
    last()
    await final
    expect(queue.snapshot.items.length).toEqual(0)
    disposeAgentStream(id)
  }
)

test.serial(
  'steering uses the current turn, and only a confirmed non-delivery is queued',
  async () => {
    const id = 'queue-follow'
    const finish = heldReply()
    const run = startAgentStream('first', id)
    const queue = getFollowUpQueue(id)!
    const steer = (prompt: string) => sendAgentMessage(prompt, id, {}, 'steer')
    const reply = Promise.withResolvers<string>()
    onSteer = async ({ prompt, turnId }) => {
      expect(turnId).toEqual(getAgentStreamSnapshot(id).turns[0].id)
      return prompt === 'late' ? reply.promise : prompt
    }
    await steer('injected')
    expect(await steer('failed')).toEqual('failed')
    expect(queue.snapshot.items.length).toEqual(0)
    await steer('unsupported')
    expect(queue.snapshot.items.map((i) => i.prompt)).toEqual(['unsupported'])
    const release = queue.hold()
    const late = steer('late')
    finish()
    await run
    reply.resolve('idle')
    await late
    expect(queue.snapshot.items.map((i) => i.prompt)).toEqual(['unsupported', 'late'])
    disposeAgentStream(id)
    release()
    await Promise.resolve()
    expect(getAgentStreamSnapshot(id).phase).toEqual('idle')
  }
)

test.serial('stopping pauses the queue and resuming in another panel cannot drain it', async () => {
  const id = 'queue-stop'
  const finish = heldReply('cancelled')
  const other = heldReply()
  const next = heldReply()
  const first = startAgentStream('initial', id)
  const side = startAgentStream('other', 'queue-side')
  await sendAgentMessage('later', id, {}, 'queue')
  await cancelAgentStream(id)
  finish()
  other()
  await Promise.all([first, side])
  const queue = getFollowUpQueue(id)!
  expect(queue.snapshot.paused).toEqual(true)
  expect(getAgentStreamSnapshot('queue-side').turns.length).toEqual(1)
  expect(getAgentStreamSnapshot(id).turns.length).toEqual(1)
  queue.resume()
  const done = waitForDone(id)
  next()
  await done
  expect(getAgentStreamSnapshot(id).turns.map((t) => t.prompt)).toEqual(['initial', 'later'])
  disposeAgentStream(id)
  disposeAgentStream('queue-side')
})

test.serial(
  'inline edits keep the queue order and only block dispatch at the edited item',
  async () => {
    const id = 'edit-queue'
    const finish = heldReply()
    const earlier = heldReply()
    const edited = heldReply()
    const first = startAgentStream('initial', id, { providerId: 'codex' })
    const queue = getFollowUpQueue(id)!
    await sendAgentMessage('earlier', id, {}, 'queue')
    await sendAgentMessage('original', id, { cwd: '/repo' }, 'queue')
    await sendAgentMessage('later', id, {}, 'queue')
    const [, item, last] = queue.snapshot.items
    queue.edit(item.id, 'in progress')
    finish()
    await first
    expect(getAgentStreamSnapshot(id).turns.at(-1)?.prompt).toEqual('earlier')
    const done = waitForDone(id)
    earlier()
    await done
    expect(queue.snapshot.items).toEqual([{ ...item, draft: 'in progress' }, last])
    queue.edit(item.id, '  ')
    queue.finishEdit(item.id, 'save')
    expect(queue.snapshot.items[0].id).toEqual(item.id)
    queue.edit(item.id, ' revised\nmessage ')
    queue.finishEdit(item.id, 'save')
    queue.finishEdit(item.id, 'save')
    const sent = getAgentStreamSnapshot(id).turns.at(-1)
    expect(sent?.id).toEqual(item.id)
    expect(sent?.prompt).toEqual('revised\nmessage')
    expect(sent?.providerId).toEqual('codex')
    expect(queue.snapshot.items).toEqual([last])
    queue.edit(last.id, 'discard')
    queue.pause()
    queue.finishEdit(last.id, 'cancel')
    const final = waitForDone(id)
    edited()
    await final
    expect(queue.snapshot).toEqual({ items: [last], paused: true })
    disposeAgentStream(id)
  }
)
