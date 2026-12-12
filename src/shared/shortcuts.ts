import {
  KEY_DISPLAY_SYMBOLS,
  areHotkeysEqual,
  detectPlatform,
  isModifierKey,
  matchesKeyboardEvent,
  normalizeHotkey,
  parseHotkey,
  parseKeyboardEvent,
  validateHotkey
} from '@tanstack/hotkeys'
import type { HotkeyChord, HotkeyPlatform } from '@tanstack/hotkeys'

export const shortcuts = {
  toggleSidebar: { label: 'Toggle sidebar', scope: 'workspace' },
  toggleSidePanel: { label: 'New Side Chat', scope: 'workspace' },
  renameSession: { label: 'Rename session', scope: 'session' },
  archiveSession: { label: 'Archive session', scope: 'session' },
  submitMessage: { label: 'Send message', scope: 'composer' },
  submitAlternate: { label: 'Alternate send while replying', scope: 'composer' },
  insertLineBreak: { label: 'Insert line break', scope: 'composer' },
  undo: { label: 'Undo', scope: 'composer' },
  redo: { label: 'Redo', scope: 'composer' },
  findTerminal: { label: 'Find in terminal', scope: 'terminal' },
  nextMatch: { label: 'Next match', scope: 'terminal' },
  previousMatch: { label: 'Previous match', scope: 'terminal' },
  closeSearch: { label: 'Close search', scope: 'terminal' },
  renameTerminal: { label: 'Rename terminal tab', scope: 'terminalTab' }
} as const

export type ShortcutId = keyof typeof shortcuts
export type Bindings = Record<ShortcutId, ReadonlyArray<HotkeyChord>>
export const shortcutGroups: ReadonlyArray<{ title: string; actions: ReadonlyArray<ShortcutId> }> =
  [
    { title: 'Workspace', actions: ['toggleSidebar', 'toggleSidePanel'] },
    { title: 'Sessions', actions: ['renameSession', 'archiveSession'] },
    {
      title: 'Chat',
      actions: ['submitMessage', 'submitAlternate', 'insertLineBreak', 'undo', 'redo']
    },
    {
      title: 'Terminal',
      actions: ['findTerminal', 'nextMatch', 'previousMatch', 'closeSearch', 'renameTerminal']
    }
  ]
export const shortcutIds = shortcutGroups.flatMap((group) => group.actions)

export function defaultBindings(
  submitWithModEnter: boolean,
  platform: HotkeyPlatform = detectPlatform()
): Bindings {
  const mac = platform === 'mac'
  return {
    toggleSidebar: ['Mod+B'],
    toggleSidePanel: ['Mod+Alt+B'],
    renameSession: ['F2'],
    archiveSession: ['Delete'],
    submitMessage: [submitWithModEnter ? 'Mod+Enter' : 'Enter'],
    submitAlternate: [submitWithModEnter ? 'Mod+Shift+Enter' : 'Mod+Enter'],
    insertLineBreak: submitWithModEnter ? ['Shift+Enter', 'Enter'] : ['Shift+Enter'],
    undo: mac ? ['Mod+Z', 'Control+Z'] : ['Mod+Z'],
    redo: mac ? ['Mod+Shift+Z', 'Control+Shift+Z', 'Control+Y'] : ['Mod+Shift+Z', 'Mod+Y'],
    findTerminal: mac ? ['Mod+F', 'Control+F'] : ['Mod+F'],
    nextMatch: ['Enter'],
    previousMatch: ['Shift+Enter'],
    closeSearch: ['Escape'],
    renameTerminal: ['F2']
  }
}

export function matchesShortcut(event: KeyboardEvent, keys: Bindings[ShortcutId]) {
  return (
    !event.isComposing &&
    event.keyCode !== 229 &&
    keys.some((key) => matchesKeyboardEvent(event, key))
  )
}

