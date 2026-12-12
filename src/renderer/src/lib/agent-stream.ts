import {
  applyAgentEvent,
  createAgentTurn,
  finishAgentTurn,
  isAcpProviderId,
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
import type { FollowUpBehavior } from '../../../shared/settings'
import { FollowUpQueue } from './follow-up-queue'
import type { PromptOptions, QueuedMessage, QueueState } from './follow-up-queue'
import { client } from './orpc'

export type AgentTurn = AgentTurnDto
export type AgentQuestionRequest = Extract<AgentPartDto, { type: 'question_request' }>

export interface AgentStreamSnapshot {
  readonly phase: 'idle' | 'loading' | 'streaming' | 'done' | 'error'
  readonly turns: ReadonlyArray<AgentTurn>
  readonly lockedProviderId?: AcpProviderId
  readonly text: string
  readonly message?: string
  readonly question?: AgentQuestionRequest
}

interface StreamChannel {
  readonly queue: FollowUpQueue
  readonly listeners: Set<() => void>
  snapshot: AgentStreamSnapshot
  runId: number
  activeStream: AsyncIterableIterator<AgentHistoryEventDto> | null
  loading: Promise<void> | null
}

const idleSnapshot: AgentStreamSnapshot = { phase: 'idle', turns: [], text: '' }
const loadingSnapshot: AgentStreamSnapshot = { ...idleSnapshot, phase: 'loading' }
const defaultStreamId = 'main'
const channels = new Map<string, StreamChannel>()

const pendingKey = 'spark-lance:pending-messages'

interface PendingQueue extends QueueState {
  streamId: string
  turnId: string
}

function validItem(item: Partial<QueuedMessage> | null) {
  return (
    typeof item?.id === 'string' &&
    typeof item.prompt === 'string' &&
    item.prompt.trim().length > 0 &&
    (item.draft === undefined || typeof item.draft === 'string') &&
    (item.cwd === undefined || item.cwd === null || typeof item.cwd === 'string') &&
    (item.providerId === undefined || isAcpProviderId(item.providerId))
  )
}

function isPendingQueue(value: unknown): value is PendingQueue {
  if (!value || typeof value !== 'object' || !('items' in value) || !Array.isArray(value.items)) {
    return false
  }
  return (
    'streamId' in value &&
    typeof value.streamId === 'string' &&
    /^session-[^:]+:.+$/.test(value.streamId) &&
    'turnId' in value &&
    typeof value.turnId === 'string' &&
    'paused' in value &&
    typeof value.paused === 'boolean' &&
    value.items.length > 0 &&
    value.items.every(validItem)
  )
}

// Snapshot only at reload. Drag previews and token updates never write to storage.
export function reconnectQueues() {
  const saved = new Map<string, PendingQueue>()
  try {
    const raw = sessionStorage.getItem(pendingKey)
    sessionStorage.removeItem(pendingKey)
    const data: unknown = JSON.parse(raw ?? '[]')
    for (const record of Array.isArray(data) ? data.filter(isPendingQueue) : []) {
      saved.set(record.streamId, record)
      const channel = getOrCreateChannel(record.streamId, record)
      void channel.loading?.then(() => saved.delete(record.streamId))
    }
  } catch {
    // An invalid snapshot must not prevent the workspace from opening.
  }
  window.addEventListener('pagehide', () => {
    for (const [streamId, channel] of channels) {
      const turnId = channel.snapshot.turns.at(-1)?.id
      const queue = channel.queue.snapshot
      if (turnId && queue.items.length) {
        saved.set(streamId, { streamId, turnId, ...queue })
      }
    }
    if (saved.size) {
      sessionStorage.setItem(pendingKey, JSON.stringify([...saved.values()]))
    }
  })
}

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

function getOrCreateChannel(streamId: string, saved?: PendingQueue): StreamChannel {
  const existing = channels.get(streamId)
  if (existing) {
    return existing
  }
  const channel: StreamChannel = {
    queue: new FollowUpQueue(
      () => notify(channel),
      () => channel.snapshot.phase !== 'streaming' && !channel.loading && !channel.activeStream,
      (item) => void startAgentStream(item.prompt, streamId, item, item.id)
    ),
    listeners: new Set(),
    snapshot: idleSnapshot,
    runId: 0,
    activeStream: null,
    loading: null
  }
  channels.set(streamId, channel)
  if (streamId.startsWith('session-')) {
    channel.snapshot = loadingSnapshot
    channel.loading = restoreHistory(streamId, channel, saved).finally(() => {
      channel.loading = null
      channel.queue.drain()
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
  notify(channel)
}

function notify(channel: StreamChannel) {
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
    // Older chats could switch providers. Continue their most recent native session.
    lockedProviderId:
      channel.snapshot.lockedProviderId ??
      turns.findLast((turn) => turn.providerId !== null)?.providerId ??
      undefined,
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
      channel.queue.pause()
      failTurn(channel, error)
    }
  } finally {
    if (channel.activeStream === stream) {
      channel.activeStream = null
      const last = channel.snapshot.turns.at(-1)
      if (last?.phase === 'done' && (!last.stopReason || last.stopReason === 'end_turn')) {
        channel.queue.drain()
      } else {
        channel.queue.pause()
      }
    }
  }
}

async function restoreHistory(
  streamId: string,
  channel: StreamChannel,
  saved?: PendingQueue
): Promise<void> {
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
    const last = turns.at(-1)
    if (saved && last && last.id === saved.turnId) {
      const interrupted =
        last.phase === 'error' || (!!last.stopReason && last.stopReason !== 'end_turn')
      channel.queue.restore({ items: saved.items, paused: saved.paused || interrupted })
    }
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
  return (
    channels.get(streamId)?.snapshot ??
    (streamId.startsWith('session-') ? loadingSnapshot : idleSnapshot)
  )
}

export function getAgentStreamIsStreaming(streamId: string = defaultStreamId): boolean {
  return getAgentStreamSnapshot(streamId).phase === 'streaming'
}

export function disposeAgentStream(streamId: string): void {
  const channel = channels.get(streamId)
  if (channel) {
    channel.runId += 1
    channel.queue.dispose()
    closeActiveStream(channel)
    channels.delete(streamId)
    if (channel.snapshot.question) {
      refreshQuestionSessions()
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
  channels.get(streamId)?.queue.pause()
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

export function getFollowUpQueue(streamId: string) {
  return channels.get(streamId)?.queue
}

export async function sendAgentMessage(
  prompt: string,
  streamId: string,
  options: PromptOptions,
  behavior: FollowUpBehavior
) {
  const channel = getOrCreateChannel(streamId)
  if (channel.loading) {
    await channel.loading
  }
  if (channels.get(streamId) !== channel) {
    return
  }
  const last = channel.snapshot.turns.at(-1)
  const queue = channel.queue
  const target = { ...options, providerId: channel.snapshot.lockedProviderId ?? options.providerId }
  if (last?.phase !== 'streaming') {
    if (queue.snapshot.items.length && !queue.snapshot.paused) {
      queue.enqueue(prompt, target)
    } else {
      void startAgentStream(prompt, streamId, target)
    }
    return
  }

  if (behavior === 'queue') {
    queue.enqueue(prompt, target)
    return
  }
  const release = queue.hold()
  try {
    const result = await client.agent.steer({ streamId, turnId: last.id, prompt })
    if (channels.get(streamId) !== channel) {
      return
    }
    if (result === 'unsupported' || result === 'idle') {
      queue.enqueue(prompt, target)
      if (
        channel.snapshot.phase === 'error' ||
        channel.snapshot.turns.at(-1)?.stopReason === 'cancelled'
      ) {
        queue.pause()
      }
    }
    return result
  } finally {
    release()
  }
}

export async function startAgentStream(
  prompt: string,
  streamId: string = defaultStreamId,
  options?: PromptOptions,
  turnId: string = crypto.randomUUID()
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
  const providerId = channel.snapshot.lockedProviderId ?? options?.providerId
  const turn = createAgentTurn(turnId, prompt, providerId ?? null)
  publishTurns(channel, [...channel.snapshot.turns, turn])
  try {
    const stream = await client.agent.stream({
      streamId,
      turnId: turn.id,
      prompt,
      cwd: options?.cwd ?? null,
      providerId
    })
    if (channel.runId !== id) {
      await stream.return?.()
      return
    }
    await receiveEvents(channel, id, stream)
  } catch (error) {
    if (channel.runId === id) {
      channel.queue.pause()
      failTurn(channel, error)
    }
  }
}
