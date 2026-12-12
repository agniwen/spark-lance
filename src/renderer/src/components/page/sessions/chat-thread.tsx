import { ArrowDownIcon, ChevronRightIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { ChatQueue } from './chat-queue'
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

interface ReadingPosition {
  top: number
  atEnd: boolean
  row?: string
  offset?: number
  open: Set<string>
}

const positions = new Map<string, ReadingPosition>()
const ReadingContext = createContext<ReadingPosition | null>(null)

export function ChatDisclosure({
  id,
  label,
  children
}: {
  id: string
  label: ReactNode
  children: ReactNode
}) {
  const position = useContext(ReadingContext)
  return (
    <Collapsible
      className="chat-disclosure"
      defaultOpen={position?.open.has(id)}
      onOpenChange={(open) => {
        if (open) {
          position?.open.add(id)
        } else {
          position?.open.delete(id)
        }
      }}
    >
      <CollapsibleTrigger className="chat-disclosure-trigger">
        <ChevronRightIcon aria-hidden="true" className="chat-chevron size-3.5 shrink-0" />
        {label}
      </CollapsibleTrigger>
      <CollapsiblePanel className="chat-disclosure-body">{children}</CollapsiblePanel>
    </Collapsible>
  )
}

function isElement(value: EventTarget | null): value is Element {
  return value !== null && 'closest' in value
}

export function ChatThread({
  streamId,
  pendingRequest,
  children
}: {
  streamId: string
  pendingRequest?: string
  children: ReactNode
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const thread = useRef<HTMLDivElement>(null)
  const alignQueue = useRef<(() => void) | null>(null)
  const anchorQueue = useCallback(() => {
    const view = viewport.current
    const body = thread.current
    const list = body?.querySelector<HTMLElement>(':scope > .chat-queue')
    if (!view || !body || !list) {
      return
    }
    // Leave space below short threads so they can scroll as the reply grows.
    body.style.marginBlockEnd = Math.max(0, view.clientHeight - body.offsetHeight) + 'px'
    let top = list.offsetTop
    alignQueue.current = () => {
      const next = list.offsetTop
      if (next !== top) {
        view.scrollTop += next - top
        top = next
      }
    }
    return () => {
      alignQueue.current = null
      body.style.marginBlockEnd = ''
    }
  }, [])
  // The drag controller measures targets in requestAnimationFrame, before ResizeObserver.
  useLayoutEffect(() => {
    alignQueue.current?.()
  })

  const [saved] = useState<ReadingPosition>(
    () => positions.get(streamId) ?? { top: 0, atEnd: true, open: new Set() }
  )
  const [showJump, setShowJump] = useState(false)
  const [requestOffscreen, setRequestOffscreen] = useState(false)
  // Keep the reader's position when a request arrives out of view.
  useLayoutEffect(() => {
    if (!pendingRequest) {
      return
    }
    const actions = thread.current?.querySelector('[data-request-actions]')
    if (!actions) {
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => setRequestOffscreen(!entry.isIntersecting),
      { root: viewport.current }
    )
    observer.observe(actions)
    return () => observer.disconnect()
  }, [pendingRequest])
  useLayoutEffect(() => {
    const view = viewport.current
    const body = thread.current
    if (!view || !body) {
      return
    }
    const position = { ...saved }
    const remaining = () => view.scrollHeight - view.clientHeight - view.scrollTop
    const selected = () => {
      const selection = window.getSelection()
      return selection && !selection.isCollapsed && body.contains(selection.anchorNode)
    }
    const scroll = () => {
      position.atEnd = remaining() <= 3 && !selected()
      setShowJump(remaining() > 24)
    }
    const selectionChange = () => {
      if (selected()) {
        position.atEnd = false
      } else if (remaining() <= 3) {
        position.atEnd = true
      }
    }
    const rows = () => Array.from(body.querySelectorAll<HTMLElement>('[data-chat-row]'))
    if (position.atEnd) {
      view.scrollTop = view.scrollHeight
    } else {
      const row = rows().find((el) => el.dataset.chatRow === position.row)
      view.scrollTop = row
        ? row.getBoundingClientRect().top -
          view.getBoundingClientRect().top +
          view.scrollTop -
          (position.offset ?? 0)
        : position.top
    }
    const resize = new ResizeObserver(() => {
      if (alignQueue.current) {
        alignQueue.current()
      } else if (position.atEnd && !selected()) {
        view.scrollTop = view.scrollHeight
      }
      setShowJump(remaining() > 24)
    })
    const toggle = (event: MouseEvent) => {
      const button = isElement(event.target) && event.target.closest('.chat-disclosure-trigger')
      if (!button) {
        return
      }
      position.atEnd = false
      const top = button.getBoundingClientRect().top
      requestAnimationFrame(() => {
        if (button.isConnected) {
          view.scrollTop += button.getBoundingClientRect().top - top
        }
      })
    }
    resize.observe(body)
    resize.observe(view)
    view.addEventListener('scroll', scroll)
    view.addEventListener('click', toggle, true)
    document.addEventListener('selectionchange', selectionChange)
    return () => {
      resize.disconnect()
      view.removeEventListener('scroll', scroll)
      view.removeEventListener('click', toggle, true)
      document.removeEventListener('selectionchange', selectionChange)
      position.top = view.scrollTop
      if (!position.atEnd) {
        const top = view.getBoundingClientRect().top
        const row = rows().find((el) => el.getBoundingClientRect().bottom > top)
        position.row = row?.dataset.chatRow
        position.offset = row ? row.getBoundingClientRect().top - top : 0
      }
      positions.delete(streamId)
      positions.set(streamId, position)
      if (positions.size > 64) {
        const oldest = positions.keys().next().value
        if (oldest) {
          positions.delete(oldest)
        }
      }
    }
  }, [saved, streamId])

  return (
    <ReadingContext.Provider value={saved}>
      <div className="relative min-h-0 min-w-0">
        <ScrollArea viewportRef={viewport} className="session-scroll" scrollFade>
          <div ref={thread} className="session-thread">
            {children}
            <ChatQueue streamId={streamId} anchor={anchorQueue} />
          </div>
        </ScrollArea>
        {pendingRequest ? (
          requestOffscreen ? (
            <Button
              className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-sm"
              size="sm"
              onClick={() => {
                const view = viewport.current
                const request = thread.current?.querySelector('[data-chat-request]')
                if (!view || !request) {
                  return
                }
                // Only scroll this panel's messages. Keep the actions visible on tall requests.
                const rect = request.getBoundingClientRect()
                const space = view.clientHeight - rect.height
                const offset = space >= 0 ? space / 2 : space - 24
                view.scrollTop += rect.top - view.getBoundingClientRect().top - offset
              }}
            >
              Review request
            </Button>
          ) : null
        ) : showJump ? (
          <Button
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-sm"
            aria-label="Scroll to latest message"
            size="icon-sm"
            variant="outline"
            onClick={() => {
              if (viewport.current) {
                viewport.current.scrollTop = viewport.current.scrollHeight
              }
            }}
          >
            <ArrowDownIcon aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </ReadingContext.Provider>
  )
}
