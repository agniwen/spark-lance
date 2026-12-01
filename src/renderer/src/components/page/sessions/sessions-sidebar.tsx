import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { ChatPlus } from 'reicon-react/icons/ChatPlus'
import { Settings } from 'reicon-react/icons/Settings'

export function SessionsSidebar(): React.JSX.Element {
  return (
    <nav className="workspace-navigation" aria-label="Workspace">
      <div>
        <p className="workspace-navigation-label">Sessions</p>
        <WorkspaceSidebarLink to="/" icon={ChatPlus}>
          New session
        </WorkspaceSidebarLink>
      </div>
      <div className="workspace-navigation-footer">
        <WorkspaceSidebarLink to="/settings" icon={Settings}>
          Settings
        </WorkspaceSidebarLink>
      </div>
    </nav>
  )
}
