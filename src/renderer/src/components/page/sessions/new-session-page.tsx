import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import { TabsPrimitive } from '@renderer/components/ui/tabs'
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import { Activity, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { panelStreamId, SessionGrid } from './session-grid'
import { SessionsSidebar } from './sessions-sidebar'
import type { WorkspaceTab } from './sessions-sidebar'

export function NewSessionPage({ visible }: { readonly visible: boolean }): React.JSX.Element {
  const nextTabId = useRef(2)
  const sidebarRef = useRef<HTMLElement>(null)
  const emptyTabButtonRef = useRef<HTMLButtonElement>(null)
  const panelIdsByTab = useRef(new Map<number, ReadonlyArray<string>>())
  const focusAfterRemoval = useRef(false)
  const closeOrigin = useRef<HTMLElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [tabs, setTabs] = useState<ReadonlyArray<WorkspaceTab>>([{ id: 1, title: 'Tab 1' }])
  const [activeTabId, setActiveTabId] = useState<number | null>(1)
  const [confirmation, setConfirmation] = useState<
    (WorkspaceTab & { readonly panelCount: number }) | null
  >(null)

  const updatePanels = useCallback((tabId: number, panelIds: ReadonlyArray<string>): void => {
    panelIdsByTab.current.set(tabId, panelIds)
  }, [])

  function getTabFocusTarget(): HTMLElement | null {
    const sidebar = sidebarRef.current
    return sidebar?.getClientRects().length
      ? sidebar.querySelector('[role="tab"][aria-selected="true"], [data-empty-tabs]')
      : emptyTabButtonRef.current
  }

  useLayoutEffect(() => {
    if (focusAfterRemoval.current) {
      focusAfterRemoval.current = false
      getTabFocusTarget()?.focus()
    }
  }, [tabs])

  function addTab(): void {
    const id = nextTabId.current++
    setTabs((current) => [...current, { id, title: `Tab ${id}` }])
    setActiveTabId(id)
  }

  function renameTab(id: number, title: string): void {
    setTabs((current) =>
      current.map((tab) => (tab.id === id && tab.title !== title ? { ...tab, title } : tab))
    )
  }

  const closeTab = useCallback(
    (id: number): void => {
      const index = tabs.findIndex((tab) => tab.id === id)
      if (index === -1) {
        return
      }
      for (const panelId of panelIdsByTab.current.get(id) ?? []) {
        disposeAgentStream(panelStreamId(id, panelId))
      }
      panelIdsByTab.current.delete(id)
      setTabs((current) => current.filter((tab) => tab.id !== id))
      if (activeTabId === id) {
        setActiveTabId(tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? null)
      }
    },
    [activeTabId, tabs]
  )

  const closeSinglePanelTab = useCallback(
    (id: number): void => {
      focusAfterRemoval.current = true
      closeTab(id)
    },
    [closeTab]
  )

  function requestClose(id: number, origin: HTMLElement): void {
    const tab = tabs.find((entry) => entry.id === id)
    if (!tab) {
      return
    }
    const panelCount = panelIdsByTab.current.get(id)?.length ?? 1
    if (panelCount > 1) {
      closeOrigin.current = origin
      setConfirmation({ ...tab, panelCount })
      return
    }
    closeSinglePanelTab(id)
  }

  return (
    <Activity mode={visible ? 'visible' : 'hidden'}>
      <TabsPrimitive.Root
        className="h-full min-h-0 min-w-0"
        onValueChange={setActiveTabId}
        orientation="vertical"
        value={activeTabId}
      >
        {visible ? (
          <WorkspaceSidebarContent>
            <SessionsSidebar
              onAddTab={addTab}
              onCloseTab={requestClose}
              onRenameTab={renameTab}
              sidebarRef={sidebarRef}
              tabs={tabs}
            />
          </WorkspaceSidebarContent>
        ) : null}
        {tabs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p className="text-muted-foreground text-sm">No open tabs</p>
            <Button ref={emptyTabButtonRef} onClick={addTab} size="sm" variant="secondary">
              New Tab
            </Button>
          </div>
        ) : null}
        {tabs.map(({ id }) => (
          <TabsPrimitive.Panel className="h-full min-h-0 min-w-0" keepMounted key={id} value={id}>
            <Activity mode={id === activeTabId ? 'visible' : 'hidden'}>
              <SessionGrid
                hotkeysEnabled={confirmation === null}
                onCloseTab={closeSinglePanelTab}
                onPanelsChange={updatePanels}
                tabId={id}
              />
            </Activity>
          </TabsPrimitive.Panel>
        ))}
      </TabsPrimitive.Root>
      <AlertDialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmation(null)
          }
        }}
      >
        <AlertDialogPopup
          finalFocus={() =>
            (closeOrigin.current?.isConnected ? closeOrigin.current : getTabFocusTarget()) ?? true
          }
          initialFocus={cancelRef}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Close {confirmation?.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              This tab has {confirmation?.panelCount} panels. Closing it will close all of them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose ref={cancelRef} render={<Button variant="outline" />}>
              Cancel
            </AlertDialogClose>
            <Button
              onClick={() => {
                if (confirmation) {
                  closeOrigin.current = null
                  closeTab(confirmation.id)
                  setConfirmation(null)
                }
              }}
              variant="destructive"
            >
              Close Tab
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </Activity>
  )
}
