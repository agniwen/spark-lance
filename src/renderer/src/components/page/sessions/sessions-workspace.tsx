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
import { disposeAgentStream } from '@renderer/lib/agent-stream'
import { client, orpc } from '@renderer/lib/orpc'
import {
  clearSessionUiStateAtom,
  draftSessionAtom,
  terminalPaneStatesAtom
} from '@renderer/state/workspace/session-ui-store'
import type {
  EnvMode,
  GitRepoInfoDto,
  ProjectDto,
  SessionDto,
  WorktreeInspectDto
} from '../../../../../shared/contract'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useNavigate, useParams } from '@tanstack/react-router'
import { useAtom, useSetAtom, useStore } from 'jotai'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { panelStreamId } from './session-grid'
import {
  createDefaultSessionTiling,
  PRIMARY_PANEL_ID,
  serializeSessionLayout
} from './session-layout-codec'
import { SessionsSidebar } from './sessions-sidebar'
import type { SidebarSessionItem } from './sessions-sidebar'

type PendingDialog =
  | {
      readonly kind: 'archive-worktree'
      readonly session: SessionDto
      readonly inspection: WorktreeInspectDto
      readonly repoRoot: string
    }
  | {
      readonly kind: 'remove-project'
      readonly project: ProjectDto
    }

function basenameOf(path: string): string {
  const parts = path.split('/').filter((segment) => segment.length > 0)
  return parts.at(-1) ?? path
}

export function createDraftSession(project: ProjectDto | null): SessionDto {
  const now = Date.now()
  const defaultLayout = createDefaultSessionTiling()
  const primaryCwd = project?.roots[0] ?? null
  return {
    id: crypto.randomUUID(),
    projectId: project?.id ?? null,
    title: 'New session',
    envMode: project && project.roots.length === 1 ? project.defaultEnvMode : 'local',
    envLocked: false,
    cwd: primaryCwd,
    worktreePath: null,
    branch: null,
    layoutJson: serializeSessionLayout(defaultLayout),
    activePanelId: PRIMARY_PANEL_ID,
    createdAtMs: now,
    updatedAtMs: now,
    archivedAtMs: null
  }
}

function deriveTitleFromPrompt(prompt: string): string {
  const firstLine = prompt.split('\n')[0]?.trim() ?? ''
  if (firstLine.length === 0) {
    return 'New session'
  }
  return firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine
}

export interface SessionsWorkspaceContextValue {
  readonly projectsById: ReadonlyMap<string, ProjectDto>
  readonly activePersisted: ReadonlyArray<SessionDto>
  readonly repoInfoByRoot: ReadonlyMap<string, GitRepoInfoDto>
  readonly isSessionsPending: boolean
  readonly draftSession: SessionDto | null
  readonly hotkeysEnabled: boolean
  readonly ensureDraftSession: () => void
  readonly onUpdateLayout: (sessionId: string, layoutJson: string, activePanelId: string) => void
  readonly onChangeDraftEnv: (sessionId: string, envMode: EnvMode, branch: string | null) => void
  readonly onBeforeFirstSend: (sessionId: string, prompt: string) => Promise<boolean>
}

const SessionsWorkspaceContext = createContext<SessionsWorkspaceContextValue | null>(null)

export function useSessionsWorkspace(): SessionsWorkspaceContextValue {
  const value = useContext(SessionsWorkspaceContext)
  if (!value) {
    throw new Error('useSessionsWorkspace must be used within SessionsWorkspaceLayout')
  }
  return value
}

export function useEnsureDraftSession(): SessionDto | null {
  const { draftSession, ensureDraftSession } = useSessionsWorkspace()
  useEffect(() => {
    if (!draftSession) {
      ensureDraftSession()
    }
  }, [draftSession, ensureDraftSession])
  return draftSession
}

