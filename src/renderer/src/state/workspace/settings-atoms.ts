import type { AcpProviderId } from '../../../../shared/contract'
import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import { createBooleanAtom } from './persisted-atoms'

export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_STORAGE_KEY = 'spark-lance:theme'
export const SUBMIT_WITH_MOD_ENTER_STORAGE_KEY = 'spark-lance:submit-with-mod-enter'
export const SELECTED_PROVIDER_STORAGE_KEY = 'spark-lance:selected-provider'

const storedTheme = atomWithStorage<unknown>(THEME_STORAGE_KEY, 'system', undefined, {
  getOnInit: true
})

const storedSelectedProvider = atomWithStorage<unknown>(
  SELECTED_PROVIDER_STORAGE_KEY,
  null,
  undefined,
  { getOnInit: true }
)

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function isAcpProviderId(value: unknown): value is AcpProviderId {
  return (
    value === 'grok' ||
    value === 'codex' ||
    value === 'pi' ||
    value === 'claude' ||
    value === 'custom'
  )
}

export const themeAtom = atom(
  (get): ThemePreference => {
    const value = get(storedTheme)
    return isThemePreference(value) ? value : 'system'
  },
  (_get, set, value: ThemePreference): void => {
    set(storedTheme, value)
  }
)

export const selectedProviderAtom = atom(
  (get): AcpProviderId | null => {
    const value = get(storedSelectedProvider)
    return isAcpProviderId(value) ? value : null
  },
  (_get, set, value: AcpProviderId | null): void => {
    set(storedSelectedProvider, value)
  }
)

export const submitWithModEnterAtom = createBooleanAtom(SUBMIT_WITH_MOD_ENTER_STORAGE_KEY, false)
