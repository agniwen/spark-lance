import type { EnvMode, SessionDto } from '../../../../../shared/contract'
import { createContext, useContext } from 'react'

export type SessionAttentionStatus =
  | 'idle'
  | 'running'
  | 'awaiting_approval'
  | 'awaiting_input'
  | 'error'
  | 'unread'

export interface SessionContextValue {
  readonly sessionId: string
  readonly projectId: string | null
  readonly terminalRoots: ReadonlyArray<string>
  readonly roots: ReadonlyArray<string>
  readonly cwd: string | null
  readonly worktreePath: string | null
  readonly branch: string | null
  readonly envMode: EnvMode
  readonly envLocked: boolean
  readonly isMultiRoot: boolean
  readonly isScratch: boolean
  readonly onBeforeFirstSend: (prompt: string) => Promise<SessionDto | null>
  readonly registerComposerInsert: (panelId: string, insert: (text: string) => void) => () => void
  readonly openWorkspaceDiff: () => void
  readonly citeReference: (text: string) => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

export const SessionProvider = SessionContext.Provider

export function useSessionContext(): SessionContextValue {
  const value = useContext(SessionContext)
  if (!value) {
    throw new Error('useSessionContext must be used inside SessionProvider')
  }
  return value
}
