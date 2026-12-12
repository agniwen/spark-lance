import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
  PlusIcon,
  TerminalSquareIcon
} from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@renderer/components/ui/menu'
import {
  createDefaultTerminalPaneState,
  terminalPaneStatesAtom
} from '@renderer/state/workspace/session-ui-store'
import type { TerminalPaneState, TerminalTab } from '@renderer/state/workspace/session-ui-store'
import { matchesShortcut } from '@renderer/lib/shortcuts'
import { shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { useAtom, useAtomValue } from 'jotai'
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { client } from '../../../lib/orpc'
import { useSessionContext } from './session-context'
import { useTerminalTabDrag } from './use-terminal-tab-drag'
import { useWtermTerminal } from './use-wterm-terminal'
import type { TerminalSearchState } from './use-wterm-terminal'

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

function TerminalSearchBar({
  query,
  caseSensitive,
  searchState,
  focusNonce,
  onQueryChange,
  onToggleCaseSensitive,
  onFindNext,
  onFindPrevious,
  onClose
}: {
  readonly query: string
  readonly caseSensitive: boolean
  readonly searchState: TerminalSearchState
  readonly focusNonce: number
  readonly onQueryChange: (value: string) => void
  readonly onToggleCaseSensitive: () => void
  readonly onFindNext: () => void
  readonly onFindPrevious: () => void
  readonly onClose: () => void
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) {
      return
    }
    input.focus()
    input.select()
  }, [focusNonce])

  const keys = useAtomValue(shortcutsAtom)
  const format = useFormatForDisplay()
  const titleFor = (label: string, hotkeys: typeof keys.nextMatch) =>
    hotkeys.length ? label + ' (' + hotkeys.map((key) => format(key)).join(', ') + ')' : label
  const matchLabel =
    query.length === 0
      ? null
      : searchState.count === 0
        ? '0/0'
        : `${searchState.activeIndex + 1}/${searchState.limited ? '10000+' : searchState.count}`

  return (
    <div
      aria-label="Search terminal"
      className="session-terminal-search"
      onKeyDown={(event) => {
        if (matchesShortcut(event.nativeEvent, keys.closeSearch)) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
      role="search"
    >
      <input
        ref={inputRef}
        aria-label="Search terminal"
        className="session-terminal-search-input"
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (matchesShortcut(event.nativeEvent, keys.previousMatch)) {
            event.preventDefault()
            onFindPrevious()
          } else if (matchesShortcut(event.nativeEvent, keys.nextMatch)) {
            event.preventDefault()
            onFindNext()
          }
        }}
        placeholder="Find…"
        type="text"
        value={query}
      />
      {matchLabel ? <span className="session-terminal-search-count">{matchLabel}</span> : null}
      <button
        aria-label="Match case"
        aria-pressed={caseSensitive}
        className="session-terminal-search-toggle"
        data-active={caseSensitive}
        onClick={onToggleCaseSensitive}
        title="Match case"
        type="button"
      >
        Aa
      </button>
      <Button
        aria-label="Previous match"
        disabled={searchState.count === 0}
        onClick={onFindPrevious}
        size="icon-xs"
        title={titleFor('Previous match', keys.previousMatch)}
        variant="ghost"
      >
        <ArrowUpIcon />
      </Button>
      <Button
        aria-label="Next match"
        disabled={searchState.count === 0}
        onClick={onFindNext}
        size="icon-xs"
        title={titleFor('Next match', keys.nextMatch)}
        variant="ghost"
      >
        <ArrowDownIcon />
      </Button>
      <Button
        aria-label="Close search"
        onClick={onClose}
        size="icon-xs"
        title={titleFor('Close search', keys.closeSearch)}
        variant="ghost"
      >
        <CloseIcon />
      </Button>
    </div>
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
  const {
    containerRef,
    status,
    exitCode,
    errorMessage,
    searchState,
    search,
    findNext,
    findPrevious,
    clearSearch,
    focus,
    restart
  } = useWtermTerminal({
    terminalId,
    cwd,
    active
  })
  const keys = useAtomValue(shortcutsAtom)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [focusNonce, setFocusNonce] = useState(0)

  const closeSearch = useCallback((): void => {
    setSearchOpen(false)
    clearSearch()
    focus()
  }, [clearSearch, focus])

  return (
    <div
      className="session-terminal-viewport"
      data-active={active}
      onKeyDownCapture={(event) => {
        if (matchesShortcut(event.nativeEvent, keys.findTerminal)) {
          event.preventDefault()
          event.stopPropagation()
          setSearchOpen(true)
          setFocusNonce((current) => current + 1)
          if (searchQuery.length > 0) {
            search(searchQuery, { caseSensitive })
          }
        }
      }}
    >
      <div className="session-terminal-surface" data-selectable ref={containerRef} />
      {searchOpen ? (
        <TerminalSearchBar
          caseSensitive={caseSensitive}
          focusNonce={focusNonce}
          onClose={closeSearch}
          onFindNext={findNext}
          onFindPrevious={findPrevious}
          onQueryChange={(nextQuery) => {
            setSearchQuery(nextQuery)
            search(nextQuery, { caseSensitive })
          }}
          onToggleCaseSensitive={() => {
            const nextCaseSensitive = !caseSensitive
            setCaseSensitive(nextCaseSensitive)
            if (searchQuery.length > 0) {
              search(searchQuery, { caseSensitive: nextCaseSensitive })
            }
          }}
          query={searchQuery}
          searchState={searchState}
        />
      ) : null}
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
  const keys = useAtomValue(shortcutsAtom)
  const [paneStates, setPaneStates] = useAtom(terminalPaneStatesAtom)
  const paneState = paneStates[sessionId] ?? createDefaultTerminalPaneState(cwd)
  const { tabs, activeId } = paneState
  const [editingId, setEditingId] = useState<string | null>(null)

  const updatePaneState = useCallback(
    (updater: (current: TerminalPaneState) => TerminalPaneState): void => {
      setPaneStates((all) => {
        const current = all[sessionId] ?? createDefaultTerminalPaneState(cwd)
        const next = updater(current)
        if (next === current) {
          return all
        }
        return { ...all, [sessionId]: next }
      })
    },
    [cwd, sessionId, setPaneStates]
  )

  const handleReorder = useCallback(
    (sourceId: string, targetId: string): void => {
      updatePaneState((current) => ({
        ...current,
        tabs: swapTerminalTabs(current.tabs, sourceId, targetId)
      }))
    },
    [updatePaneState]
  )

  const { draggingId, startTabDrag } = useTerminalTabDrag({
    listRef,
    tabCount: tabs.length,
    onReorder: handleReorder
  })

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0]

  function addTab(targetCwd: string | null): void {
    updatePaneState((current) => {
      const seq = current.nextSeq
      const id = `term-${seq}`
      return {
        tabs: [...current.tabs, { id, title: `Terminal ${seq}`, cwd: targetCwd }],
        activeId: id,
        nextSeq: seq + 1
      }
    })
  }

  function renameTab(id: string, title: string): void {
    updatePaneState((current) => ({
      ...current,
      tabs: current.tabs.map((tab) =>
        tab.id === id && tab.title !== title ? { ...tab, title } : tab
      )
    }))
  }

  function closeTab(id: string): void {
    updatePaneState((current) => {
      const nextTabs = current.tabs.filter((tab) => tab.id !== id)
      return {
        ...current,
        tabs: nextTabs,
        activeId: current.activeId === id ? (nextTabs[0]?.id ?? '') : current.activeId
      }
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
                    onClick={() => updatePaneState((current) => ({ ...current, activeId: tab.id }))}
                    onDoubleClick={() => setEditingId(tab.id)}
                    onKeyDown={(event) => {
                      if (matchesShortcut(event.nativeEvent, keys.renameTerminal)) {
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
                <button
                  aria-label={`Close ${tab.title}`}
                  className="session-terminal-tab-close"
                  onClick={() => closeTab(tab.id)}
                  onPointerDown={(event) => event.stopPropagation()}
                  type="button"
                >
                  <CloseIcon className="size-3.5" />
                </button>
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
                    <PlusIcon />
                  </Button>
                }
              />
              <MenuPopup align="end" side="bottom" sideOffset={4}>
                {availableRoots.map((root) => (
                  <MenuItem key={root} onSelect={() => addTab(root)}>
                    <TerminalSquareIcon />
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
              <PlusIcon />
            </Button>
          )}
        </div>
      </div>

      <div className="session-terminal-body">
        {tabs.length === 0 ? (
          <div className="session-tool-empty">
            <div className="flex flex-col items-center gap-2">
              <p className="text-muted-foreground text-sm">No open terminals</p>
              <Button onClick={() => addTab(cwd)} size="xs" variant="outline">
                New terminal
              </Button>
            </div>
          </div>
        ) : (
          tabs.map((tab) => (
            <TerminalTabViewport
              active={tab.id === activeTab?.id}
              cwd={tab.cwd}
              key={tab.id}
              terminalId={`${sessionId}:${tab.id}`}
            />
          ))
        )}
      </div>
    </div>
  )
})