export function SessionsWorkspaceLayout(): React.JSX.Element {
  const queryClient = useQueryClient()
  const store = useStore()
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const activeRouteSessionId =
    'sessionId' in params && typeof params.sessionId === 'string' ? params.sessionId : null

  const sidebarRef = useRef<HTMLElement>(null)
  const closeOrigin = useRef<HTMLElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const projectsQuery = useQuery(orpc.project.list.queryOptions())
  const sessionsQuery = useQuery(
    orpc.session.list.queryOptions({ input: { includeArchived: true } })
  )

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const persistedSessions = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data])

  const singleRoots = useMemo(
    () =>
      projects.filter((project) => project.roots.length === 1).map((project) => project.roots[0]),
    [projects]
  )
  const repoInfoQuery = useQuery({
    ...orpc.git.repoInfo.queryOptions({ input: { roots: singleRoots } }),
    enabled: singleRoots.length > 0
  })
  const repoInfoByRoot = useMemo(
    () => new Map((repoInfoQuery.data ?? []).map((info) => [info.rootPath, info])),
    [repoInfoQuery.data]
  )

  const [draftSession, setDraftSession] = useAtom(draftSessionAtom)
  const clearSessionUiState = useSetAtom(clearSessionUiStateAtom)
  const [dialogState, setDialogState] = useState<PendingDialog | null>(null)

  const projectsById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects]
  )

  const activePersisted = useMemo(
    () => persistedSessions.filter((session) => session.archivedAtMs === null),
    [persistedSessions]
  )
  const archivedSessions = useMemo(
    () => persistedSessions.filter((session) => session.archivedAtMs !== null),
    [persistedSessions]
  )

  const activeSessions = useMemo<ReadonlyArray<SidebarSessionItem>>(() => {
    return activePersisted.map((session) => ({
      session,
      isDraft: false,
      attentionStatus: 'idle'
    }))
  }, [activePersisted])

  const invalidateWorkspace = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.project.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.session.list.key() })
    ])
  }, [queryClient])

  const ensureDraftSession = useCallback((): void => {
    setDraftSession((current) => current ?? createDraftSession(null))
  }, [setDraftSession])

  const killSessionTerminals = useCallback(
    (sessionId: string): void => {
      const paneState = store.get(terminalPaneStatesAtom)[sessionId]
      const tabIds = paneState ? paneState.tabs.map((tab) => tab.id) : ['term-1']
      for (const tabId of tabIds) {
        void client.terminal.kill({ id: `${sessionId}:${tabId}` })
      }
    },
    [store]
  )

  const handleCreateDraftSession = useCallback(
    (projectId: string | null): void => {
      const project = projectId ? (projectsById.get(projectId) ?? null) : null
      const draft = createDraftSession(project)
      setDraftSession(draft)
      void navigate({ to: '/' })
    },
    [navigate, projectsById, setDraftSession]
  )

  const handleAddProject = useCallback(async (): Promise<void> => {
    const picked = await orpc.project.pickDirectories.call()
    if (picked.paths.length === 0) {
      return
    }
    const baseName = basenameOf(picked.paths[0])
    const name = picked.paths.length > 1 ? `${baseName} (+${picked.paths.length - 1})` : baseName
    const created = await orpc.project.create.call({
      name,
      roots: picked.paths,
      defaultEnvMode: 'local'
    })
    await invalidateWorkspace()
    const draft = createDraftSession(created)
    setDraftSession(draft)
    void navigate({ to: '/' })
  }, [invalidateWorkspace, navigate, setDraftSession])

  const handleAddProjectRoot = useCallback(
    async (project: ProjectDto): Promise<void> => {
      const picked = await orpc.project.pickDirectories.call()
      if (picked.paths.length === 0) {
        return
      }
      const merged = [...project.roots]
      for (const path of picked.paths) {
        if (!merged.includes(path)) {
          merged.push(path)
        }
      }
      await orpc.project.update.call({ id: project.id, roots: merged })
      await invalidateWorkspace()
    },
    [invalidateWorkspace]
  )

  const handleRenameProject = useCallback(
    async (projectId: string, name: string): Promise<void> => {
      await orpc.project.update.call({ id: projectId, name })
      await invalidateWorkspace()
    },
    [invalidateWorkspace]
  )

  const handleUpdateLayout = useCallback(
    (sessionId: string, layoutJson: string, activePanelId: string): void => {
      if (draftSession?.id === sessionId) {
        const promoted: SessionDto = {
          ...draftSession,
          layoutJson,
          activePanelId,
          updatedAtMs: Date.now()
        }
        setDraftSession(null)
        void orpc.session.save.call(promoted).then(async () => {
          await invalidateWorkspace()
          await navigate({
            to: '/sessions/$sessionId',
            params: { sessionId: promoted.id },
            replace: true
          })
        })
        return
      }
      const existing = activePersisted.find((session) => session.id === sessionId)
      if (!existing) {
        return
      }
      void orpc.session.save
        .call({
          ...existing,
          layoutJson,
          activePanelId
        })
        .then(() => invalidateWorkspace())
    },
    [activePersisted, draftSession, invalidateWorkspace, navigate, setDraftSession]
  )

  const handleChangeDraftEnv = useCallback(
    (sessionId: string, envMode: EnvMode, branch: string | null): void => {
      if (draftSession?.id === sessionId && !draftSession.envLocked) {
        setDraftSession({ ...draftSession, envMode, branch })
        return
      }
      const existing = activePersisted.find((session) => session.id === sessionId)
      if (!existing || existing.envLocked) {
        return
      }
      void orpc.session.save
        .call({ ...existing, envMode, branch })
        .then(() => invalidateWorkspace())
    },
    [activePersisted, draftSession, invalidateWorkspace, setDraftSession]
  )

  const handleBeforeFirstSend = useCallback(
    async (sessionId: string, prompt: string): Promise<boolean> => {
      const target =
        draftSession?.id === sessionId
          ? draftSession
          : activePersisted.find((session) => session.id === sessionId)
      if (!target) {
        return true
      }
      if (target.envLocked) {
        return true
      }

      const project = target.projectId ? (projectsById.get(target.projectId) ?? null) : null
      const singleRepo = project && project.roots.length === 1 ? project.roots[0] : null
      const repoInfo: GitRepoInfoDto | null = singleRepo
        ? (repoInfoByRoot.get(singleRepo) ?? null)
        : null

      let nextCwd = target.cwd
      let nextWorktreePath = target.worktreePath
      let nextBranch = target.branch

      if (target.envMode === 'worktree' && singleRepo && repoInfo?.isGitRepo) {
        const baseBranch = target.branch ?? repoInfo.currentBranch ?? repoInfo.branches[0] ?? 'HEAD'
        const created = await orpc.worktree.create.call({
          sessionId: target.id,
          repoRoot: singleRepo,
          baseBranch,
          slug: prompt
        })
        nextWorktreePath = created.worktreePath
        nextCwd = created.worktreePath
        nextBranch = created.branch
      }

      const nextTitle =
        target.title === 'New session' ? deriveTitleFromPrompt(prompt) : target.title
      const saved = await orpc.session.save.call({
        ...target,
        title: nextTitle,
        envLocked: true,
        cwd: nextCwd,
        worktreePath: nextWorktreePath,
        branch: nextBranch
      })
      if (draftSession?.id === sessionId) {
        setDraftSession(null)
      }
      await invalidateWorkspace()
      await navigate({
        to: '/sessions/$sessionId',
        params: { sessionId: saved.id },
        replace: true
      })
      return true
    },
    [
      activePersisted,
      draftSession,
      invalidateWorkspace,
      navigate,
      projectsById,
      repoInfoByRoot,
      setDraftSession
    ]
  )

  const handleRenameSession = useCallback(
    async (sessionId: string, title: string): Promise<void> => {
      if (draftSession?.id === sessionId) {
        const promoted: SessionDto = { ...draftSession, title }
        setDraftSession(null)
        await orpc.session.save.call(promoted)
        await invalidateWorkspace()
        await navigate({
          to: '/sessions/$sessionId',
          params: { sessionId: promoted.id },
          replace: true
        })
        return
      }
      const existing = activePersisted.find((session) => session.id === sessionId)
      if (!existing) {
        return
      }
      await orpc.session.save.call({ ...existing, title })
      await invalidateWorkspace()
    },
    [activePersisted, draftSession, invalidateWorkspace, navigate, setDraftSession]
  )

  const finalizeArchive = useCallback(
    async (session: SessionDto, removeWorktree: boolean, repoRoot: string | null) => {
      disposeAgentStream(panelStreamId(session.id, PRIMARY_PANEL_ID))
      killSessionTerminals(session.id)
      clearSessionUiState(session.id)
      if (removeWorktree && session.worktreePath && repoRoot) {
        await orpc.worktree.remove.call({
          repoRoot,
          worktreePath: session.worktreePath,
          force: true
        })
      }
      await orpc.session.archive.call({ id: session.id })
      await invalidateWorkspace()
      if (activeRouteSessionId === session.id) {
        const remaining = activePersisted.find((item) => item.id !== session.id)
        if (remaining) {
          await navigate({
            to: '/sessions/$sessionId',
            params: { sessionId: remaining.id },
            replace: true
          })
        } else {
          await navigate({ to: '/', replace: true })
        }
      }
    },
    [
      activePersisted,
      activeRouteSessionId,
      clearSessionUiState,
      invalidateWorkspace,
      killSessionTerminals,
      navigate
    ]
  )

  const handleRequestArchiveSession = useCallback(
    (session: SessionDto, origin: HTMLElement): void => {
      if (draftSession?.id === session.id) {
        setDraftSession(null)
        return
      }
      void (async () => {
        const project = session.projectId ? projectsById.get(session.projectId) : undefined
        const repoRoot = project?.roots[0] ?? null
        if (session.worktreePath && repoRoot) {
          const inspection = await orpc.worktree.inspect.call({
            worktreePath: session.worktreePath
          })
          if (inspection.exists && (inspection.dirty || inspection.unmergedCommits > 0)) {
            closeOrigin.current = origin
            setDialogState({ kind: 'archive-worktree', session, inspection, repoRoot })
            return
          }
          await finalizeArchive(session, inspection.exists, repoRoot)
          return
        }
        await finalizeArchive(session, false, null)
      })()
    },
    [draftSession, finalizeArchive, projectsById, setDraftSession]
  )

  const handleRestoreSession = useCallback(
    async (sessionId: string): Promise<void> => {
      await orpc.session.unarchive.call({ id: sessionId })
      await invalidateWorkspace()
      await navigate({ to: '/sessions/$sessionId', params: { sessionId } })
    },
    [invalidateWorkspace, navigate]
  )

  const handleDeleteSession = useCallback(
    async (session: SessionDto): Promise<void> => {
      disposeAgentStream(panelStreamId(session.id, PRIMARY_PANEL_ID))
      killSessionTerminals(session.id)
      clearSessionUiState(session.id)
      await orpc.session.delete.call({ id: session.id })
      await invalidateWorkspace()
      if (activeRouteSessionId === session.id) {
        await navigate({ to: '/', replace: true })
      }
    },
    [
      activeRouteSessionId,
      clearSessionUiState,
      invalidateWorkspace,
      killSessionTerminals,
      navigate
    ]
  )

  const contextValue = useMemo<SessionsWorkspaceContextValue>(
    () => ({
      projectsById,
      activePersisted,
      repoInfoByRoot,
      isSessionsPending: sessionsQuery.isPending,
      draftSession,
      hotkeysEnabled: dialogState === null,
      ensureDraftSession,
      onUpdateLayout: handleUpdateLayout,
      onChangeDraftEnv: handleChangeDraftEnv,
      onBeforeFirstSend: handleBeforeFirstSend
    }),
    [
      activePersisted,
      dialogState,
      draftSession,
      ensureDraftSession,
      handleBeforeFirstSend,
      handleChangeDraftEnv,
      handleUpdateLayout,
      projectsById,
      repoInfoByRoot,
      sessionsQuery.isPending
    ]
  )

  return (
    <SessionsWorkspaceContext.Provider value={contextValue}>
      <WorkspaceSidebarContent>
        <SessionsSidebar
          activeSessions={activeSessions}
          archivedSessions={archivedSessions}
          onAddProject={() => void handleAddProject()}
          onAddProjectRoot={(project) => void handleAddProjectRoot(project)}
          onCreateDraftSession={handleCreateDraftSession}
          onDeleteSession={(session) => void handleDeleteSession(session)}
          onRenameProject={(id, name) => void handleRenameProject(id, name)}
          onRenameSession={(id, title) => void handleRenameSession(id, title)}
          onRequestArchiveSession={handleRequestArchiveSession}
          onRequestRemoveProject={(project, origin) => {
            closeOrigin.current = origin
            setDialogState({ kind: 'remove-project', project })
          }}
          onRestoreSession={(id) => void handleRestoreSession(id)}
          projects={projects}
          sidebarRef={sidebarRef}
        />
      </WorkspaceSidebarContent>

      <Outlet />

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setDialogState(null)
          }
        }}
        open={dialogState !== null}
      >
        <AlertDialogPopup
          finalFocus={() => (closeOrigin.current?.isConnected ? closeOrigin.current : null)}
          initialFocus={() => cancelRef.current}
        >
          {dialogState?.kind === 'archive-worktree' ? (
            <>
              <AlertDialogHeader className="gap-1.5 px-5 pt-4 pb-3 text-left">
                <AlertDialogTitle className="font-semibold text-base">
                  Archive {dialogState.session.title}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Its worktree has {dialogState.inspection.dirty ? 'uncommitted changes' : ''}
                  {dialogState.inspection.dirty && dialogState.inspection.unmergedCommits > 0
                    ? ' and '
                    : ''}
                  {dialogState.inspection.unmergedCommits > 0
                    ? `${dialogState.inspection.unmergedCommits} unmerged commit(s)`
                    : ''}
                  .
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-row flex-wrap justify-end gap-2 px-5 pb-4">
                <AlertDialogClose ref={cancelRef} render={<Button size="sm" variant="outline" />}>
                  Cancel
                </AlertDialogClose>
                <Button
                  onClick={() => {
                    const current = dialogState
                    setDialogState(null)
                    void finalizeArchive(current.session, false, current.repoRoot)
                  }}
                  size="sm"
                  variant="secondary"
                >
                  Keep Worktree
                </Button>
                <Button
                  onClick={() => {
                    const current = dialogState
                    setDialogState(null)
                    void finalizeArchive(current.session, true, current.repoRoot)
                  }}
                  size="sm"
                  variant="destructive"
                >
                  Force Delete Worktree
                </Button>
              </AlertDialogFooter>
            </>
          ) : dialogState?.kind === 'remove-project' ? (
            <>
              <AlertDialogHeader className="gap-1.5 px-5 pt-4 pb-3 text-left">
                <AlertDialogTitle className="font-semibold text-base">
                  Remove {dialogState.project.name}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Local folders on disk and historical sessions will be preserved.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-row flex-wrap justify-end gap-2 px-5 pb-4">
                <AlertDialogClose ref={cancelRef} render={<Button size="sm" variant="outline" />}>
                  Cancel
                </AlertDialogClose>
                <Button
                  onClick={() => {
                    const targetId = dialogState.project.id
                    setDialogState(null)
                    void orpc.project.delete.call({ id: targetId }).then(invalidateWorkspace)
                  }}
                  size="sm"
                  variant="destructive"
                >
                  Remove Project
                </Button>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogPopup>
      </AlertDialog>
    </SessionsWorkspaceContext.Provider>
  )
}
