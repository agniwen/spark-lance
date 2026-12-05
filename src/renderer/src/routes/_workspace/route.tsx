import { WorkspaceLayout } from '@renderer/components/layout/workspace/workspace-layout'
import { createFileRoute, Outlet } from '@tanstack/react-router'

function WorkspaceRoute(): React.JSX.Element {
  return (
    <WorkspaceLayout>
      <Outlet />
    </WorkspaceLayout>
  )
}

export const Route = createFileRoute('/_workspace')({ component: WorkspaceRoute })
