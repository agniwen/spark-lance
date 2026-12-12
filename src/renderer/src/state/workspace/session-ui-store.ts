import type { ComposerValue } from '@renderer/components/ui/composer'
import type { SessionDto } from '../../../../shared/contract'
import { atom } from 'jotai'

export interface TerminalTab {
  readonly id: string
  readonly title: string
  readonly cwd: string | null
}

export interface TerminalPaneState {
  readonly tabs: ReadonlyArray<TerminalTab>
  readonly activeId: string
  readonly nextSeq: number
}

export interface DiffPaneState {
  readonly diffStyle: 'split' | 'unified'
  readonly sidebarMode: 'tree' | 'list'
  readonly selectedPath: string | null
}

export function createDefaultTerminalPaneState(cwd: string | null): TerminalPaneState {
  return {
    tabs: [{ id: 'term-1', title: 'Terminal 1', cwd }],
    activeId: 'term-1',
    nextSeq: 2
  }
}

export const defaultDiffPaneState: DiffPaneState = {
  diffStyle: 'unified',
  sidebarMode: 'tree',
  selectedPath: null
}

export const composerDraftsAtom = atom<Readonly<Record<string, ComposerValue>>>({})

export const restoreComposerDraftAtom = atom(null, (get, set, streamId: string, prompt: string) => {
  const drafts = get(composerDraftsAtom)
  const draft = drafts[streamId] ?? []
  set(composerDraftsAtom, {
    ...drafts,
    [streamId]: [...draft, { type: 'text', text: (draft.length ? '\n' : '') + prompt }]
  })
})

export const terminalPaneStatesAtom = atom<Readonly<Record<string, TerminalPaneState>>>({})

export const diffPaneStatesAtom = atom<Readonly<Record<string, DiffPaneState>>>({})

export const sidebarCollapsedProjectsAtom = atom<ReadonlySet<string>>(new Set<string>())

export const draftSessionAtom = atom<SessionDto | null>(null)

export const lastSessionIdAtom = atom<string | null>(null)

export const clearSessionUiStateAtom = atom(null, (get, set, sessionId: string): void => {
  const draftPrefix = `session-${sessionId}:`
  const currentDrafts = get(composerDraftsAtom)
  let draftsChanged = false
  const nextDrafts: Record<string, ComposerValue> = {}
  for (const [key, value] of Object.entries(currentDrafts)) {
    if (key.startsWith(draftPrefix)) {
      draftsChanged = true
    } else {
      nextDrafts[key] = value
    }
  }
  if (draftsChanged) {
    set(composerDraftsAtom, nextDrafts)
  }

  const currentTerminals = get(terminalPaneStatesAtom)
  if (sessionId in currentTerminals) {
    const { [sessionId]: _removed, ...rest } = currentTerminals
    set(terminalPaneStatesAtom, rest)
  }

  const currentDiffs = get(diffPaneStatesAtom)
  if (sessionId in currentDiffs) {
    const { [sessionId]: _removed, ...rest } = currentDiffs
    set(diffPaneStatesAtom, rest)
  }

  if (get(lastSessionIdAtom) === sessionId) {
    set(lastSessionIdAtom, null)
  }
})
