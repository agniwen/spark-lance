import {
  applyAgentEvent,
  createAgentTurn,
  finishAgentTurn,
  panelStreamId,
  parsePanelStreamId
} from '../../../shared/agent-turn'
import type {
  AcpProviderId,
  AgentAnswerDto,
  AgentHistoryEventDto,
  AgentPartDto,
  AgentTurnDto
} from '../../../shared/contract'
import { client } from './orpc'

export type AgentTurn = AgentTurnDto
export type AgentQuestionRequest = Extract<AgentPartDto, { type: 'question_request' }>

export interface AgentStreamSnapshot {
  readonly phase: 'idle' | 'loading' | 'streaming' | 'done' | 'error'
  readonly turns: ReadonlyArray<AgentTurn>
  readonly text: string
  readonly message?: string
  readonly question?: AgentQuestionRequest
}

export interface StartAgentStreamOptions {
  readonly cwd?: string | null
  readonly providerId?: AcpProviderId
}

interface StreamChannel {
  readonly listeners: Set<() => void>
  snapshot: AgentStreamSnapshot
  runId: number
  activeStream: AsyncIterableIterator<AgentHistoryEventDto> | null
  loading: Promise<void> | null
}

const idleSnapshot: AgentStreamSnapshot = { phase: 'idle', turns: [], text: '' }
const defaultStreamId = 'main'
const channels = new Map<string, StreamChannel>()

const questionListeners = new Set<() => void>()
let questionSessions: ReadonlySet<string> = new Set()

export function subscribeQuestionSessions(listener: () => void) {
  questionListeners.add(listener)
  return () => questionListeners.delete(listener)
}

export function getQuestionSessions() {
  return questionSessions
}

function refreshQuestionSessions() {
  const sessions = new Set<string>()
  for (const [streamId, channel] of channels) {
    if (channel.snapshot.question && streamId.startsWith('session-')) {
      sessions.add(parsePanelStreamId(streamId).sessionId)
    }
  }
  questionSessions = sessions
  for (const listener of questionListeners) {
    listener()
  }
}

function getOrCreateChannel(streamId: string): StreamChannel {
  const existing = channels.get(streamId)
  if (existing) {
    return existing
  }
  const channel: StreamChannel = {
    listeners: new Set(),
    snapshot: idleSnapshot,
    runId: 0,
    activeStream: null,
    loading: null
  }
  channels.set(streamId, channel)
  if (streamId.startsWith('session-')) {
    channel.snapshot = { ...idleSnapshot, phase: 'loading' }
    channel.loading = restoreHistory(streamId, channel).finally(() => {
      channel.loading = null
    })
  }
  return channel
}

function publish(channel: StreamChannel, next: AgentStreamSnapshot): void {
  const pendingChanged = !!channel.snapshot.question !== !!next.question
  channel.snapshot = next
  if (pendingChanged) {
    refreshQuestionSessions()
  }
  for (const listener of channel.listeners) {
    listener()
  }
}

function publishTurns(channel: StreamChannel, turns: ReadonlyArray<AgentTurn>): void {
  const last = turns.at(-1)
  if (!last) {
    publish(channel, idleSnapshot)
    return
  }
  // A blocking request takes priority while other questions can still be answered later.
  let question: AgentQuestionRequest | undefined
  for (const part of last.parts) {
    if (part.type === 'question_request') {
      question ??= part
      if (!part.async) {
        question = part
        break
      }
    }
  }
  publish(channel, {
    phase: last.phase,
    ...(question && { question }),
    get text() {
      return last.parts
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('')
    },
    turns,
    message: last.errorMessage ?? undefined
  })
}

function updateLast(channel: StreamChannel, update: (turn: AgentTurn) => AgentTurn): void {
  const turns = channel.snapshot.turns
  const last = turns.at(-1)
  if (last) {
    publishTurns(channel, [...turns.slice(0, -1), update(last)])
  }
}

function closeActiveStream(channel: StreamChannel): void {
  const stream = channel.activeStream
  channel.activeStream = null
  void stream?.return?.().catch(() => {})
}

function failTurn(channel: StreamChannel, error: unknown): void {
  const message = error instanceof Error ? error.message : 'Agent stream failed'
  updateLast(channel, (turn) => applyAgentEvent(turn, { type: 'error', message }))
}

