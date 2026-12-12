import {
  isThemePreference,
  THEME_STORAGE_KEY,
  themeAtom
} from '@renderer/state/workspace/settings-atoms'
import type { ThemePreference } from '@renderer/state/workspace/settings-atoms'
import { useAtomValue } from 'jotai'
import { useEffect } from 'react'

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export function applyTheme(theme: ThemePreference): void {
  const isDark =
    theme === 'dark' || (theme === 'system' && window.matchMedia(DARK_MEDIA_QUERY).matches)
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
}

export function initTheme(): void {
  let theme: ThemePreference = 'system'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw)
      if (isThemePreference(parsed)) {
        theme = parsed
      }
    }
  } catch {
    theme = 'system'
  }
  applyTheme(theme)
}

export function useThemeSync(): void {
  const theme = useAtomValue(themeAtom)

  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') {
      return
    }

    const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY)
    const handleChange = (): void => {
      applyTheme('system')
    }
    mediaQuery.addEventListener('change', handleChange)
    return () => {
      mediaQuery.removeEventListener('change', handleChange)
    }
  }, [theme])
}

export function useResolvedThemeType(): 'light' | 'dark' {
  const theme = useAtomValue(themeAtom)
  if (theme === 'dark') {
    return 'dark'
  }
  if (theme === 'light') {
    return 'light'
  }
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}
