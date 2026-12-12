import {
  GitBranchIcon,
  ListIcon,
  ListTreeIcon,
  MentionIcon,
  RefreshIcon
} from '@renderer/components/icons'
import { resolveTheme } from '@pierre/diffs'
import { PatchDiff, WorkerPoolContext } from '@pierre/diffs/react'
import { themeToTreeStyles } from '@pierre/trees'
import type { GitStatusEntry, TreeThemeStyles } from '@pierre/trees'
import { FileTree, useFileTree } from '@pierre/trees/react'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { DIFF_HIGHLIGHT_OPTIONS } from '@renderer/lib/highlight-options'
import { getDiffWorkerPool } from '@renderer/lib/diff-worker-pool'
import { orpc } from '@renderer/lib/orpc'
import {
  defaultDiffPaneState,
  diffPaneStatesAtom
} from '@renderer/state/workspace/session-ui-store'
import type { DiffPaneState } from '@renderer/state/workspace/session-ui-store'
import { useResolvedThemeType } from '@renderer/hooks/use-theme-sync'
import { useQuery } from '@tanstack/react-query'
import { useAtom } from 'jotai'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GitDiffFileDto, GitDiffStatus, GitRepoDiffDto } from '../../../../../shared/contract'
import { useSessionContext } from './session-context'

interface FlattenedDiffEntry {
  readonly treePath: string
  readonly repoName: string
  readonly file: GitDiffFileDto
}

const SHADOW_SCROLLBAR_CSS = `
  ::-webkit-scrollbar { width: 10px; height: 10px; background: transparent; }
  ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-thumb {
    min-width: 24px;
    min-height: 24px;
    border: 2px solid transparent;
    border-radius: 9999px;
    background-color: transparent;
    background-clip: content-box;
  }
  :hover::-webkit-scrollbar-thumb {
    background-color: color-mix(in srgb, currentColor 20%, transparent);
  }
  ::-webkit-scrollbar-thumb:hover {
    background-color: color-mix(in srgb, currentColor 34%, transparent);
  }
  ::-webkit-scrollbar-thumb:active {
    background-color: color-mix(in srgb, currentColor 46%, transparent);
  }
`

const PIERRE_TREE_UNSAFE_CSS = `
  ${SHADOW_SCROLLBAR_CSS}
  :host {
    --trees-bg-override: transparent;
    --trees-selected-focused-border-color-override: transparent;
    --trees-focus-ring-color-override: color-mix(in srgb, var(--foreground) 16%, transparent);
    --trees-font-family-override: var(--font-sans);
    --trees-font-size-override: 0.75rem;
  }
  [data-truncate-content='visible'] { overflow: hidden; text-overflow: ellipsis; }
  [data-truncate-marker] { display: none; }
  button[data-type='item'] { cursor: default; }
  button[data-type='item'], button[data-type='item']::before { border-radius: 6px; }
`

const PIERRE_DIFF_UNSAFE_CSS = `
  ${SHADOW_SCROLLBAR_CSS}
  [data-line] {
    cursor: text;
    user-select: text;
  }
`

const statusBadges: Record<GitDiffStatus, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U'
}

interface SplitFilePathResult {
  readonly name: string
  readonly dir: string
}

function splitFilePath(path: string): SplitFilePathResult {
  const slashIndex = path.lastIndexOf('/')
  if (slashIndex === -1) {
    return { name: path, dir: '' }
  }
  return {
    name: path.slice(slashIndex + 1),
    dir: path.slice(0, slashIndex)
  }
}

// Resolve Vitesse Light/Dark Shiki theme and map it onto --trees-theme-* CSS variables.
// 解析 Vitesse Light/Dark Shiki 主题并映射到 @pierre/trees 的 --trees-theme-* 变量。
function useVitesseTreeStyles(themeType: 'light' | 'dark'): TreeThemeStyles | undefined {
  const themeName = themeType === 'dark' ? 'vitesse-dark' : 'vitesse-light'
  const query = useQuery({
    queryKey: ['pierre-tree-theme', themeName],
    queryFn: async () => themeToTreeStyles(await resolveTheme(themeName)),
    staleTime: Infinity
  })
  return query.data
}

function useLatestCallback<Args extends ReadonlyArray<unknown>>(
  fn: (...args: Args) => void
): (...args: Args) => void {
  const ref = useRef(fn)
  useEffect(() => {
    ref.current = fn
  }, [fn])
  return useCallback((...args: Args) => ref.current(...args), [])
}

