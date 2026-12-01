import { Button } from '@renderer/components/ui/button'
import { Kbd, KbdGroup } from '@renderer/components/ui/kbd'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { shortcuts } from '@renderer/lib/shortcuts'
import { sidebarOpenAtom, toggleSidebarAtom } from '@renderer/state/workspace/sidebar-atoms'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { useAtomValue, useSetAtom } from 'jotai'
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
  const sidebarOpen = useAtomValue(sidebarOpenAtom)
  const toggleSidebar = useSetAtom(toggleSidebarAtom)
  const formatForDisplay = useFormatForDisplay()
  const hasMacWindowControls = useSyncExternalStore(
    subscribeToMacWindowControls,
    areMacWindowControlsVisible
  )
  const label = sidebarOpen ? 'Hide sidebar' : 'Show sidebar'

  return (
    <header className="workspace-titlebar" data-mac-window-controls={hasMacWindowControls}>
      <div className="workspace-titlebar-navigation">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-controls="workspace-sidebar"
                aria-expanded={sidebarOpen}
                aria-label={label}
                className="workspace-sidebar-toggle"
                onClick={toggleSidebar}
                size="icon-sm"
                variant="ghost"
              >
                <span className="workspace-icon" aria-hidden="true">
                  <SidebarSimpleIcon size={16} />
                </span>
              </Button>
            }
          />
          <TooltipPopup side="bottom" sideOffset={6}>
            <span className="inline-flex items-center gap-1.5">
              <span>{label}</span>
              <KbdGroup>
                {formatForDisplay(shortcuts.toggleSidebar.hotkey, { parts: true }).map((part) => (
                  <Kbd key={part}>{part}</Kbd>
                ))}
              </KbdGroup>
            </span>
          </TooltipPopup>
        </Tooltip>
      </div>
    </header>
  )
}
