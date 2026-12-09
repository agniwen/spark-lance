import { SettingsPage } from '@renderer/components/page/settings-page'
import { createFileRoute } from '@tanstack/react-router'

export type SettingsTab = 'general' | 'providers'

export interface SettingsSearch {
  readonly tab?: SettingsTab
}

function parseSettingsSearch(search: unknown): SettingsSearch {
  if (typeof search === 'object' && search !== null && 'tab' in search) {
    if (search.tab === 'providers') {
      return { tab: 'providers' }
    }
    if (search.tab === 'general') {
      return { tab: 'general' }
    }
  }
  return {}
}

export const Route = createFileRoute('/_workspace/settings')({
  validateSearch: parseSettingsSearch,
  component: SettingsPage
})
