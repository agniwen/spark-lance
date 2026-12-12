import { expect, test } from 'bun:test'
import type { CreateElicitationRequest } from '@agentclientprotocol/sdk'
import { agentEventSchema, agentTurnSchema } from '../../shared/contract'
import type { AgentEventDto } from '../../shared/contract'
import { applyAgentEvent, createAgentTurn, finishAgentTurn } from '../../shared/agent-turn'
import { TurnQuestions } from './questions'

const request = {
  mode: 'form',
  sessionId: 'id',
  message: 'Codex keeps working while you answer.',
  _meta: { codex: { delivery: 'async' } },
  requestedSchema: {
    type: 'object',
    properties: {
      question_0: {
        type: 'string',
        title: 'Which topic?',
        oneOf: [
          { const: 'worktrees', title: 'Worktrees' },
          { const: 'agents', title: 'Agents', description: 'How agents interact' },
          { const: 'None of the above', title: 'None of the above' }
        ]
      },
      question_0_note: {
        type: 'string',
        _meta: { codex: { questionId: 'question_0', role: 'user_note' } }
      }
    }
  }
} satisfies CreateElicitationRequest

function setup() {
  const controller = new AbortController()
  const events: Array<AgentEventDto> = []
  const questions = new TurnQuestions('id', (event) => {
    agentEventSchema.assert(event)
    events.push(event)
  })
  const ask = (input: CreateElicitationRequest = request) => {
    const response = questions.ask(input, controller.signal)
    const event = events.at(-1)
    if (event?.type !== 'question_request') {
      throw new Error('Expected a question')
    }
    return { response, event, id: event.requestId }
  }
  return { questions, events, ask, controller }
}

test('native questions replace only their matching text and resolve exactly once', async () => {
  const { questions, events, ask } = setup()
  const { event, id, response } = ask()
  expect(event.questions.length).toEqual(1)
  expect(event.questions[0].options).toEqual([
    { label: 'Worktrees' },
    { label: 'Agents', description: 'How agents interact' }
  ])
  const turn = createAgentTurn('turn', 'hi', 'codex')
  const text = {
    type: 'text',
    text: 'Which topic?\n\n- Worktrees\n- Agents',
    messageId: 'q'
  } as const
  const fallback = applyAgentEvent(turn, text)
  expect(fallback.parts).toEqual([text])
  expect(applyAgentEvent(fallback, event).parts).toEqual([event])
  const other = { ...text, text: '- A\n- B' }
  expect(applyAgentEvent(applyAgentEvent(turn, other), event).parts).toEqual([other, event])
  expect(questions.respond(id, [])).toEqual(false)
  expect(questions.respond(id, [{ choices: [-1], text: '' }])).toEqual(false)
  expect(questions.respond(id, [{ choices: [0, 1], text: '' }])).toEqual(false)
  expect(questions.respond(id, [{ choices: [1], text: 'Focus on roles' }])).toEqual(true)
  expect(questions.respond(id, null)).toEqual(false)
  expect(await response).toEqual({
    action: 'accept',
    content: { question_0: 'agents', question_0_note: 'Focus on roles' }
  })
  const history = finishAgentTurn(events.reduce(applyAgentEvent, fallback))
  agentTurnSchema.assert(history)
  expect(history.parts).toEqual([
    {
      type: 'question_result',
      requestId: id,
      outcome: 'answered',
      answers: [{ title: 'Which topic?', answer: 'Agents · Focus on roles' }]
    }
  ])
})

test('custom answers, skip and abort target independent requests and checkpoints cannot reopen them', async () => {
  const { questions, controller, ask } = setup()
  const first = ask()
  const second = ask()
  const third = ask()
  expect(questions.respond(second.id, [{ choices: [], text: 'Other topic' }])).toEqual(true)
  expect(await second.response).toEqual({
    action: 'accept',
    content: { question_0: 'None of the above', question_0_note: 'Other topic' }
  })
  expect(questions.respond(first.id, null)).toEqual(true)
  expect(await first.response).toEqual({ action: 'decline' })
  const saved = finishAgentTurn(applyAgentEvent(createAgentTurn('id', 'hi', 'codex'), third.event))
  expect(saved.parts).toEqual([
    {
      type: 'question_result',
      requestId: third.id,
      outcome: 'cancelled',
      answers: [{ title: 'Which topic?', answer: '' }]
    }
  ])
  const waiting = questions.waitForReply()
  controller.abort()
  expect(await waiting).toEqual('')
  expect(await third.response).toEqual({ action: 'cancel' })
  expect(questions.respond(third.id, null)).toEqual(false)
})

test('late Codex replies continue once through the owned prompt, without a second steering message', async () => {
  const { questions, ask } = setup()
  const { id, response } = ask()
  const waiting = questions.waitForReply()
  expect(questions.respond(id, [{ choices: [0], text: '' }])).toEqual(true)
  expect(await waiting).toEqual('> Which topic?\n\nWorktrees')
  expect(await response).toEqual({ action: 'accept', content: {} })
  expect(questions.waitForReply()).toEqual(undefined)
})

