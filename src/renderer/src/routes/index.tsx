import { NewSessionPage } from '@renderer/components/features/sessions/new-session-page'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: NewSessionPage })
