import { shortcuts } from '@renderer/lib/shortcuts'
import { sidebarOpenAtom, toggleSidebarAtom } from '@renderer/state/workspace/sidebar-atoms'
import { useHotkey } from '@tanstack/react-hotkeys'
import { Outlet } from '@tanstack/react-router'
import { useAtomValue, useSetAtom } from 'jotai'
import { useRef } from 'react'
import { useSidebarResize } from './use-sidebar-resize'
import { WorkspaceSidebarProvider, WorkspaceSidebarTarget } from './workspace-sidebar-portal'
import { WorkspaceTitlebar } from './workspace-titlebar'

export function WorkspaceLayout(): React.JSX.Element {
  const shellRef = useRef<HTMLDivElement>(null)
  const sidebarOpen = useAtomValue(sidebarOpenAtom)
  const toggleSidebar = useSetAtom(toggleSidebarAtom)
  const sidebar = useSidebarResize(shellRef, sidebarOpen)

  useHotkey(
    shortcuts.toggleSidebar.hotkey,
    (event) => {
      if (event.repeat || event.isComposing) {
        return
      }
      toggleSidebar()
    },
    {
      ignoreInputs: false,
      preventDefault: true,
      requireReset: true
    }
  )

  return (
    <WorkspaceSidebarProvider>
      <div
        ref={shellRef}
        className="workspace-shell"
        data-sidebar-open={sidebarOpen}
        data-sidebar-resizing="false"
        style={{ '--sidebar-width': `${sidebar.width}px` }}
      >
        <WorkspaceTitlebar />

        <WorkspaceSidebarTarget
          as="aside"
          className="workspace-sidebar"
          id="workspace-sidebar"
          hidden={!sidebarOpen}
        />

        <main className="workspace-main w-full max-w-4xl justify-self-center">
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
