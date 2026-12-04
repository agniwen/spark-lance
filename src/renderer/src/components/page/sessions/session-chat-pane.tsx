import { memo } from 'react'
import { SessionComposer } from './session-composer'
import { SessionMessages } from './session-messages'

export interface SessionChatPaneProps {
  readonly title?: string
  readonly streamId?: string
  readonly headingLevel?: 'h1' | 'h2'
  readonly headingId?: string
  readonly inputLabel?: string
}

export const SessionChatPane = memo(function SessionChatPane({
  title = 'New session',
  streamId = 'main',
  headingLevel = 'h1',
  headingId,
  inputLabel
}: SessionChatPaneProps): React.JSX.Element {
  return (
    <section
      aria-label={headingId ? undefined : title}
      aria-labelledby={headingId}
      className="session-workspace"
    >
      <SessionMessages
        headingId={headingId}
        headingLevel={headingLevel}
        streamId={streamId}
        title={title}
      />
      <SessionComposer inputLabel={inputLabel ?? `${title} prompt`} streamId={streamId} />
    </section>
  )
})
