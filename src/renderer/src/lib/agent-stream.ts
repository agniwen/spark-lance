import type { AcpPermissionOptionDto, AcpProviderId, AgentEventDto } from '../../../shared/contract'
import { client } from './orpc'

export interface AgentToolCall {
  readonly toolCallId: string
  readonly title: string
  readonly kind: string
  readonly status: string
}

export interface AgentPermissionRequest {
  readonly requestId: string
  readonly title: string
  readonly kind: string
  readonly options: ReadonlyArray<AcpPermissionOptionDto>
}

export interface AgentTurn {
  readonly id: string
  readonly prompt: string
  readonly providerId: AcpProviderId | null
  readonly phase: 'streaming' | 'done' | 'error'
  readonly statusPhase: 'connecting' | 'ready' | 'completed'
  readonly text: string
  readonly thought: string
  readonly toolCalls: ReadonlyArray<AgentToolCall>
  readonly pendingPermission: AgentPermissionRequest | null
  readonly stopReason: string | null
  readonly errorMessage: string | null
}

export type AgentStreamSnapshot =
  | { readonly phase: 'idle'; readonly turns: ReadonlyArray<AgentTurn>; readonly text: string }
  | {
      readonly phase: 'streaming'
      readonly turns: ReadonlyArray<AgentTurn>
      readonly text: string
    }
  | { readonly phase: 'done'; readonly turns: ReadonlyArray<AgentTurn>; readonly text: string }
  | {
      readonly phase: 'error'
      readonly turns: ReadonlyArray<AgentTurn>
      readonly text: string
      readonly message: string
    }

export interface StartAgentStreamOptions {
  readonly cwd?: string | null
  readonly providerId?: AcpProviderId
}

interface StreamChannel {
  readonly listeners: Set<() => void>
  snapshot: AgentStreamSnapshot
  runId: number
  turnCounter: number
  activeStream: AsyncIterator<AgentEventDto> | null
}

function readErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message
  }
  return 'Agent stream failed'
}

const idleSnapshot: AgentStreamSnapshot = { phase: 'idle', turns: [], text: '' }
const defaultStreamId = 'main'
const channels = new Map<string, StreamChannel>()

function getChannel(streamId: string): StreamChannel | undefined {
  return channels.get(streamId)
}

function getOrCreateChannel(streamId: string): StreamChannel {
  let channel = channels.get(streamId)
  if (!channel) {
    channel = {
      listeners: new Set(),
      snapshot: idleSnapshot,
      runId: 0,
      turnCounter: 0,
      activeStream: null
    }
    channels.set(streamId, channel)
  }
  return channel
}

function publish(channel: StreamChannel, next: AgentStreamSnapshot): void {
  channel.snapshot = next
  for (const listener of channel.listeners) {
    listener()
  }
}

function publishIfCurrent(
  streamId: string,
  channel: StreamChannel,
  id: number,
  next: AgentStreamSnapshot
): boolean {
  if (channel.runId !== id) {
    return false
  }
  if (streamId !== defaultStreamId && channels.get(streamId) !== channel) {
    return false
  }
  publish(channel, next)
  return channel.runId === id
}

async function closeStream(stream: AsyncIterator<AgentEventDto>): Promise<void> {
  await stream.return?.()
}

function closeActiveStream(channel: StreamChannel): void {
  const stream = channel.activeStream
  if (!stream) {
    return
  }
  // Detach and close the pending iterator immediately so it does not stay suspended until the next chunk.
  // 立即解绑并关闭挂起的迭代器，避免它在没有新 chunk 时一直保持悬停状态。
  channel.activeStream = null
  void closeStream(stream).catch(() => {})
}

function upsertToolCall(
  list: ReadonlyArray<AgentToolCall>,
  incoming: AgentToolCall
): ReadonlyArray<AgentToolCall> {
  const existingIndex = list.findIndex((item) => item.toolCallId === incoming.toolCallId)
  if (existingIndex === -1) {
    return [...list, incoming]
  }
  return list.map((item, index) => (index === existingIndex ? incoming : item))
}

function replaceTurn(
  turns: ReadonlyArray<AgentTurn>,
  turnId: string,
  updater: (turn: AgentTurn) => AgentTurn
): ReadonlyArray<AgentTurn> {
  return turns.map((turn) => (turn.id === turnId ? updater(turn) : turn))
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
      channel.snapshot.phase === 'idle'
    ) {
      channels.delete(streamId)
    }
  }
}

export function getAgentStreamSnapshot(streamId: string = defaultStreamId): AgentStreamSnapshot {
  return getChannel(streamId)?.snapshot ?? idleSnapshot
}

export function getAgentStreamIsStreaming(streamId: string = defaultStreamId): boolean {
  return getAgentStreamSnapshot(streamId).phase === 'streaming'
}

export function disposeAgentStream(streamId: string): void {
  const channel = channels.get(streamId)
  if (channel) {
    closeActiveStream(channel)
    channel.runId += 1
    if (streamId !== defaultStreamId) {
      channels.delete(streamId)
    } else {
      publish(channel, idleSnapshot)
    }
  }
  void client.agent.dispose?.({ streamId })?.catch?.(() => {})
}