test('form values are typed, constrained, and secret input stays out of history', async () => {
  const { questions, ask, events } = setup()
  const { id, response } = ask({
    mode: 'form',
    sessionId: 'id',
    message: 'Options',
    requestedSchema: {
      type: 'object',
      required: ['private', 'features', 'total'],
      properties: {
        private: { type: 'string', minLength: 2, _meta: { codex: { isSecret: true } } },
        features: { type: 'array', items: { type: 'string', enum: ['a', 'b', 'c'] }, minItems: 2 },
        total: { type: 'integer', maximum: 5 },
        enable: { type: 'boolean' }
      }
    }
  })
  const valid = [
    { choices: [], text: 'private-input' },
    { choices: [0, 2], text: '' },
    { choices: [], text: '2' },
    { choices: [1], text: '' }
  ]
  expect(questions.respond(id, valid.with(0, { choices: [], text: '' }))).toEqual(false)
  expect(questions.respond(id, valid.with(1, { choices: [0, 0], text: '' }))).toEqual(false)
  expect(questions.respond(id, valid.with(2, { choices: [], text: '6' }))).toEqual(false)
  expect(questions.respond(id, valid)).toEqual(true)
  expect(await response).toEqual({
    action: 'accept',
    content: { private: 'private-input', features: ['a', 'c'], total: 2, enable: false }
  })
  expect(JSON.stringify(events).includes('private-input')).toEqual(false)
})

test('ignores unrelated session and unsupported elicitation requests', async () => {
  const { questions, controller, events } = setup()
  expect(await questions.ask({ ...request, sessionId: 'another' }, controller.signal)).toEqual({
    action: 'cancel'
  })
  expect(
    await questions.ask(
      {
        mode: 'url',
        url: 'https://example.com',
        elicitationId: '1',
        sessionId: 'id',
        message: 'url'
      },
      controller.signal
    )
  ).toEqual({ action: 'cancel' })
  expect(events).toEqual([])
})

test('choice prompts retain provider semantics and companion fields round-trip once', async () => {
  for (const provider of ['claude', 'opencode', 'antigravity'] as const) {
    const events: Array<AgentEventDto> = []
    const turn = new TurnQuestions(
      'session',
      (e) => {
        agentEventSchema.assert(e)
        events.push(e)
      },
      undefined,
      provider
    )
    const field = provider === 'claude' ? 'question_0' : 'q1'
    const second = provider === 'claude' ? 'question_1' : 'q2'
    const suffix = provider === 'antigravity' ? '_other' : '_custom'
    const response = turn.ask(
      {
        mode: 'form',
        sessionId: 'session',
        message: 'Choose',
        requestedSchema: {
          type: 'object',
          properties: {
            [field]: { type: 'string', oneOf: [{ const: 'a', title: 'One' }] },
            [field + suffix]: { type: 'string', title: 'Other', maxLength: 6 },
            [second]: { type: 'array', items: { type: 'string', enum: ['x', 'y'] }, minItems: 1 },
            [second + suffix]: { type: 'string' }
          },
          required: [second]
        }
      },
      new AbortController().signal
    )
    const event = events[0]
    if (event.type !== 'question_request') {
      throw new Error('Missing form')
    }
    expect(event.questions.length).toEqual(2)
    expect(event.questions[1].customAnswer).toEqual('append')
    const answer = [
      { choices: provider === 'claude' ? [0] : [], text: 'custom' },
      { choices: [1], text: 'z' }
    ]
    expect(turn.respond(event.requestId, answer.with(1, { choices: [], text: 'only' }))).toEqual(
      false
    )
    expect(
      turn.respond(event.requestId, answer.with(0, { choices: [], text: 'too long' }))
    ).toEqual(false)
    if (provider !== 'claude') {
      expect(turn.respond(event.requestId, answer.with(0, { choices: [0], text: 'both' }))).toEqual(
        false
      )
    }
    expect(turn.respond(event.requestId, answer)).toEqual(true)
    expect(await response).toEqual({
      action: 'accept',
      content: {
        ...(provider === 'claude' && { [field]: 'a' }),
        [field + suffix]: 'custom',
        [second]: ['y'],
        [second + suffix]: 'z'
      }
    })
  }
})

test('Pi and Antigravity route only recognized permission choices to the question composer', async () => {
  for (const provider of ['grok', 'pi', 'opencode', 'claude', 'codex', 'antigravity'] as const) {
    const events: Array<AgentEventDto> = []
    const turn = new TurnQuestions('s', (e) => events.push(e), undefined, provider)
    const controller = new AbortController()
    for (const id of ['pi-ui-1', 'interaction_1', 'read_file']) {
      const req = {
        sessionId: 's',
        toolCall: { toolCallId: id, title: 'Choose', rawInput: { method: 'select' } },
        options: [
          { optionId: 'first', name: 'Same', kind: 'allow_once' as const },
          { optionId: 'second', name: 'Same', kind: 'allow_once' as const }
        ]
      }
      const choice = turn.permissionChoice(req, controller.signal)
      if (
        (provider === 'pi' && id === 'pi-ui-1') ||
        (provider === 'antigravity' && id === 'interaction_1')
      ) {
        const event = events.at(-1)
        if (event?.type !== 'question_request') {
          throw new Error('Missing choice')
        }
        expect(turn.respond(event.requestId, [{ choices: [1], text: '' }])).toEqual(true)
        expect(await choice).toEqual({ outcome: { outcome: 'selected', optionId: 'second' } })
        expect(turn.respond(event.requestId, null)).toEqual(false)
        const cancelled = turn.permissionChoice(req, controller.signal)
        turn.cancelAll()
        expect(await cancelled).toEqual({ outcome: { outcome: 'cancelled' } })
      } else {
        expect(choice).toEqual(undefined)
      }
      if (provider === 'pi') {
        req.toolCall.rawInput.method = 'confirm'
        expect(turn.permissionChoice(req, controller.signal)).toEqual(undefined)
      }
    }
  }
})
