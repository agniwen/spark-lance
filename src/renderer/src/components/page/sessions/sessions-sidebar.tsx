import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { memo } from 'react'
import { ChatCircleIcon } from '@phosphor-icons/react/dist/csr/ChatCircle'
import { GearIcon } from '@phosphor-icons/react/dist/csr/Gear'

export const SessionsSidebar = memo(function SessionsSidebar(): React.JSX.Element {
  return (
    <nav className="workspace-navigation" aria-label="Workspace">
      <ScrollArea className="min-h-0 flex-1" scrollFade>
        <div>
          <p className="workspace-navigation-label">Sessions</p>
          <WorkspaceSidebarLink to="/" icon={ChatCircleIcon}>
            New session
          </WorkspaceSidebarLink>
        </div>
      </ScrollArea>
      <div className="workspace-navigation-footer">
        <WorkspaceSidebarLink to="/settings" icon={GearIcon}>
          Settings
        </WorkspaceSidebarLink>
      </div>
    </nav>
  )
})
