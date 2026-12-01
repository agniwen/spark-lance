import { NewSessionPage } from '@renderer/components/page/sessions/new-session-page'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_workspace/')({ component: NewSessionPage })
