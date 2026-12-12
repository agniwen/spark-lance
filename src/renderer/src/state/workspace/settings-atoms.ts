import { toastManager } from '@renderer/components/ui/toast'
import { client, orpc } from '@renderer/lib/orpc'
import { bindingOverrides, defaultBindings, readBindings } from '@renderer/lib/shortcuts'
import type { Bindings } from '@renderer/lib/shortcuts'
import type { QueryClient } from '@tanstack/react-query'
import type { AcpProviderId } from '../../../../shared/contract'
import type { PreferencesPatch, SettingsSnapshot } from '../../../../shared/settings'
import { atom, createStore } from 'jotai'
import { atomWithStorage } from 'jotai/utils'

export type ThemePreference = SettingsSnapshot['theme']
export const SELECTED_PROVIDER_STORAGE_KEY = 'spark-lance:selected-provider'
const storedSelectedProvider = atomWithStorage<unknown>(
  SELECTED_PROVIDER_STORAGE_KEY,
  null,
  undefined,
  { getOnInit: true }
)
export function isAcpProviderId(value: unknown): value is AcpProviderId {
  return value === 'grok' || value === 'codex' || value === 'pi' || value === 'claude'
}

export const selectedProviderAtom = atom(
  (get): AcpProviderId | null => {
    const value = get(storedSelectedProvider)
    return isAcpProviderId(value) ? value : null
  },
  (_get, set, value: AcpProviderId | null): void => {
    set(storedSelectedProvider, value)
  }
)

function oldValue<T>(name: string, parse: (value: unknown) => T): T {
  try {
    return parse(JSON.parse(localStorage.getItem('spark-lance:' + name) ?? 'null'))
  } catch {
    return parse(null)
  }
}

export function shortcutPreferences(
  keys: Partial<Bindings>
): NonNullable<PreferencesPatch['shortcuts']> {
  return Object.fromEntries(Object.entries(keys).map(([id, value]) => [id, [...value]]))
}

function legacyPreferences(): PreferencesPatch {
  const theme = oldValue('theme', (value) =>
    value === 'dark' || value === 'light' ? value : 'system'
  )
  const submitWithModEnter = oldValue('submit-with-mod-enter', (value) => value === true)
  const defaults = defaultBindings(submitWithModEnter)
  const keys = oldValue('shortcuts', (value) => readBindings(value, defaults))
  return {
    theme,
    submitWithModEnter,
    shortcuts: shortcutPreferences(bindingOverrides(keys, defaults))
  }
}

const fallback: SettingsSnapshot = {
  revision: 0,
  providerVersion: 0,
  theme: 'system',
  submitWithModEnter: false,
  followUpBehavior: 'queue',
  shortcuts: {},
  source: 'defaults',
  error: null,
  warning: null,
  review: null
}
export const settingsAtom = atom<SettingsSnapshot>(fallback)
export const settingsBlockedAtom = atom((get) =>
  Boolean(get(settingsAtom).error || get(settingsAtom).review)
)
export const workspaceStore = createStore()

function notifyError(error: unknown) {
  toastManager.error('Could not update settings', {
    description: error instanceof Error ? error.message : 'Try again.'
  })
}

export function acceptSettings(next: SettingsSnapshot) {
  const previous = workspaceStore.get(settingsAtom)
  if (next.revision > previous.revision) {
    workspaceStore.set(settingsAtom, next)
  }
}

export async function initializeSettings(queryClient: QueryClient) {
  try {
    const initial = await client.settings.initialize(legacyPreferences())
    acceptSettings(initial)
  } catch (error) {
    workspaceStore.set(settingsAtom, {
      ...fallback,
      error: error instanceof Error ? error.message : 'Could not load settings.'
    })
  }
  let version = workspaceStore.get(settingsAtom).providerVersion
  workspaceStore.sub(settingsAtom, () => {
    const current = workspaceStore.get(settingsAtom)
    if (version !== current.providerVersion) {
      version = current.providerVersion
      void queryClient.invalidateQueries({ queryKey: orpc.provider.key() })
      void queryClient.invalidateQueries({ queryKey: orpc.session.status.key() })
    }
  })
  const controller = new AbortController()
  window.addEventListener('pagehide', () => controller.abort(), { once: true })
  async function subscribe() {
    try {
      const stream = await client.settings.changes(undefined, { signal: controller.signal })
      for await (const next of stream) {
        acceptSettings(next)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        notifyError(error)
      }
    }
    if (!controller.signal.aborted) {
      window.setTimeout(() => void subscribe(), 1500)
    }
  }
  void subscribe()
  return workspaceStore.get(settingsAtom).theme
}

export const updateSettingsAtom = atom(null, async (get, _set, patch: PreferencesPatch) => {
  const { revision } = get(settingsAtom)
  try {
    acceptSettings(await client.settings.update({ revision, patch }))
  } catch (error) {
    notifyError(error)
  }
})

export const themeAtom = atom(
  (get) => get(settingsAtom).theme,
  (_get, set, theme: ThemePreference) => set(updateSettingsAtom, { theme })
)

export const followUpBehaviorAtom = atom(
  (get) => get(settingsAtom).followUpBehavior,
  (_get, set, followUpBehavior: SettingsSnapshot['followUpBehavior']) =>
    set(updateSettingsAtom, { followUpBehavior })
)

export const submitWithModEnterAtom = atom(
  (get) => get(settingsAtom).submitWithModEnter,
  (_get, set, submitWithModEnter: boolean) => set(updateSettingsAtom, { submitWithModEnter })
)
