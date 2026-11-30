import { NewSession } from '@renderer/components/new-session'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: NewSession })
