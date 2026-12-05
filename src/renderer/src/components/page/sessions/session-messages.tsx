import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { getAgentStreamSnapshot, subscribeAgentStream } from '@renderer/lib/agent-stream'
import { memo, useCallback, useSyncExternalStore } from 'react'

export interface SessionMessagesProps {
  readonly streamId?: string
  readonly headingLevel?: 'h1' | 'h2'
  readonly headingId?: string
}

export const SessionMessages = memo(function SessionMessages({
  streamId = 'main',
  headingLevel = 'h1',
  headingId
}: SessionMessagesProps): React.JSX.Element {
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getSnapshot = useCallback(() => getAgentStreamSnapshot(streamId), [streamId])
  const stream = useSyncExternalStore(subscribe, getSnapshot)
  const Heading = headingLevel

  if (stream.phase === 'idle') {
    return (
      <div className="session-empty">
        <Heading id={headingId}>Spark Lance</Heading>
      </div>
    )
  }

  return (
    <ScrollArea className="session-scroll" scrollFade>
      <div className="session-body">
        <Heading id={headingId}>Spark Lance</Heading>
        {stream.phase === 'streaming' || stream.phase === 'done' ? <p>{stream.text}</p> : null}
        {stream.phase === 'error' ? <p>{stream.message}</p> : null}
      </div>
    </ScrollArea>
  )
})