// Keep @pierre/trees model synchronized when polled git diffs or active selection change.
// 当轮询的 Git Diff 或当前选中文件发生变化时，同步更新 @pierre/trees 树模型。
function useSyncDiffFileTree(
  model: ReturnType<typeof useFileTree>['model'],
  paths: ReadonlyArray<string>,
  gitStatus: ReadonlyArray<GitStatusEntry>,
  selectedPath: string | null,
  syncingSelectionRef: React.RefObject<boolean>
): void {
  useEffect(() => {
    model.resetPaths(paths)
    model.setGitStatus(gitStatus)
  }, [gitStatus, model, paths])

  useEffect(() => {
    if (!selectedPath) {
      return
    }
    const item = model.getItem(selectedPath)
    if (!item || item.isDirectory()) {
      return
    }
    syncingSelectionRef.current = true
    for (const current of model.getSelectedPaths()) {
      if (current !== selectedPath) {
        model.getItem(current)?.deselect()
      }
    }
    let ancestor = ''
    for (const segment of selectedPath.split('/').slice(0, -1)) {
      ancestor += `${segment}/`
      const dir = model.getItem(ancestor)
      if (dir && 'expand' in dir) {
        dir.expand()
      }
    }
    item.select()
    model.scrollToPath(selectedPath, { offset: 'nearest' })
    queueMicrotask(() => {
      syncingSelectionRef.current = false
    })
  }, [model, paths, selectedPath, syncingSelectionRef])
}

