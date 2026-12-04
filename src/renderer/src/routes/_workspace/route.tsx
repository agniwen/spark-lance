import { WorkspaceLayout } from '@renderer/components/layout/workspace/workspace-layout'
import { NewSessionPage } from '@renderer/components/page/sessions/new-session-page'
import { createFileRoute, Outlet, useMatchRoute } from '@tanstack/react-router'

function WorkspaceRoute(): React.JSX.Element {
  const matchRoute = useMatchRoute()

  return (
    <WorkspaceLayout>
      <NewSessionPage visible={matchRoute({ to: '/' }) !== false} />
      <Outlet />
    </WorkspaceLayout>
  )
}

export const Route = createFileRoute('/_workspace')({ component: WorkspaceRoute })
