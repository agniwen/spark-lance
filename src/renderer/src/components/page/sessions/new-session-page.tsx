import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import {
  Composer,
  ComposerActionGroup,
  ComposerActions,
  ComposerInput,
  ComposerSubmit,
  getComposerText
} from '@renderer/components/ui/composer'
import type { ComposerValue } from '@renderer/components/ui/composer'
import { ArrowUpIcon } from '@phosphor-icons/react/dist/csr/ArrowUp'
import { insertPlainText } from '@renderer/lib/composer-document'
import { shortcuts } from '@renderer/lib/shortcuts'
import { submitWithModEnterAtom } from '@renderer/state/workspace/settings-atoms'
import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { useQuery } from '@tanstack/react-query'
import { useAtomValue } from 'jotai'
import { useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent } from 'react'
import {
  getAgentStreamSnapshot,
  startAgentStream,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import { orpc } from '@renderer/lib/orpc'
import { SessionsSidebar } from './sessions-sidebar'

export function NewSessionPage(): React.JSX.Element {
  const [draft, setDraft] = useState<ComposerValue>([])
  const composerRef = useRef<HTMLFormElement>(null)
  const submitWithModEnter = useAtomValue(submitWithModEnterAtom)
  const status = useQuery(orpc.session.status.queryOptions())

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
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
      composerRef.current?.requestSubmit()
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
  const stream = useSyncExternalStore(subscribeAgentStream, getAgentStreamSnapshot)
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
      <WorkspaceSidebarContent>
        <SessionsSidebar />
      </WorkspaceSidebarContent>

      <section className="session-workspace" aria-labelledby="session-title">
        <ScrollArea className="session-scroll" scrollFade>
          <div className="session-body">
            <h1 id="session-title">New session</h1>
            {stream.phase === 'streaming' || stream.phase === 'done' ? <p>{stream.text}</p> : null}
            {stream.phase === 'error' ? <p>{stream.message}</p> : null}
          </div>
        </ScrollArea>

        <span className="sr-only" id="agent-status">
          {statusLabel}
        </span>
        <Composer
          ref={composerRef}
          className="w-full [--composer-min-rows:1] [--composer-padding:--spacing(2)] [--composer-radius:22px]"
          layout="adaptive"
          submitDisabled={!agentConnected || stream.phase === 'streaming'}
          submitOnEnter={submitWithModEnter ? 'never' : 'always'}
          value={draft}
          onSubmit={(next) => {
            const text = getComposerText(next).trim()
            if (text.length === 0) {
              return
            }
            void startAgentStream(text)
            setDraft([])
          }}
          onValueChange={setDraft}
        >
          <ComposerInput
            aria-describedby="agent-status"
            aria-label="Task prompt"
            className="px-[calc(--spacing(4)-1px)] in-[[data-layout=adaptive]:not([data-multiline])]:px-0 in-[[data-layout=adaptive]:not([data-multiline])]:ps-2 in-[[data-layout=adaptive]:not([data-multiline])]:pe-0"
            onKeyDown={handleComposerKeyDown}
            placeholder="Describe a task…"
          />
          <ComposerActions>
            <ComposerActionGroup align="end">
              <ComposerSubmit
                aria-label="Send"
                render={
                  <Button
                    aria-label="Send"
                    className="rounded-full before:rounded-full"
                    size="icon-sm"
                  >
                    <ArrowUpIcon />
                  </Button>
                }
              />
            </ComposerActionGroup>
          </ComposerActions>
        </Composer>
      </section>
    </>
  )
}
