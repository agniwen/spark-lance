import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { getAgentStreamSnapshot, subscribeAgentStream } from '@renderer/lib/agent-stream'
import { memo, useCallback, useSyncExternalStore } from 'react'

export interface SessionMessagesProps {
  readonly title?: string
  readonly streamId?: string
  readonly headingLevel?: 'h1' | 'h2'
  readonly headingId?: string
}

export const SessionMessages = memo(function SessionMessages({
  title = 'New session',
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

  return (
    <ScrollArea className="session-scroll" scrollFade>
      <div className="session-body">
        <Heading id={headingId}>{title}</Heading>
        {stream.phase === 'streaming' || stream.phase === 'done' ? <p>{stream.text}</p> : null}
        {stream.phase === 'error' ? <p>{stream.message}</p> : null}
      </div>
    </ScrollArea>
  )
})
