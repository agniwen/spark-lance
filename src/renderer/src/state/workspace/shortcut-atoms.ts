import { bindingOverrides, defaultBindings, readBindings } from '@renderer/lib/shortcuts'
import type { Bindings } from '@renderer/lib/shortcuts'
import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import { submitWithModEnterAtom } from './settings-atoms'

const stored = atomWithStorage<unknown>('spark-lance:shortcuts', {}, undefined, { getOnInit: true })

export const shortcutDefaultsAtom = atom((get) => defaultBindings(get(submitWithModEnterAtom)))

export const shortcutsAtom = atom(
  (get) => readBindings(get(stored), get(shortcutDefaultsAtom)),
  (get, set, bindings: Bindings) => {
    set(stored, bindingOverrides(bindings, get(shortcutDefaultsAtom)))
  }
)
