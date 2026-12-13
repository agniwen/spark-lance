import { memo } from 'react'
import type { ReactNode } from 'react'
import { SessionComposer } from './session-composer'
import { SessionMessages } from './session-messages'

export interface SessionChatPaneProps {
  readonly active: boolean
  readonly panelId?: string
  readonly title?: string
  readonly streamId?: string
  readonly headingLevel?: 'h1' | 'h2'
  readonly headingId?: string
  readonly inputLabel?: string
  readonly composerFooter?: ReactNode
}

export const SessionChatPane = memo(function SessionChatPane({
  active,
  panelId = 'primary',
  title = 'New session',
  streamId = 'main',
  headingLevel = 'h1',
  headingId,
  inputLabel,
  composerFooter
}: SessionChatPaneProps): React.JSX.Element {
  return (
    <section
      aria-label={headingId ? undefined : title}
      aria-labelledby={headingId}
      className="session-workspace"
    >
      <SessionMessages
        active={active}
        headingId={headingId}
        headingLevel={headingLevel}
        streamId={streamId}
      />
      <SessionComposer
        footerSlot={composerFooter}
        inputLabel={inputLabel ?? `${title} prompt`}
        panelId={panelId}
        streamId={streamId}
      />
    </section>
  )
})
