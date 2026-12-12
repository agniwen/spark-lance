import { expect, test } from 'bun:test'
import {
  bindingOverrides,
  defaultBindings,
  readBindings,
  shortcutConflict,
  shortcutIds,
  shortcuts
} from './shortcuts'

const defaults = defaultBindings(false)

test('every command appears once and both send preferences have conflict-free defaults', () => {
  expect([...shortcutIds].sort()).toEqual(Object.keys(shortcuts).sort())
  for (const submitWithModEnter of [false, true]) {
    const keys = defaultBindings(submitWithModEnter)
    for (const id of shortcutIds) {
      expect(shortcutConflict(keys, id, keys[id])).toEqual(null)
    }
    expect(keys.submitMessage).toEqual([submitWithModEnter ? 'Mod+Enter' : 'Enter'])
    expect(keys.submitAlternate).toEqual([submitWithModEnter ? 'Mod+Shift+Enter' : 'Mod+Enter'])
    expect(keys.insertLineBreak).toEqual(
      submitWithModEnter ? ['Shift+Enter', 'Enter'] : ['Shift+Enter']
    )
  }
})

test('macOS retains Control alternatives alongside Command bindings', () => {
  const mac = defaultBindings(false, 'mac')
  expect(mac.undo).toEqual(['Mod+Z', 'Control+Z'])
  expect(mac.redo).toEqual(['Mod+Shift+Z', 'Control+Shift+Z', 'Control+Y'])
  expect(mac.findTerminal).toEqual(['Mod+F', 'Control+F'])
  expect(defaultBindings(false, 'linux').findTerminal).toEqual(['Mod+F'])
})

test('duplicate bindings report the owner, including other keys on the same command', () => {
  expect(shortcutConflict(defaults, 'toggleSidebar', ['Mod+B', 'Mod+B'])).toEqual({
    key: 'Mod+B',
    owner: 'toggleSidebar'
  })
  expect(shortcutConflict(defaults, 'submitMessage', ['Enter', 'Shift+Enter'])).toEqual({
    key: 'Shift+Enter',
    owner: 'insertLineBreak'
  })
  expect(shortcutConflict(defaults, 'submitMessage', ['Mod+B'])?.owner).toEqual('toggleSidebar')
  expect(shortcutConflict(defaults, 'toggleSidebar', ['Mod+F'])?.owner).toEqual('findTerminal')
})

test('only commands that can run together conflict', () => {
  expect(shortcutConflict(defaults, 'renameSession', defaults.renameTerminal)).toEqual(null)
  expect(shortcutConflict(defaults, 'nextMatch', defaults.submitMessage)).toEqual(null)
  expect(shortcutConflict(defaults, 'previousMatch', defaults.nextMatch)?.owner).toEqual(
    'nextMatch'
  )
})

test('storage round trips multiple bindings, unassigned actions and individual resets', () => {
  const overrides = {
    toggleSidebar: ['Mod+B', 'Mod+Shift+J'],
    renameSession: [],
    submitMessage: []
  }
  const keys = readBindings(overrides, defaults)
  expect(bindingOverrides(keys, defaults)).toEqual(overrides)
  const reset = { ...keys, renameSession: defaults.renameSession }
  expect(bindingOverrides(reset, defaults)).toEqual({
    toggleSidebar: overrides.toggleSidebar,
    submitMessage: []
  })
  expect(bindingOverrides(defaults, defaults)).toEqual({})
  expect(readBindings({}, defaults)).toEqual(defaults)
})

test('moving a shortcut persists and resetting the original action checks its new owner', () => {
  const moved = { toggleSidebar: ['Mod+Alt+B'], toggleSidePanel: [] }
  const keys = readBindings(moved, defaults)
  expect(bindingOverrides(keys, defaults)).toEqual(moved)
  expect(shortcutConflict(keys, 'toggleSidePanel', defaults.toggleSidePanel)?.owner).toEqual(
    'toggleSidebar'
  )
})

test('unrelated customizations follow the General send preference', () => {
  const overrides = bindingOverrides({ ...defaults, archiveSession: [] }, defaults)
  const keys = readBindings(overrides, defaultBindings(true))
  expect(keys.submitMessage).toEqual(['Mod+Enter'])
  expect(keys.insertLineBreak).toEqual(['Shift+Enter', 'Enter'])
  expect(keys.archiveSession).toEqual([])
})

test('malformed storage and typing keys do not replace working defaults', () => {
  expect(readBindings(null, defaults)).toEqual(defaults)
  expect(
    readBindings(
      { toggleSidebar: ['B', 'Shift+A', 'Enter'], undo: [null, 'Control'], redo: 'x' },
      defaults
    )
  ).toEqual(defaults)
  expect(
    readBindings({ toggleSidebar: ['Mod+Shift+J', 'Mod+Shift+J', true] }, defaults).toggleSidebar
  ).toEqual(['Mod+Shift+J'])
  expect(readBindings({ toggleSidebar: ['Mod+Alt+B'] }, defaults)).toEqual(defaults)
})

test('a stale override only resets actions affected by its conflict', () => {
  const keys = readBindings(
    {
      toggleSidebar: ['Mod+K'],
      toggleSidePanel: ['Mod+B'],
      undo: ['Mod+K'],
      archiveSession: []
    },
    defaults
  )
  expect(keys.toggleSidebar).toEqual(defaults.toggleSidebar)
  expect(keys.toggleSidePanel).toEqual(defaults.toggleSidePanel)
  expect(keys.archiveSession).toEqual([])
})
