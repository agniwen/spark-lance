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
import { insertPlainText } from '@renderer/lib/composer-document'
import { shortcuts } from '@renderer/lib/shortcuts'
import { composerDraftsAtom } from '@renderer/state/workspace/session-ui-store'
import { submitWithModEnterAtom } from '@renderer/state/workspace/settings-atoms'
import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { ArrowUpIcon, StopCircleFilledIcon } from '@wonder-design/icons-react'
import { useAtom, useAtomValue } from 'jotai'
import { memo, useCallback, useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'

const EMPTY_DRAFT: ComposerValue = []

export interface ChatComposerProps {
  readonly streamId: string
  readonly placeholder: string
  readonly inputLabel: string
  readonly describedBy?: string
  readonly submitDisabled?: boolean
  readonly isStreaming?: boolean
  readonly onCancel?: () => void
  readonly footerSlot?: ReactNode
  readonly onRegisterInsert?: (insert: (text: string) => void) => () => void
  readonly onSend: (text: string) => void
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

function handleComposerSubmitKeyDown(
  event: KeyboardEvent<HTMLDivElement>,
  formRef: RefObject<HTMLFormElement | null>,
  submitWithModEnter: boolean
): void {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229
  ) {
    return
  }

  if (!matchesKeyboardEvent(event.nativeEvent, shortcuts.submitMessage.hotkey)) {
    return
  }

  event.preventDefault()
  if (submitWithModEnter) {
    formRef.current?.requestSubmit()
    return
  }

  const input = event.currentTarget
  insertPlainText(input, '\n')
  if (
    Boolean(input.textContent?.endsWith('\n')) &&
    !input.querySelector(':scope > br[data-composer-placeholder]:last-child')
  ) {
    const placeholder = document.createElement('br')
    placeholder.dataset.composerPlaceholder = ''
    input.append(placeholder)
  }
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }))
}

export const ChatComposer = memo(function ChatComposer({
  streamId,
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
  const composerRef = useRef<HTMLFormElement>(null)
  const submitWithModEnter = useAtomValue(submitWithModEnterAtom)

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
    <div className="grid w-full gap-1.5">
      <Composer
        ref={composerRef}
        className="w-full [--composer-min-rows:1] [--composer-padding:--spacing(2)] [--composer-radius:22px]"
        layout="adaptive"
        submitDisabled={submitDisabled}
        submitOnEnter={submitWithModEnter ? 'never' : 'always'}
        value={draft}
        onSubmit={(next) => {
          const text = getComposerText(next).trim()
          if (text.length === 0) {
            return
          }
          onSend(text)
          updateDraft(EMPTY_DRAFT)
        }}
        onValueChange={updateDraft}
      >
        <ComposerInput
          aria-describedby={describedBy}
          aria-label={inputLabel}
          className="px-[calc(--spacing(4)-1px)] in-[[data-layout=adaptive]:not([data-multiline])]:px-0 in-[[data-layout=adaptive]:not([data-multiline])]:ps-2 in-[[data-layout=adaptive]:not([data-multiline])]:pe-0"
          onKeyDown={(event) => handleComposerSubmitKeyDown(event, composerRef, submitWithModEnter)}
          placeholder={placeholder}
        />
        <ComposerActions>
          <ComposerActionGroup align="end">
            {isStreaming && onCancel ? (
              <Button
                aria-label="Stop"
                className="rounded-full before:rounded-full"
                onClick={onCancel}
                size="icon-sm"
                type="button"
                variant="secondary"
              >
                <StopCircleFilledIcon className="size-5" size={16} />
              </Button>
            ) : (
              <ComposerSubmit
                aria-label="Send"
                render={
                  <Button
                    aria-label="Send"
                    className="rounded-full before:rounded-full"
                    size="icon-sm"
                  >
                    <ArrowUpIcon className="size-5" size={16} />
                  </Button>
                }
              />
            )}
          </ComposerActionGroup>
        </ComposerActions>
      </Composer>
      {footerSlot}
    </div>
  )
})