export const SessionDiffPane = memo(function SessionDiffPane(): React.JSX.Element {
  const { sessionId, isScratch, isMultiRoot, roots, citeReference } = useSessionContext()
  const [filter, setFilter] = useState('')
  const selectedRoot = roots.includes(filter) ? filter : ''
  const activeRoots = useMemo(
    () => (selectedRoot ? [selectedRoot] : [...roots]),
    [roots, selectedRoot]
  )
  const labels = useMemo(() => {
    const taken = new Set<string>()
    return new Map(
      roots.map((root) => {
        const name = root.split(/[\\/]/).at(-1) || root
        let label = name
        for (let suffix = 2; taken.has(label); suffix++) {
          label = name + '-' + suffix
        }
        taken.add(label)
        return [root, label]
      })
    )
  }, [roots])
  const themeType = useResolvedThemeType()
  const treeThemeStyles = useVitesseTreeStyles(themeType)
  const [diffStates, setDiffStates] = useAtom(diffPaneStatesAtom)
  const { diffStyle, sidebarMode, selectedPath } = diffStates[sessionId] ?? defaultDiffPaneState
  const syncingSelectionRef = useRef(false)

  const updateDiffState = useCallback(
    (updater: (current: DiffPaneState) => DiffPaneState): void => {
      setDiffStates((all) => {
        const current = all[sessionId] ?? defaultDiffPaneState
        const next = updater(current)
        if (next === current) {
          return all
        }
        return { ...all, [sessionId]: next }
      })
    },
    [sessionId, setDiffStates]
  )

  const diffQuery = useQuery({
    ...orpc.git.diff.queryOptions({ input: { roots: activeRoots } }),
    enabled: !isScratch && activeRoots.length > 0,
    refetchInterval: 5000
  })

  const repos: ReadonlyArray<GitRepoDiffDto> = useMemo(
    () =>
      (diffQuery.data ?? []).map((repo) => ({
        ...repo,
        repoName: labels.get(repo.rootPath) ?? repo.repoName
      })),
    [diffQuery.data, labels]
  )
  const entries = useMemo<ReadonlyArray<FlattenedDiffEntry>>(() => {
    return repos.flatMap((repo) =>
      repo.files.map((file) => ({
        // Prefix multi-root entries with repoName so paths never collide across repositories.
        // 多仓库 Project 下为树路径加上仓库名前缀，避免不同仓库出现同名路径冲突。
        treePath: isMultiRoot ? `${repo.repoName}/${file.path}` : file.path,
        repoName: repo.repoName,
        file
      }))
    )
  }, [isMultiRoot, repos])

  const { totalAdditions, totalDeletions } = useMemo(() => {
    let additions = 0
    let deletions = 0
    for (const entry of entries) {
      additions += entry.file.additions
      deletions += entry.file.deletions
    }
    return { totalAdditions: additions, totalDeletions: deletions }
  }, [entries])

  const entryByTreePath = useMemo(
    () => new Map(entries.map((entry) => [entry.treePath, entry])),
    [entries]
  )
  const treePaths = useMemo(() => entries.map((entry) => entry.treePath), [entries])
  const gitStatus = useMemo<ReadonlyArray<GitStatusEntry>>(
    () =>
      entries.map((entry) => ({
        path: entry.treePath,
        status: entry.file.status
      })),
    [entries]
  )

  const activeEntry = useMemo(() => {
    if (selectedPath) {
      const matched = entryByTreePath.get(selectedPath)
      if (matched) {
        return matched
      }
    }
    return entries[0] ?? null
  }, [entries, entryByTreePath, selectedPath])

  const handleSelectionChange = useLatestCallback((selected: ReadonlyArray<string>): void => {
    if (syncingSelectionRef.current) {
      return
    }
    const next = selected.at(-1)
    if (next && entryByTreePath.has(next)) {
      updateDiffState((current) =>
        current.selectedPath === next ? current : { ...current, selectedPath: next }
      )
    }
  })

  const hasDiffEntries = entries.length > 0
  const workerPool = useMemo(
    () => (hasDiffEntries ? getDiffWorkerPool() : undefined),
    [hasDiffEntries]
  )

  const { model } = useFileTree({
    density: 'compact',
    flattenEmptyDirectories: true,
    initialExpansion: 'open',
    paths: [],
    search: false,
    unsafeCSS: PIERRE_TREE_UNSAFE_CSS,
    onSelectionChange: handleSelectionChange
  })

  useSyncDiffFileTree(
    model,
    treePaths,
    gitStatus,
    activeEntry?.treePath ?? null,
    syncingSelectionRef
  )

  if (isScratch || activeRoots.length === 0) {
    return (
      <div className="session-tool-empty">
        <p className="text-muted-foreground text-sm">
          Scratch sessions are not linked to a local directory.
        </p>
      </div>
    )
  }

  const anyGitRepo = repos.some((repo) => repo.isGitRepo)
  if (!isMultiRoot && !diffQuery.isPending && repos.length > 0 && !anyGitRepo) {
    return (
      <div className="session-tool-empty">
        <p className="text-muted-foreground text-sm">This directory is not a Git repository.</p>
      </div>
    )
  }

  return (
    <div className="session-diff-shell">
      <div className="session-tool-toolbar">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {isMultiRoot ? (
            <Select
              value={selectedRoot}
              items={[
                { value: '', label: 'All repos' },
                ...Array.from(labels, ([value, label]) => ({ value, label }))
              ]}
              onValueChange={(value) => setFilter(value ?? '')}
            >
              <SelectTrigger
                variant="ghost"
                size="sm"
                aria-label="Diff repository"
                className="h-6 min-h-6 w-auto max-w-40 min-w-0 px-1.5 text-xs"
              >
                <GitBranchIcon className="size-3.5 shrink-0" />
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="">All repos</SelectItem>
                {Array.from(labels, ([root, name]) => (
                  <SelectItem key={root} value={root} title={root}>
                    {name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {repos.length === 1 && repos[0].branch ? (
            <span className="session-branch-pill">
              {!isMultiRoot ? <GitBranchIcon className="size-3.5 shrink-0" /> : null}
              <span className="truncate">{repos[0].branch}</span>
            </span>
          ) : null}
          <span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums">
            {entries.length === 0
              ? 'Clean working tree'
              : entries.length === 1
                ? '1 file'
                : `${entries.length} files`}
          </span>
          {entries.length > 0 ? (
            <span className="session-diff-stats">
              {totalAdditions > 0 ? (
                <span className="session-diff-stat-add">+{totalAdditions}</span>
              ) : null}
              {totalDeletions > 0 ? (
                <span className="session-diff-stat-del">-{totalDeletions}</span>
              ) : null}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 [&>button]:text-muted-foreground [&>button:focus-visible]:text-foreground [&>button:hover]:text-foreground [&>button>svg]:mx-0">
          {activeEntry ? (
            <Button
              aria-label="Cite file in chat"
              onClick={() => citeReference(`@${activeEntry.file.path}`)}
              size="xs"
              title="Cite file in chat"
              variant="ghost"
            >
              <MentionIcon />
              <span className="session-diff-cite-label">Cite</span>
            </Button>
          ) : null}
          <Button
            aria-label={diffStyle === 'unified' ? 'Switch to split diff' : 'Switch to unified diff'}
            onClick={() =>
              updateDiffState((current) => ({
                ...current,
                diffStyle: current.diffStyle === 'unified' ? 'split' : 'unified'
              }))
            }
            size="icon-xs"
            title={diffStyle === 'unified' ? 'Split view' : 'Unified view'}
            variant="ghost"
          >
            <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center">
              <span className="flex h-3 w-3.5 flex-col items-center justify-center gap-0.5 rounded-[2px] border border-current">
                {diffStyle === 'unified' ? (
                  <span className="h-full w-px bg-current" />
                ) : (
                  <>
                    <span className="h-px w-2 bg-current" />
                    <span className="h-px w-2 bg-current" />
                  </>
                )}
              </span>
            </span>
          </Button>
          <Button
            aria-label="Refresh diff"
            onClick={() => void diffQuery.refetch()}
            size="icon-xs"
            title="Refresh diff"
            variant="ghost"
          >
            <RefreshIcon />
          </Button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="session-tool-empty">
          <p className="text-muted-foreground text-sm">
            {diffQuery.isPending ? 'Loading diff…' : 'No local changes.'}
          </p>
        </div>
      ) : (
        <div className="session-diff-body">
          <div className="session-diff-sidebar">
            <div className="session-diff-sidebar-header">
              <span className="font-medium text-foreground text-xs">Files</span>
              <div className="flex items-center gap-1">
                <span className="text-muted-foreground text-xs tabular-nums">{entries.length}</span>
                <Button
                  aria-label={
                    sidebarMode === 'tree' ? 'Switch to flat file list' : 'Switch to file tree'
                  }
                  onClick={() =>
                    updateDiffState((current) => ({
                      ...current,
                      sidebarMode: current.sidebarMode === 'tree' ? 'list' : 'tree'
                    }))
                  }
                  size="icon-xs"
                  title={sidebarMode === 'tree' ? 'Flat list' : 'Tree view'}
                  variant="ghost"
                >
                  {sidebarMode === 'tree' ? <ListIcon /> : <ListTreeIcon />}
                </Button>
              </div>
            </div>

            {sidebarMode === 'tree' ? (
              // Render FileTree directly in a flex column so the Web Component keeps a non-zero viewport height.
              // 将 FileTree 直接放在 flex 列容器中，避免被 ScrollArea 包裹导致自定义元素高度塌陷为 0。
              <FileTree
                aria-label="Changed files"
                className="min-h-0 flex-1 overflow-hidden px-1.5 py-1"
                model={model}
                style={{ ...treeThemeStyles, colorScheme: themeType }}
              />
            ) : (
              <ScrollArea className="min-h-0 flex-1" scrollFade>
                <div className="grid gap-0.5 p-1.5" role="list">
                  {entries.map((entry) => {
                    const { name, dir } = splitFilePath(entry.treePath)
                    const isSelected = activeEntry?.treePath === entry.treePath
                    return (
                      <button
                        className="session-diff-list-row"
                        data-selected={isSelected}
                        key={entry.treePath}
                        onClick={() =>
                          updateDiffState((current) => ({
                            ...current,
                            selectedPath: entry.treePath
                          }))
                        }
                        title={entry.treePath}
                        type="button"
                      >
                        <span className="session-diff-status-badge" data-status={entry.file.status}>
                          {statusBadges[entry.file.status]}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-left">
                          <span className="text-foreground">{name}</span>
                          {dir ? <span className="ms-1.5 text-muted-foreground">{dir}</span> : null}
                        </span>
                        <span className="session-diff-row-counts">
                          {entry.file.additions > 0 ? (
                            <span className="session-diff-stat-add">+{entry.file.additions}</span>
                          ) : null}
                          {entry.file.deletions > 0 ? (
                            <span className="session-diff-stat-del">-{entry.file.deletions}</span>
                          ) : null}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </ScrollArea>
            )}
          </div>

          <ScrollArea className="session-diff-patch" scrollFade>
            {activeEntry ? (
              activeEntry.file.patch ? (
                <WorkerPoolContext.Provider value={workerPool}>
                  <PatchDiff
                    options={{
                      ...DIFF_HIGHLIGHT_OPTIONS,
                      diffStyle,
                      themeType,
                      unsafeCSS: PIERRE_DIFF_UNSAFE_CSS
                    }}
                    patch={activeEntry.file.patch}
                  />
                </WorkerPoolContext.Provider>
              ) : (
                <div className="session-tool-empty">
                  <p className="text-muted-foreground text-sm">No textual patch for this file.</p>
                </div>
              )
            ) : null}
          </ScrollArea>
        </div>
      )}
    </div>
  )
})
