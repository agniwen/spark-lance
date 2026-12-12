import { bindingOverrides, defaultBindings, readBindings, sameKeys } from '@renderer/lib/shortcuts'
import type { Bindings } from '@renderer/lib/shortcuts'
import { atom } from 'jotai'
import {
  settingsAtom,
  shortcutPreferences,
  submitWithModEnterAtom,
  updateSettingsAtom
} from './settings-atoms'

export const shortcutDefaultsAtom = atom((get) => defaultBindings(get(submitWithModEnterAtom)))

export const shortcutsAtom = atom(
  (get) => readBindings(get(settingsAtom).shortcuts, get(shortcutDefaultsAtom)),
  (get, set, bindings: Bindings) => {
    const keys = bindingOverrides(bindings, get(shortcutDefaultsAtom))
    return set(updateSettingsAtom, { shortcuts: shortcutPreferences(keys) })
  }
)

export const idleComposerShortcutsAtom = atom((get): Bindings => {
  const keys = get(shortcutsAtom)
  // Mod+Enter used to insert a line break. Keep that behavior outside replies with default keys.
  const keepLineBreak =
    sameKeys(keys.submitAlternate, ['Mod+Enter']) && sameKeys(keys.insertLineBreak, ['Shift+Enter'])
  return {
    ...keys,
    submitAlternate: [],
    insertLineBreak: keepLineBreak ? ['Shift+Enter', 'Mod+Enter'] : keys.insertLineBreak
  }
})
