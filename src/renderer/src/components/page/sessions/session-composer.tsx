import {
  getAgentStreamIsStreaming,
  startAgentStream,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import { orpc } from '@renderer/lib/orpc'
import { useQuery } from '@tanstack/react-query'
import { memo, useCallback, useId, useSyncExternalStore } from 'react'
import { ChatComposer } from './chat-composer'

export interface SessionComposerProps {
  readonly streamId?: string
  readonly inputLabel?: string
}

export const SessionComposer = memo(function SessionComposer({
  streamId = 'main',
  inputLabel = 'Task prompt'
}: SessionComposerProps): React.JSX.Element {
  const statusId = useId()
  const status = useQuery(orpc.session.status.queryOptions())
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getIsStreaming = useCallback(() => getAgentStreamIsStreaming(streamId), [streamId])
  const isStreaming = useSyncExternalStore(subscribe, getIsStreaming)

  const handleSend = useCallback(
    (text: string) => {
      void startAgentStream(text, streamId)
    },
    [streamId]
  )

  const agentConnected = status.data?.agent === 'connected'
  const statusLabel = status.isPending
    ? 'Connecting'
    : status.isError
      ? 'Host unreachable'
      : agentConnected
        ? 'Agent connected'
        : 'No agent connected'

  return (
    <>
      <span className="sr-only" id={statusId}>
        {statusLabel}
      </span>
      <ChatComposer
        describedBy={statusId}
        inputLabel={inputLabel}
        onSend={handleSend}
        placeholder="Describe a task…"
        submitDisabled={!agentConnected || isStreaming}
      />
    </>
  )
})
