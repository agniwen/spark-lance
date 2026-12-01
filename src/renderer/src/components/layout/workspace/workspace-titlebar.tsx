import { Button } from '@renderer/components/ui/button'
import { sidebarOpenAtom } from '@renderer/state/workspace/sidebar-atoms'
import { useAtom } from 'jotai'
import { useSyncExternalStore } from 'react'
import { SidebarSimpleIcon } from '@phosphor-icons/react/dist/csr/SidebarSimple'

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

export function WorkspaceTitlebar(): React.JSX.Element {
  const [sidebarOpen, setSidebarOpen] = useAtom(sidebarOpenAtom)
  const hasMacWindowControls = useSyncExternalStore(
    subscribeToMacWindowControls,
    areMacWindowControlsVisible
  )

  return (
    <header className="workspace-titlebar" data-mac-window-controls={hasMacWindowControls}>
      <div className="workspace-titlebar-navigation">
        <Button
          aria-controls="workspace-sidebar"
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          className="workspace-sidebar-toggle"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          size="icon-sm"
          variant="ghost"
        >
          <span className="workspace-icon" aria-hidden="true">
            <SidebarSimpleIcon size={16} />
          </span>
        </Button>
      </div>
    </header>
  )
}
