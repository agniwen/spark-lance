import {
  getAgentStreamIsStreaming,
  startAgentStream,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import { orpc } from '@renderer/lib/orpc'
import { useQuery } from '@tanstack/react-query'
import { memo, useCallback, useId, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ChatComposer } from './chat-composer'
import { useSessionContext } from './session-context'

export interface SessionComposerProps {
  readonly panelId: string
  readonly streamId?: string
  readonly inputLabel?: string
  readonly footerSlot?: ReactNode
}

export const SessionComposer = memo(function SessionComposer({
  panelId,
  streamId = 'main',
  inputLabel = 'Task prompt',
  footerSlot
}: SessionComposerProps): React.JSX.Element {
  const statusId = useId()
  const status = useQuery(orpc.session.status.queryOptions())
  const { onBeforeFirstSend, registerComposerInsert } = useSessionContext()
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getIsStreaming = useCallback(() => getAgentStreamIsStreaming(streamId), [streamId])
  const isStreaming = useSyncExternalStore(subscribe, getIsStreaming)

  const handleRegisterInsert = useCallback(
    (insert: (text: string) => void) => registerComposerInsert(panelId, insert),
    [panelId, registerComposerInsert]
  )

  const handleSend = useCallback(
    (text: string) => {
      void (async () => {
        const proceed = await onBeforeFirstSend(text)
        if (!proceed) {
          return
        }
        await startAgentStream(text, streamId)
      })()
    },
    [onBeforeFirstSend, streamId]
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
        footerSlot={footerSlot}
        inputLabel={inputLabel}
        onRegisterInsert={handleRegisterInsert}
        onSend={handleSend}
        placeholder="Describe a task…"
        streamId={streamId}
        submitDisabled={!agentConnected || isStreaming}
      />
    </>
  )
})