export function shortcutConflict(
  bindings: Bindings,
  id: ShortcutId,
  next: Bindings[ShortcutId],
  platform: HotkeyPlatform = detectPlatform()
) {
  const { scope } = shortcuts[id]
  for (const [index, key] of next.entries()) {
    if (next.slice(0, index).some((other) => areHotkeysEqual(key, other, platform))) {
      return { key, owner: id }
    }
    for (const other of shortcutIds) {
      const target = shortcuts[other].scope
      if (id === other || (scope !== 'workspace' && target !== 'workspace' && scope !== target)) {
        continue
      }
      if (bindings[other].some((binding) => areHotkeysEqual(key, binding, platform))) {
        return { key, owner: other }
      }
    }
  }
  return null
}

export function allowedShortcut(
  id: ShortcutId,
  key: string,
  platform: HotkeyPlatform = detectPlatform()
) {
  const check = validateHotkey(key)
  if (!check.valid || check.warnings.length) {
    return false
  }
  const chord = parseHotkey(key, platform)
  if (
    !chord.key ||
    (chord.key.length > 1 &&
      !Object.hasOwn(KEY_DISPLAY_SYMBOLS, chord.key) &&
      !/^(F\d{1,2}|Home|End|PageUp|PageDown|Insert|Clear|CapsLock|NumLock|ScrollLock|Pause|PrintScreen|ContextMenu|Media\w+|Audio\w+|Browser\w+)$/.test(
        chord.key
      ))
  ) {
    return false
  }
  if (chord.ctrl || chord.meta || chord.alt || /^F\d+$/.test(chord.key ?? '')) {
    return true
  }
  if (shortcuts[id].scope === 'workspace') {
    return false
  }
  return ['Enter', 'Delete', 'Backspace', 'Escape'].includes(chord.key ?? '')
}

export function recordedShortcut(
  event: KeyboardEvent,
  platform: HotkeyPlatform = detectPlatform()
): HotkeyChord | null {
  if (
    !event.key ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    isModifierKey(event.key) ||
    event.key === 'AltGraph'
  ) {
    return null
  }
  const parsed = parseKeyboardEvent(event, platform)
  // Option and non-Latin layouts can report a symbol for a letter shortcut.
  if (parsed.code === undefined && /^Key[A-Z]$/.test(event.code) && !/^[a-z]$/i.test(event.key)) {
    return normalizeHotkey({ ...parsed, key: event.code.slice(3) }, platform)
  }
  return normalizeHotkey(parsed, platform)
}

export function sameKeys(a: Bindings[ShortcutId], b: Bindings[ShortcutId]) {
  return a.length === b.length && a.every((key, index) => key === b[index])
}

export function bindingOverrides(bindings: Bindings, defaults: Bindings): Partial<Bindings> {
  const overrides: Partial<Bindings> = {}
  for (const id of shortcutIds) {
    if (!sameKeys(bindings[id], defaults[id])) {
      overrides[id] = bindings[id]
    }
  }
  return overrides
}

export function readBindings(value: unknown, defaults: Bindings): Bindings {
  if (!value || typeof value !== 'object') {
    return defaults
  }
  const bindings = { ...defaults }
  for (const id of shortcutIds) {
    const raw: unknown = Object.getOwnPropertyDescriptor(value, id)?.value
    if (!Array.isArray(raw)) {
      continue
    }
    const keys: Array<HotkeyChord> = []
    for (const item of raw) {
      if (typeof item !== 'string' || !allowedShortcut(id, item)) {
        continue
      }
      const normalized = normalizeHotkey(item)
      if (!keys.includes(normalized)) {
        keys.push(normalized)
      }
    }
    if (keys.length || raw.length === 0) {
      bindings[id] = keys
    }
  }
  // Validate after applying all overrides so bindings can move between actions.
  // Restoring one default can expose another conflict. Leave unrelated overrides intact.
  while (true) {
    const conflict = shortcutIds.find(
      (id) => bindings[id] !== defaults[id] && shortcutConflict(bindings, id, bindings[id])
    )
    if (!conflict) {
      break
    }
    bindings[conflict] = defaults[conflict]
  }
  return bindings
}
