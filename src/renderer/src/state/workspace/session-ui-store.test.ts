import { expect, test } from 'bun:test'
import { createStore } from 'jotai'
import {
  clearSessionUiStateAtom,
  composerDraftsAtom,
  createDefaultTerminalPaneState,
  defaultDiffPaneState,
  diffPaneStatesAtom,
  lastSessionIdAtom,
  terminalPaneStatesAtom
} from './session-ui-store'

test('session-ui-store persists and clears drafts, terminal tabs, diff state, and lastSessionId per session', () => {
  const store = createStore()

  store.set(composerDraftsAtom, {
    'session-s1:primary': [{ type: 'text', text: 'hello s1' }],
    'session-s1:side-1': [{ type: 'text', text: 'side note' }],
    'session-s2:primary': [{ type: 'text', text: 'hello s2' }]
  })

  store.set(terminalPaneStatesAtom, {
    s1: {
      ...createDefaultTerminalPaneState('/repo-1'),
      activeId: 'term-2',
      nextSeq: 3
    },
    s2: createDefaultTerminalPaneState('/repo-2')
  })

  store.set(diffPaneStatesAtom, {
    s1: { ...defaultDiffPaneState, diffStyle: 'split', selectedPath: 'src/app.ts' },
    s2: { ...defaultDiffPaneState, sidebarMode: 'list' }
  })

  store.set(lastSessionIdAtom, 's1')

  store.set(clearSessionUiStateAtom, 's1')

  expect(store.get(composerDraftsAtom)).toEqual({
    'session-s2:primary': [{ type: 'text', text: 'hello s2' }]
  })
  expect(store.get(terminalPaneStatesAtom)).toEqual({
    s2: createDefaultTerminalPaneState('/repo-2')
  })
  expect(store.get(diffPaneStatesAtom)).toEqual({
    s2: { ...defaultDiffPaneState, sidebarMode: 'list' }
  })
  expect(store.get(lastSessionIdAtom)).toEqual(null)
})

test('clearSessionUiStateAtom leaves lastSessionIdAtom intact when clearing another session', () => {
  const store = createStore()
  store.set(lastSessionIdAtom, 's2')
  store.set(clearSessionUiStateAtom, 's1')
  expect(store.get(lastSessionIdAtom)).toEqual('s2')
})
