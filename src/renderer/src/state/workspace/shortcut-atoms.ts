import { bindingOverrides, defaultBindings, readBindings } from '@renderer/lib/shortcuts'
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
