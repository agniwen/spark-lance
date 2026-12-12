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
