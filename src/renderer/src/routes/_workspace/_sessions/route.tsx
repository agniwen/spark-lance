import { SessionsWorkspaceLayout } from '@renderer/components/page/sessions/sessions-workspace'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_workspace/_sessions')({
  component: SessionsWorkspaceLayout
})
