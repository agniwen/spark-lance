import { WorkspaceSidebarLink } from '@renderer/components/layout/workspace/workspace-sidebar-link'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { TabsPrimitive } from '@renderer/components/ui/tabs'
import { GearIcon } from '@phosphor-icons/react/dist/csr/Gear'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { SquaresFourIcon } from '@phosphor-icons/react/dist/csr/SquaresFour'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from 'react'

export interface WorkspaceTab {
  readonly id: number
  readonly title: string
}

function TabNameInput({
  title,
  onFinish
}: {
  readonly title: string
  readonly onFinish: (title: string) => void
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)

  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) {
      return
    }
    input.focus()
    input.select()

    const doc = input.ownerDocument
    function handleOutsidePointer(event: PointerEvent): void {
      if (event.target !== input) {
        input?.blur()
      }
    }
    doc.addEventListener('pointerdown', handleOutsidePointer, true)
    return () => doc.removeEventListener('pointerdown', handleOutsidePointer, true)
  }, [])

  return (
    <input
      ref={inputRef}
      aria-label="Tab name"
      className="workspace-tab-name-input"
      defaultValue={title}
      onBlur={(event) => onFinish(cancelled.current ? '' : event.currentTarget.value.trim())}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) {
          return
        }
        event.preventDefault()
        cancelled.current = event.key === 'Escape'
        const input = event.currentTarget
        const tab = input.parentElement?.querySelector<HTMLElement>('[role="tab"]')
        input.blur()
        tab?.focus()
      }}
    />
  )
}

export function SessionsSidebar({
  onAddTab,
  onCloseTab,
  onRenameTab,
  sidebarRef,
  tabs
}: {
  readonly onAddTab: () => void
  readonly onCloseTab: (id: number, origin: HTMLElement) => void
  readonly onRenameTab: (id: number, title: string) => void
  readonly sidebarRef: Ref<HTMLElement>
  readonly tabs: ReadonlyArray<WorkspaceTab>
}): React.JSX.Element {
  const [editingId, setEditingId] = useState<number | null>(null)

  return (
    <nav ref={sidebarRef} className="workspace-navigation" aria-label="Workspace">
      <ScrollArea className="min-h-0 flex-1" scrollFade>
        <div>
          <p className="workspace-navigation-label">Tabs</p>
          <Button
            className="workspace-sidebar-link"
            data-empty-tabs={tabs.length === 0 ? '' : undefined}
            onClick={onAddTab}
            size="sm"
            variant="ghost"
          >
            <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
              <PlusIcon className="size-3.5" size={14} />
            </span>
            <span className="truncate">New Tab</span>
          </Button>
          <TabsPrimitive.List
            activateOnFocus
            aria-label="Tabs"
            className="mt-1 grid gap-1"
            hidden={tabs.length === 0}
          >
            {tabs.map(({ id, title }) => (
              <div className="workspace-tab-row" key={id} role="presentation">
                <TabsPrimitive.Tab
                  aria-label={title}
                  className="workspace-sidebar-link"
                  onDoubleClick={() => setEditingId(id)}
                  onKeyDown={(event) => {
                    if (event.repeat || (event.key !== 'Delete' && event.key !== 'F2')) {
                      return
                    }
                    event.preventDefault()
                    if (event.key === 'Delete') {
                      onCloseTab(id, event.currentTarget)
                    } else {
                      setEditingId(id)
                    }
                  }}
                  render={<Button size="sm" variant="ghost" />}
                  value={id}
                >
                  <span className="workspace-icon" aria-hidden="true" data-icon="inline-start">
                    <SquaresFourIcon className="size-3.5" size={14} />
                  </span>
                  <span className={id === editingId ? 'invisible truncate' : 'truncate'}>
                    {title}
                  </span>
                </TabsPrimitive.Tab>
                {id === editingId ? (
                  <TabNameInput
                    onFinish={(nextTitle) => {
                      setEditingId(null)
                      if (nextTitle && nextTitle !== title) {
                        onRenameTab(id, nextTitle)
                      }
                    }}
                    title={title}
                  />
                ) : null}
                <button
                  aria-label={`Close ${title}`}
                  className="workspace-tab-close"
                  onClick={(event) => onCloseTab(id, event.currentTarget)}
                  tabIndex={-1}
                  type="button"
                >
                  <XIcon aria-hidden="true" size={12} />
                </button>
              </div>
            ))}
          </TabsPrimitive.List>
        </div>
      </ScrollArea>
      <div className="workspace-navigation-footer">
        <WorkspaceSidebarLink to="/settings" icon={GearIcon}>
          Settings
        </WorkspaceSidebarLink>
      </div>
    </nav>
  )
}
