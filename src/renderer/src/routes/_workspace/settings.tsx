import { SettingsPage } from '@renderer/components/page/settings-page'
import { createFileRoute } from '@tanstack/react-router'

export type SettingsTab = 'general' | 'shortcuts' | 'providers' | 'archived'

export interface SettingsSearch {
  readonly tab?: SettingsTab
}

function parseSettingsSearch(search: unknown): SettingsSearch {
  if (typeof search === 'object' && search !== null && 'tab' in search) {
    const { tab } = search
    if (tab === 'general' || tab === 'shortcuts' || tab === 'providers' || tab === 'archived') {
      return { tab }
    }
  }
  return {}
}

export const Route = createFileRoute('/_workspace/settings')({
  validateSearch: parseSettingsSearch,
  component: SettingsPage
})
