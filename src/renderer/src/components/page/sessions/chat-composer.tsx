import { QuestionComposer } from './chat-question'
import type { AgentQuestionRequest } from '@renderer/lib/agent-stream'
import { Button } from '@renderer/components/ui/button'
import {
  Composer,
  ComposerActionGroup,
  ComposerActions,
  ComposerInput,
  ComposerSubmit,
  getComposerText
} from '@renderer/components/ui/composer'
import type { ComposerValue } from '@renderer/components/ui/composer'
import { composerDraftsAtom } from '@renderer/state/workspace/session-ui-store'
import { idleComposerShortcutsAtom, shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { followUpBehaviorAtom } from '@renderer/state/workspace/settings-atoms'
import type { FollowUpBehavior } from '../../../../../shared/settings'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { ArrowUpIcon, QueueIcon } from '@renderer/components/icons'
import { useAtom, useAtomValue } from 'jotai'
import { memo, useCallback, useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

const EMPTY_DRAFT: ComposerValue = []

export interface ChatComposerProps {
  readonly streamId: string
  readonly placeholder: string
  readonly question?: AgentQuestionRequest
  readonly inputLabel: string
  readonly describedBy?: string
  readonly submitDisabled?: boolean
  readonly isStreaming?: boolean
  readonly onCancel?: () => void
  readonly footerSlot?: ReactNode
  readonly onRegisterInsert?: (insert: (text: string) => void) => () => void
  readonly onSend: (text: string, behavior: FollowUpBehavior) => Promise<void>
}

function useRegisterInsert(
  onRegisterInsert: ((insert: (text: string) => void) => () => void) | undefined,
  insert: (text: string) => void
): void {
  const insertRef = useRef(insert)

  useEffect(() => {
    insertRef.current = insert
  }, [insert])

  useEffect(() => {
    if (!onRegisterInsert) {
      return
    }
    return onRegisterInsert((text) => insertRef.current(text))
  }, [onRegisterInsert])
}

export const ChatComposer = memo(function ChatComposer({
  streamId,
  question,
  placeholder,
  inputLabel,
  describedBy,
  submitDisabled = false,
  isStreaming = false,
  onCancel,
  footerSlot,
  onRegisterInsert,
  onSend
}: ChatComposerProps): React.JSX.Element {
  const [drafts, setDrafts] = useAtom(composerDraftsAtom)
  const draft = drafts[streamId] ?? EMPTY_DRAFT
  const keys = useAtomValue(isStreaming ? shortcutsAtom : idleComposerShortcutsAtom)
  const behavior = useAtomValue(followUpBehaviorAtom)
  const alternateBehavior = behavior === 'queue' ? 'steer' : 'queue'
  const format = useFormatForDisplay()
  const sendLabel = !isStreaming ? 'Send' : behavior === 'queue' ? 'Queue message' : 'Steer reply'
  const showSend = !isStreaming || !!getComposerText(draft).trim()
  const hint = (label: string, shortcuts: typeof keys.submitMessage) =>
    shortcuts.length ? label + ' (' + format(shortcuts[0]) + ')' : label

  const updateDraft = useCallback(
    (updater: ComposerValue | ((current: ComposerValue) => ComposerValue)): void => {
      setDrafts((all) => {
        const current = all[streamId] ?? EMPTY_DRAFT
        const next = typeof updater === 'function' ? updater(current) : updater
        if (next.length === 0) {
          if (!(streamId in all)) {
            return all
          }
          const { [streamId]: _removed, ...rest } = all
          return rest
        }
        return { ...all, [streamId]: next }
      })
    },
    [setDrafts, streamId]
  )

  useRegisterInsert(onRegisterInsert, (text: string) => {
    updateDraft((current) => {
      const prefix = current.length > 0 ? ' ' : ''
      return [...current, { type: 'text', text: `${prefix}${text} ` }]
    })
  })

  return (
    <div className="session-composer flex min-w-0 flex-col gap-1.5">
      {question ? (
        <QuestionComposer key={question.requestId} request={question} streamId={streamId} />
      ) : null}
      <div className="session-composer-default grid min-w-0 gap-1.5">
        <Composer
          className="w-full [--composer-min-rows:1] [--composer-padding:--spacing(2)] [--composer-radius:22px]"
          layout="adaptive"
          submitDisabled={submitDisabled}
          shortcuts={keys}
          value={draft}
          onSubmit={(next, alternate) => {
            const text = getComposerText(next).trim()
            if (text.length === 0) {
              return
            }
            updateDraft(EMPTY_DRAFT)
            void onSend(text, alternate ? alternateBehavior : behavior)
          }}
          onValueChange={updateDraft}
        >
          <ComposerInput
            aria-describedby={describedBy}
            aria-label={inputLabel}
            className="px-[calc(--spacing(4)-1px)] in-[[data-layout=adaptive]:not([data-multiline])]:px-0 in-[[data-layout=adaptive]:not([data-multiline])]:ps-2 in-[[data-layout=adaptive]:not([data-multiline])]:pe-0"
            placeholder={placeholder}
          />
          <ComposerActions>
            <ComposerActionGroup align="end">
              {showSend ? (
                <ComposerSubmit
                  aria-label={sendLabel}
                  title={
                    isStreaming
                      ? [
                          hint(sendLabel, keys.submitMessage),
                          hint(
                            behavior === 'queue' ? 'Steer reply' : 'Queue message',
                            keys.submitAlternate
                          )
                        ].join(' · ')
                      : hint(sendLabel, keys.submitMessage)
                  }
                  render={
                    <Button
                      aria-label={sendLabel}
                      variant={isStreaming ? 'secondary' : 'default'}
                      className="rounded-full before:rounded-full"
                      size="icon-sm"
                    >
                      {isStreaming && behavior === 'queue' ? <QueueIcon /> : <ArrowUpIcon />}
                    </Button>
                  }
                />
              ) : null}
              {isStreaming && onCancel ? (
                <Button
                  aria-label="Stop"
                  className="rounded-full before:rounded-full"
                  onClick={onCancel}
                  size="icon-sm"
                  type="button"
                  title="Stop"
                >
                  <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-current" />
                </Button>
              ) : null}
            </ComposerActionGroup>
          </ComposerActions>
        </Composer>
        {footerSlot}
      </div>
    </div>
  )
})
