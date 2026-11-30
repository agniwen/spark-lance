import { sidebarOpenAtom } from '@renderer/state/workspace/sidebar-atoms'
import { Outlet } from '@tanstack/react-router'
import { useAtomValue } from 'jotai'
import { useRef } from 'react'
import type { CSSProperties } from 'react'
import { useSidebarResize } from './use-sidebar-resize'
import { WorkspaceSidebarProvider, WorkspaceSidebarTarget } from './workspace-sidebar-portal'
import { WorkspaceTitlebar } from './workspace-titlebar'

export function WorkspaceLayout(): React.JSX.Element {
  const shellRef = useRef<HTMLDivElement>(null)
  const sidebarOpen = useAtomValue(sidebarOpenAtom)
  const sidebar = useSidebarResize(shellRef, sidebarOpen)

  return (
    <WorkspaceSidebarProvider>
      <div
        ref={shellRef}
        className="workspace-shell"
        data-sidebar-open={sidebarOpen}
        data-sidebar-resizing="false"
        style={{ '--sidebar-width': `${sidebar.width}px` } as CSSProperties}
      >
        <WorkspaceTitlebar />

        <WorkspaceSidebarTarget
          as="aside"
          className="workspace-sidebar"
          id="workspace-sidebar"
          hidden={!sidebarOpen}
        />

        <main className="workspace-main">
          <Outlet />
        </main>

        <div
          className="workspace-sidebar-resize"
          role="separator"
          aria-label="Resize sidebar"
          aria-controls="workspace-sidebar"
          aria-orientation="vertical"
          aria-valuemin={sidebar.minWidth}
          aria-valuemax={sidebar.maxWidth}
          aria-valuenow={sidebar.width}
          hidden={!sidebarOpen || sidebar.minWidth === sidebar.maxWidth}
          tabIndex={0}
          {...sidebar.resizeHandle}
        />
      </div>
    </WorkspaceSidebarProvider>
  )
}
