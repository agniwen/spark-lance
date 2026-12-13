import type { UnreadEventDto } from '../../../../shared/contract'
import { atom } from 'jotai'

type Replies = ReadonlyMap<string, ReadonlyMap<string, string>>

// One entry per panel, independent of live activity (e.g. a pending question).
export function applyUnreadEvent(previous: Replies, event: UnreadEventDto): Replies {
  if (event.type === 'snapshot') {
    const next = new Map<string, Map<string, string>>()
    for (const { sessionId, panelId, turnId } of event.replies) {
      const panels = next.get(sessionId) ?? new Map<string, string>()
      panels.set(panelId, turnId)
      next.set(sessionId, panels)
    }
    return next
  }

  const { sessionId, panelId, turnId } = event
  const sessions = new Map(previous)
  const panels = new Map(previous.get(sessionId))
  if (turnId === null) {
    panels.delete(panelId)
  } else {
    panels.set(panelId, turnId)
  }
  if (panels.size) {
    sessions.set(sessionId, panels)
  } else {
    sessions.delete(sessionId)
  }
  return sessions
}

export const unreadRepliesAtom = atom<Replies>(new Map())
