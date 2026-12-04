import { createContext, useContext } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

export interface SessionGridContextValue {
  readonly panelCount: number
  readonly topPanelIds: ReadonlySet<string>
  readonly topLeftPanelId: string | null
  readonly topRightPanelId: string | null
  readonly draggingPanelId: string | null
  readonly startPanelDrag: (
    event: ReactPointerEvent<HTMLElement>,
    panel: { readonly id: string; readonly title: string }
  ) => void
  readonly closePanel: (panelId: string) => void
}

const SessionGridContext = createContext<SessionGridContextValue | null>(null)

export const SessionGridProvider = SessionGridContext.Provider

export function useSessionGridContext(): SessionGridContextValue {
  const value = useContext(SessionGridContext)
  if (!value) {
    throw new Error('useSessionGridContext must be used inside SessionGridProvider')
  }
  return value
}