export async function cancelAgentStream(streamId: string = defaultStreamId): Promise<void> {
  await client.agent.cancel?.({ streamId })
}

export async function respondAgentPermission(
  requestId: string,
  optionId: string | null,
  streamId: string = defaultStreamId
): Promise<void> {
  const channel = getChannel(streamId)
  if (channel) {
    const nextTurns = channel.snapshot.turns.map((turn) =>
      turn.pendingPermission?.requestId === requestId ? { ...turn, pendingPermission: null } : turn
    )
    publish(channel, { ...channel.snapshot, turns: nextTurns })
  }
  await client.agent.respondPermission?.({ requestId, optionId })
}

export async function startAgentStream(
  prompt: string,
  streamId: string = defaultStreamId,
  options?: StartAgentStreamOptions
): Promise<void> {
  const channel = getOrCreateChannel(streamId)
  closeActiveStream(channel)
  const id = ++channel.runId
  const turnId = `turn-${++channel.turnCounter}`
  const initialTurn: AgentTurn = {
    id: turnId,
    prompt,
    providerId: options?.providerId ?? null,
    phase: 'streaming',
    statusPhase: 'connecting',
    text: '',
    thought: '',
    toolCalls: [],
    pendingPermission: null,
    stopReason: null,
    errorMessage: null
  }
  const initialTurns = [...channel.snapshot.turns, initialTurn]
  publish(channel, { phase: 'streaming', turns: initialTurns, text: '' })

  try {
    const stream = await client.agent.stream({
      streamId,
      prompt,
      cwd: options?.cwd ?? null,
      providerId: options?.providerId
    })
    if (
      channel.runId !== id ||
      (streamId !== defaultStreamId && channels.get(streamId) !== channel)
    ) {
      // Close superseded streams right after resolution if a newer run or disposal already happened.
      // 若在等待建流期间已有更新的请求或通道已被销毁，则立即关闭该过期流。
      await closeStream(stream)
      return
    }

    channel.activeStream = stream
    try {
      let text = ''
      let thought = ''
      let toolCalls: ReadonlyArray<AgentToolCall> = []
      let pendingPermission: AgentPermissionRequest | null = null
      let statusPhase: AgentTurn['statusPhase'] = 'connecting'
      let stopReason: string | null = null
      let streamError: string | null = null

      const snapshotTurn = (phase: AgentTurn['phase']): AgentTurn => ({
        id: turnId,
        prompt,
        providerId: options?.providerId ?? null,
        phase,
        statusPhase,
        text,
        thought,
        toolCalls,
        pendingPermission,
        stopReason,
        errorMessage: streamError
      })

      for await (const event of stream) {
        if (channel.runId !== id) {
          return
        }
        switch (event.type) {
          case 'text': {
            text = `${text}${event.text}`
            break
          }
          case 'thought': {
            thought = `${thought}${event.text}`
            break
          }
          case 'tool_call': {
            toolCalls = upsertToolCall(toolCalls, {
              toolCallId: event.toolCallId,
              title: event.title,
              kind: event.kind,
              status: event.status
            })
            break
          }
          case 'permission_request': {
            pendingPermission = {
              requestId: event.requestId,
              title: event.title,
              kind: event.kind,
              options: event.options
            }
            break
          }
          case 'status': {
            statusPhase = event.phase
            stopReason = event.stopReason ?? stopReason
            break
          }
          case 'error': {
            streamError = event.message
            pendingPermission = null
            break
          }
        }

        const currentTurn = snapshotTurn(streamError !== null ? 'error' : 'streaming')
        const nextTurns = replaceTurn(channel.snapshot.turns, turnId, () => currentTurn)
        if (streamError !== null) {
          if (
            !publishIfCurrent(streamId, channel, id, {
              phase: 'error',
              turns: nextTurns,
              text,
              message: streamError
            })
          ) {
            return
          }
        } else if (
          !publishIfCurrent(streamId, channel, id, {
            phase: 'streaming',
            turns: nextTurns,
            text
          })
        ) {
          return
        }
      }

      if (streamError !== null) {
        return
      }
      statusPhase = 'completed'
      pendingPermission = null
      const completedTurn = snapshotTurn('done')
      const doneTurns = replaceTurn(channel.snapshot.turns, turnId, () => completedTurn)
      publishIfCurrent(streamId, channel, id, {
        phase: 'done',
        turns: doneTurns,
        text
      })
    } finally {
      if (channel.activeStream === stream) {
        channel.activeStream = null
      }
    }
  } catch (error) {
    const message = readErrorMessage(error)
    const errorTurns = replaceTurn(channel.snapshot.turns, turnId, (turn) => ({
      ...turn,
      phase: 'error',
      pendingPermission: null,
      errorMessage: message
    }))
    publishIfCurrent(streamId, channel, id, {
      phase: 'error',
      turns: errorTurns,
      text: '',
      message
    })
  }
}
