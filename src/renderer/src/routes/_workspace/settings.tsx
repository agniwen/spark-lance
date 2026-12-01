import { SettingsPage } from '@renderer/components/page/settings-page'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_workspace/settings')({ component: SettingsPage })
