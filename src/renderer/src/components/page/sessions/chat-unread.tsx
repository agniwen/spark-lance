import { client } from '@renderer/lib/orpc'
import { applyUnreadEvent, unreadRepliesAtom } from '@renderer/state/workspace/unread'
import { atom, useAtomValue, useSetAtom } from 'jotai'
import { useEffect, useMemo, useRef } from 'react'
import { parsePanelStreamId } from '../../../../../shared/agent-turn'

export function useUnreadChanges() {
  const setReplies = useSetAtom(unreadRepliesAtom)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let retry: number | undefined
    async function watch() {
      try {
        const changes = await client.session.unreadChanges(undefined, { signal })
        for await (const event of changes) {
          if (signal.aborted) {
            return
          }
          setReplies((previous) => applyUnreadEvent(previous, event))
        }
      } catch {
        // Reconnecting always starts with the current unread panels, including background replies.
      }
      if (!signal.aborted) {
        retry = window.setTimeout(() => void watch(), 1500)
      }
    }
    void watch()
    return () => {
      controller.abort()
      window.clearTimeout(retry)
    }
  }, [setReplies])
}

export function useSessionUnread(sessionId: string) {
  return useAtomValue(
    useMemo(() => atom((get) => get(unreadRepliesAtom).has(sessionId)), [sessionId])
  )
}

export function useUnreadTurn(streamId: string) {
  return useAtomValue(
    useMemo(() => {
      const key = streamId.startsWith('session-') ? parsePanelStreamId(streamId) : null
      return atom((get) =>
        key ? get(unreadRepliesAtom).get(key.sessionId)?.get(key.panelId) : undefined
      )
    }, [streamId])
  )
}

export function PanelUnreadDot({ streamId, closable }: { streamId: string; closable: boolean }) {
  const turnId = useUnreadTurn(streamId)
  if (turnId) {
    return <span className="workspace-unread-dot" role="img" aria-label="Unread reply" />
  }
  // Keep the close target stationary when pointer-down activates the panel.
  return closable ? <span aria-hidden="true" className="size-1.5 shrink-0" /> : null
}

// Observe the end of the actual reply, not the queue or the end of the scroll area.
function useReadReceipt(streamId: string, turnId: string, active: boolean) {
  const marker = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const target = marker.current
    if (!target) {
      return
    }
    let visible = false
    let pending = false
    const acknowledge = () => {
      if (!visible || pending || !target.isConnected || document.hidden || !document.hasFocus()) {
        return
      }
      pending = true
      void client.session.markRead({ ...parsePanelStreamId(streamId), turnId }).catch(() => {
        pending = false
      })
    }
    const observer = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting ?? false
      acknowledge()
    })
    const observe = () => {
      observer.observe(target)
      window.addEventListener('focus', acknowledge)
      document.addEventListener('visibilitychange', acknowledge)
    }
    // Scrolling a split with a trackpad doesn't necessarily move keyboard focus.
    const scrollArea = target.closest('.session-scroll')
    if (active) {
      observe()
    } else {
      scrollArea?.addEventListener('wheel', observe, { once: true, passive: true })
    }
    return () => {
      observer.disconnect()
      scrollArea?.removeEventListener('wheel', observe)
      window.removeEventListener('focus', acknowledge)
      document.removeEventListener('visibilitychange', acknowledge)
    }
  }, [streamId, turnId, active])
  return marker
}

export function ReadReceipt({
  streamId,
  turnId,
  active
}: {
  streamId: string
  turnId: string
  active: boolean
}) {
  const marker = useReadReceipt(streamId, turnId, active)
  return (
    <span
      ref={marker}
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-1/2 size-px"
    />
  )
}
