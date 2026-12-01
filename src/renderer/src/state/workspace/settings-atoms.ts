import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'

export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_STORAGE_KEY = 'spark-lance:theme'
export const SUBMIT_WITH_MOD_ENTER_STORAGE_KEY = 'spark-lance:submit-with-mod-enter'

const storedTheme = atomWithStorage<unknown>(THEME_STORAGE_KEY, 'system', undefined, {
  getOnInit: true
})

const storedSubmitWithModEnter = atomWithStorage<unknown>(
  SUBMIT_WITH_MOD_ENTER_STORAGE_KEY,
  false,
  undefined,
  { getOnInit: true }
)

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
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

export const submitWithModEnterAtom = atom(
  (get): boolean => get(storedSubmitWithModEnter) === true,
  (_get, set, value: boolean): void => {
    set(storedSubmitWithModEnter, value)
  }
)
