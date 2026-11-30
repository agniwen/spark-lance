import { Button } from '@renderer/components/ui/button'
import { useSidebarWidth } from '@renderer/lib/use-sidebar-width'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { ChatPlus } from 'reicon-react/icons/ChatPlus'
import { Layout } from 'reicon-react/icons/Layout'

const macWindowControls =
  window.electron?.process.platform === 'darwin' ? navigator.windowControlsOverlay : undefined

function subscribeToMacWindowControls(listener: () => void): () => void {
  macWindowControls?.addEventListener('geometrychange', listener)
  return () => macWindowControls?.removeEventListener('geometrychange', listener)
}

function areMacWindowControlsVisible(): boolean {
  return macWindowControls?.visible ?? false
}

function App(): React.JSX.Element {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const hasMacWindowControls = useSyncExternalStore(
    subscribeToMacWindowControls,
    areMacWindowControlsVisible
  )
  const sidebar = useSidebarWidth()
  const isNewSession = useRouterState({ select: (state) => state.location.pathname === '/' })

  return (
    <div
      className="workspace-shell"
      data-sidebar-open={sidebarOpen}
      data-sidebar-resizing={sidebar.resizing}
      style={{ '--sidebar-width': `${sidebar.width}px` } as CSSProperties}
    >
      <header className="workspace-titlebar" data-mac-window-controls={hasMacWindowControls}>
        <div className="workspace-titlebar-navigation">
          <Button
            aria-controls="workspace-sidebar"
            aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            className="workspace-sidebar-toggle"
            onClick={() => setSidebarOpen((open) => !open)}
            size="icon-sm"
            variant="ghost"
          >
            <span className="workspace-icon" aria-hidden="true">
              <Layout size={16} />
            </span>
          </Button>
        </div>
      </header>

      <aside className="workspace-sidebar" id="workspace-sidebar" hidden={!sidebarOpen}>
        <nav className="workspace-navigation" aria-label="Sessions">
          <p className="workspace-navigation-label">Sessions</p>
          <Button
            className="workspace-session-link"
            render={<Link to="/" activeOptions={{ exact: true }} />}
            size="lg"
            variant={isNewSession ? 'secondary' : 'ghost'}
          >
            <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
              <ChatPlus className="size-4.5" size={18} />
            </span>
            <span className="truncate">New session</span>
          </Button>
        </nav>
      </aside>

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
  )
}

export default App