async function receiveEvents(
  channel: StreamChannel,
  id: number,
  stream: AsyncIterableIterator<AgentHistoryEventDto>
): Promise<void> {
  channel.activeStream = stream
  try {
    for await (const event of stream) {
      if (channel.runId !== id) {
        return
      }
      if (event.type === 'history') {
        continue
      }
      updateLast(channel, (turn) => applyAgentEvent(turn, event))
    }
    if (channel.runId === id) {
      updateLast(channel, finishAgentTurn)
    }
  } catch (error) {
    if (channel.runId === id) {
      failTurn(channel, error)
    }
  } finally {
    if (channel.activeStream === stream) {
      channel.activeStream = null
    }
  }
}

async function restoreHistory(streamId: string, channel: StreamChannel): Promise<void> {
  const id = ++channel.runId
  try {
    const stream = await client.agent.history({ streamId })
    if (channel.runId !== id) {
      await stream.return?.()
      return
    }
    channel.activeStream = stream
    const first = await stream.next()
    if (channel.runId !== id) {
      return
    }
    if (first.done || first.value.type !== 'history') {
      throw new Error('Missing chat history')
    }
    const { turns } = first.value
    publishTurns(channel, turns)
    if (turns.at(-1)?.phase === 'streaming') {
      void receiveEvents(channel, id, stream)
    } else {
      closeActiveStream(channel)
    }
  } catch {
    if (channel.runId === id) {
      closeActiveStream(channel)
      publish(channel, { ...idleSnapshot, phase: 'error', message: 'Could not load chat history.' })
    }
  }
}

export function subscribeAgentStream(
  listener: () => void,
  streamId: string = defaultStreamId
): () => void {
  const channel = getOrCreateChannel(streamId)
  channel.listeners.add(listener)
  return () => {
    channel.listeners.delete(listener)
    if (
      streamId !== defaultStreamId &&
      channel.listeners.size === 0 &&
      channel.snapshot.phase === 'idle' &&
      channels.get(streamId) === channel
    ) {
      channels.delete(streamId)
    }
  }
}

export function getAgentStreamSnapshot(streamId: string = defaultStreamId): AgentStreamSnapshot {
  return channels.get(streamId)?.snapshot ?? idleSnapshot
}

export function getAgentStreamIsStreaming(streamId: string = defaultStreamId): boolean {
  return getAgentStreamSnapshot(streamId).phase === 'streaming'
}

export function disposeAgentStream(streamId: string): void {
  const channel = channels.get(streamId)
  if (channel) {
    channel.runId += 1
    closeActiveStream(channel)
    if (streamId !== defaultStreamId) {
      channels.delete(streamId)
      if (channel.snapshot.question) {
        refreshQuestionSessions()
      }
    } else {
      publish(channel, idleSnapshot)
    }
  }
  void client.agent.dispose({ streamId }).catch(() => {})
}

export function disposeSessionStreams(sessionId: string): void {
  const prefix = panelStreamId(sessionId, '')
  for (const id of channels.keys()) {
    if (id.startsWith(prefix)) {
      disposeAgentStream(id)
    }
  }
}

export async function cancelAgentStream(streamId: string = defaultStreamId): Promise<void> {
  await client.agent.cancel({ streamId })
}

export async function respondAgentQuestion(
  streamId: string,
  requestId: string,
  answers: Array<AgentAnswerDto> | null
): Promise<boolean> {
  const { resolved } = await client.agent.respondQuestion({ streamId, requestId, answers })
  return resolved
}

export async function respondAgentPermission(
  requestId: string,
  optionId: string | null
): Promise<boolean> {
  const { resolved } = await client.agent.respondPermission({ requestId, optionId })
  return resolved
}

export async function startAgentStream(
  prompt: string,
  streamId: string = defaultStreamId,
  options?: StartAgentStreamOptions
): Promise<void> {
  const channel = getOrCreateChannel(streamId)
  if (channel.loading) {
    await channel.loading
    if (channels.get(streamId) !== channel || channel.snapshot.phase === 'streaming') {
      return
    }
  }
  closeActiveStream(channel)
  const id = ++channel.runId
  const turn = createAgentTurn(crypto.randomUUID(), prompt, options?.providerId ?? null)
  publishTurns(channel, [...channel.snapshot.turns, turn])
  try {
    const stream = await client.agent.stream({
      streamId,
      turnId: turn.id,
      prompt,
      cwd: options?.cwd ?? null,
      providerId: options?.providerId
    })
    if (channel.runId !== id) {
      await stream.return?.()
      return
    }
    await receiveEvents(channel, id, stream)
  } catch (error) {
    if (channel.runId === id) {
      failTurn(channel, error)
    }
  }
}
