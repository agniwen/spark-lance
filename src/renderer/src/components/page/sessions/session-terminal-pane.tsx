import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { TerminalWindowIcon } from '@phosphor-icons/react/dist/csr/TerminalWindow'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { client } from '../../../lib/orpc'
import { useSessionContext } from './session-context'
import { useTerminalTabDrag } from './use-terminal-tab-drag'
import { useWtermTerminal } from './use-wterm-terminal'

interface TerminalTab {
  readonly id: string
  readonly title: string
  readonly cwd: string | null
}

function directoryLabel(cwd: string | null): string {
  if (!cwd) {
    return 'Home'
  }
  const parts = cwd.split('/').filter((segment) => segment.length > 0)
  return parts.at(-1) ?? cwd
}

function swapTerminalTabs(
  tabs: ReadonlyArray<TerminalTab>,
  sourceId: string,
  targetId: string
): ReadonlyArray<TerminalTab> {
  const fromIndex = tabs.findIndex((tab) => tab.id === sourceId)
  const toIndex = tabs.findIndex((tab) => tab.id === targetId)
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return tabs
  }
  const next = [...tabs]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}

function TerminalTabNameInput({
  title,
  onFinish
}: {
  readonly title: string
  readonly onFinish: (nextTitle: string) => void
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
      aria-label="Terminal tab name"
      className="session-terminal-tab-input"
      defaultValue={title}
      onBlur={(event) => onFinish(cancelled.current ? '' : event.currentTarget.value.trim())}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) {
          return
        }
        event.preventDefault()
        cancelled.current = event.key === 'Escape'
        event.currentTarget.blur()
      }}
    />
  )
}

const TerminalTabViewport = memo(function TerminalTabViewport({
  terminalId,
  cwd,
  active
}: {
  readonly terminalId: string
  readonly cwd: string | null
  readonly active: boolean
}): React.JSX.Element {
  const { containerRef, status, exitCode, errorMessage, restart } = useWtermTerminal({
    terminalId,
    cwd,
    active
  })

  return (
    <div className="session-terminal-viewport" data-active={active}>
      <div className="session-terminal-surface" data-selectable ref={containerRef} />
      {status === 'exited' || status === 'error' ? (
        <div className="session-terminal-banner">
          <span className="truncate">
            {status === 'error'
              ? (errorMessage ?? 'Terminal failed to start')
              : `Process exited (${exitCode ?? 0})`}
          </span>
          <Button onClick={restart} size="xs" variant="outline">
            Restart
          </Button>
        </div>
      ) : null}
    </div>
  )
})

export const SessionTerminalPane = memo(function SessionTerminalPane(): React.JSX.Element {
  const { sessionId, cwd, roots, worktreePath, isMultiRoot } = useSessionContext()
  const availableRoots = worktreePath ? [worktreePath] : [...roots]
  const listRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(2)
  const [tabs, setTabs] = useState<ReadonlyArray<TerminalTab>>(() => [
    { id: 'term-1', title: 'Terminal 1', cwd }
  ])
  const [activeId, setActiveId] = useState('term-1')
  const [editingId, setEditingId] = useState<string | null>(null)

  const handleReorder = useCallback((sourceId: string, targetId: string): void => {
    setTabs((current) => swapTerminalTabs(current, sourceId, targetId))
  }, [])

  const { draggingId, startTabDrag } = useTerminalTabDrag({
    listRef,
    tabCount: tabs.length,
    onReorder: handleReorder
  })

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0]

  function addTab(targetCwd: string | null): void {
    const seq = nextId.current++
    const id = `term-${seq}`
    setTabs((current) => [...current, { id, title: `Terminal ${seq}`, cwd: targetCwd }])
    setActiveId(id)
  }

  function renameTab(id: string, title: string): void {
    setTabs((current) =>
      current.map((tab) => (tab.id === id && tab.title !== title ? { ...tab, title } : tab))
    )
  }

  function closeTab(id: string): void {
    setTabs((current) => {
      if (current.length <= 1) {
        return current
      }
      const next = current.filter((tab) => tab.id !== id)
      if (activeId === id) {
        setActiveId(next[0].id)
      }
      return next
    })
    void client.terminal.kill({ id: `${sessionId}:${id}` })
  }

  return (
    <div className="session-terminal-shell">
      <div className="session-tool-toolbar">
        <div
          aria-label="Terminal tabs"
          className="session-terminal-tabs"
          onWheel={(event) => {
            // Translate vertical mouse wheel into horizontal tab scrolling while scrollbar stays hidden.
            // 隐藏滚动条的同时，将纵向滚轮映射为横向滚动，方便多 Tab 浏览。
            if (
              event.deltaY !== 0 &&
              event.currentTarget.scrollWidth > event.currentTarget.clientWidth
            ) {
              event.currentTarget.scrollLeft += event.deltaY
            }
          }}
          ref={listRef}
          role="tablist"
        >
          {tabs.map((tab) => {
            const isEditing = editingId === tab.id

            return (
              <div
                className="session-terminal-tab"
                data-active={tab.id === activeTab?.id}
                data-dragging={draggingId === tab.id}
                data-terminal-tab-id={tab.id}
                key={tab.id}
                onPointerDown={(event) => {
                  if (!isEditing) {
                    startTabDrag(event, tab.id)
                  }
                }}
              >
                {isEditing ? (
                  <TerminalTabNameInput
                    onFinish={(nextTitle) => {
                      setEditingId(null)
                      if (nextTitle) {
                        renameTab(tab.id, nextTitle)
                      }
                    }}
                    title={tab.title}
                  />
                ) : (
                  <button
                    aria-selected={tab.id === activeTab?.id}
                    className="session-terminal-tab-trigger"
                    onClick={() => setActiveId(tab.id)}
                    onDoubleClick={() => setEditingId(tab.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'F2') {
                        event.preventDefault()
                        setEditingId(tab.id)
                      }
                    }}
                    role="tab"
                    type="button"
                  >
                    <span>{tab.title}</span>
                  </button>
                )}
                {tabs.length > 1 ? (
                  <button
                    aria-label={`Close ${tab.title}`}
                    className="session-terminal-tab-close"
                    onClick={() => closeTab(tab.id)}
                    onPointerDown={(event) => event.stopPropagation()}
                    type="button"
                  >
                    <XIcon size={10} />
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isMultiRoot && availableRoots.length > 1 ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button aria-label="New terminal tab" size="icon-xs" variant="ghost">
                    <PlusIcon size={14} />
                  </Button>
                }
              />
              <MenuPopup align="end" side="bottom" sideOffset={4}>
                {availableRoots.map((root) => (
                  <MenuItem key={root} onSelect={() => addTab(root)}>
                    <TerminalWindowIcon size={14} />
                    <span>{directoryLabel(root)}</span>
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : (
            <Button
              aria-label="New terminal tab"
              onClick={() => addTab(cwd)}
              size="icon-xs"
              title="New terminal tab"
              variant="ghost"
            >
              <PlusIcon size={14} />
            </Button>
          )}
        </div>
      </div>

      <div className="session-terminal-body">
        {tabs.map((tab) => (
          <TerminalTabViewport
            active={tab.id === activeTab?.id}
            cwd={tab.cwd}
            key={tab.id}
            terminalId={`${sessionId}:${tab.id}`}
          />
        ))}
      </div>
    </div>
  )
})
