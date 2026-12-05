import { client } from './orpc'

export type AgentStreamSnapshot =
  | { readonly phase: 'idle' }
  | { readonly phase: 'streaming'; readonly text: string }
  | { readonly phase: 'done'; readonly text: string }
  | { readonly phase: 'error'; readonly message: string }

interface StreamChannel {
  readonly listeners: Set<() => void>
  snapshot: AgentStreamSnapshot
  runId: number
  activeStream: AsyncIterator<{ readonly text: string }> | null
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

const idleSnapshot: AgentStreamSnapshot = { phase: 'idle' }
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

async function closeStream(stream: AsyncIterator<{ readonly text: string }>): Promise<void> {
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
  if (!channel) {
    return
  }
  closeActiveStream(channel)
  channel.runId += 1
  if (streamId !== defaultStreamId) {
    channels.delete(streamId)
  } else {
    publish(channel, idleSnapshot)
  }
}

export async function startAgentStream(
  prompt: string,
  streamId: string = defaultStreamId
): Promise<void> {
  const channel = getOrCreateChannel(streamId)
  closeActiveStream(channel)
  const id = ++channel.runId
  publish(channel, { phase: 'streaming', text: '' })

  try {
    const stream = await client.agent.stream({ prompt })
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
      for await (const event of stream) {
        text += event.text
        if (!publishIfCurrent(streamId, channel, id, { phase: 'streaming', text })) {
          return
        }
      }

      publishIfCurrent(streamId, channel, id, { phase: 'done', text })
    } finally {
      if (channel.activeStream === stream) {
        channel.activeStream = null
      }
    }
  } catch (error) {
    publishIfCurrent(streamId, channel, id, {
      phase: 'error',
      message: readErrorMessage(error)
    })
  }
}
