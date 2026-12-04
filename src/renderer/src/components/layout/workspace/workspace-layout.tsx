import { PaneDivider } from '@renderer/components/layout/panes/pane-divider'
import { useWorkspaceHotkey } from '@renderer/hooks/use-workspace-hotkey'
import { shortcuts } from '@renderer/lib/shortcuts'
import { sidebarOpenAtom, toggleSidebarAtom } from '@renderer/state/workspace/sidebar-atoms'
import { Outlet } from '@tanstack/react-router'
import { useAtomValue, useSetAtom } from 'jotai'
import { useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple'
import { useSidebarResize } from './use-sidebar-resize'
import { WorkspaceSidebarProvider, WorkspaceSidebarTarget } from './workspace-sidebar-portal'
import { WorkspaceTitlebarButton } from './workspace-titlebar-button'

const macWindowControls = navigator.userAgent.includes('Macintosh')
  ? navigator.windowControlsOverlay
  : undefined

function subscribeToMacWindowControls(listener: () => void): () => void {
  macWindowControls?.addEventListener('geometrychange', listener)
  return () => macWindowControls?.removeEventListener('geometrychange', listener)
}

function areMacWindowControlsVisible(): boolean {
  return macWindowControls?.visible ?? false
}

function WorkspaceShell({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const shellRef = useRef<HTMLDivElement>(null)
  const sidebarOpen = useAtomValue(sidebarOpenAtom)
  const toggleSidebar = useSetAtom(toggleSidebarAtom)
  const sidebar = useSidebarResize(shellRef, sidebarOpen)
  const hasMacWindowControls = useSyncExternalStore(
    subscribeToMacWindowControls,
    areMacWindowControlsVisible
  )

  useWorkspaceHotkey(shortcuts.toggleSidebar.hotkey, toggleSidebar)

  return (
    <div
      ref={shellRef}
      className="workspace-shell"
      data-mac-window-controls={hasMacWindowControls}
      data-pane-resizing="false"
      data-sidebar-open={sidebarOpen}
      style={{ '--sidebar-width': `${sidebar.width}px` }}
    >
      <aside className="workspace-sidebar" id="workspace-sidebar" hidden={!sidebarOpen}>
        <div className="workspace-sidebar-header">
          <WorkspaceTitlebarButton
            controls="workspace-sidebar"
            expanded={sidebarOpen}
            hotkey={shortcuts.toggleSidebar.hotkey}
            icon={<SidebarSimpleIcon size={16} />}
            label="Hide sidebar"
            onClick={toggleSidebar}
          />
          <div className="workspace-sidebar-header-drag" aria-hidden="true" />
        </div>

        <WorkspaceSidebarTarget as="div" className="workspace-sidebar-content" />
      </aside>

      {children}

      {!sidebarOpen ? (
        <div className="workspace-collapsed-controls">
          <WorkspaceTitlebarButton
            controls="workspace-sidebar"
            expanded={sidebarOpen}
            hotkey={shortcuts.toggleSidebar.hotkey}
            icon={<SidebarSimpleIcon size={16} />}
            label="Show sidebar"
            onClick={toggleSidebar}
          />
        </div>
      ) : null}

      <PaneDivider
        className="workspace-sidebar-resize"
        controls="workspace-sidebar"
        hidden={!sidebarOpen || sidebar.minWidth === sidebar.maxWidth}
        label="Resize sidebar"
        maxSize={sidebar.maxWidth}
        minSize={sidebar.minWidth}
        orientation="vertical"
        resizeHandle={sidebar.resizeHandle}
        size={sidebar.width}
        variant="overlay"
      />
    </div>
  )
}

export function WorkspaceLayout(): React.JSX.Element {
  return (
    <WorkspaceSidebarProvider>
      <WorkspaceShell>
        <main className="workspace-main">
          <Outlet />
        </main>
      </WorkspaceShell>
    </WorkspaceSidebarProvider>
  )
}
