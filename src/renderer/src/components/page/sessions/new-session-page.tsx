import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { SessionGrid } from './session-grid'
import { SessionsSidebar } from './sessions-sidebar'

export function NewSessionPage(): React.JSX.Element {
  return (
    <>
      <WorkspaceSidebarContent>
        <SessionsSidebar />
      </WorkspaceSidebarContent>

      <SessionGrid />
    </>
  )
}
