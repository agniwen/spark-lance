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
import { useDialogState } from '@renderer/hooks/use-dialog-state'
import { getQuestionSessions, subscribeQuestionSessions } from '@renderer/lib/agent-stream'
import { client, orpc } from '@renderer/lib/orpc'
import { toastManager } from '@renderer/components/ui/toast'
import { draftSessionAtom } from '@renderer/state/workspace/session-ui-store'
import type {
  EnvMode,
  GitRepoInfoDto,
  ProjectDto,
  SessionDto,
  WorktreeInspectDto
} from '../../../../../shared/contract'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Outlet, useNavigate, useParams } from '@tanstack/react-router'
import { useAtom } from 'jotai'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore
} from 'react'
import { useUnreadChanges } from './chat-unread'
import { useDisposeSession } from './use-dispose-session'
import {
  createDefaultSessionTiling,
  PRIMARY_PANEL_ID,
  serializeSessionLayout
} from './session-layout-codec'
import type { SessionTilingState } from './session-layout-codec'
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

type DraftEnvironment = Pick<
  SessionDto,
  'projectId' | 'envMode' | 'cwd' | 'worktreePath' | 'branch'
>

function draftProjectDefaults(project: ProjectDto | null): DraftEnvironment {
  return {
    projectId: project?.id ?? null,
    envMode: project?.defaultEnvMode ?? 'local',
    cwd: project?.roots[0] ?? null,
    worktreePath: null,
    branch: null
  }
}

export function createDraftSession(project: ProjectDto | null): SessionDto {
  const now = Date.now()
  const defaultLayout = createDefaultSessionTiling()
  return {
    id: crypto.randomUUID(),
    ...draftProjectDefaults(project),
    title: 'New session',
    envLocked: false,
    layoutJson: serializeSessionLayout(defaultLayout),
    activePanelId: PRIMARY_PANEL_ID,
    createdAtMs: now,
    updatedAtMs: now,
    archivedAtMs: null
  }
}

export interface SessionsWorkspaceContextValue {
  readonly projectsById: ReadonlyMap<string, ProjectDto>
  readonly activePersisted: ReadonlyArray<SessionDto>
  readonly repoInfoByRoot: ReadonlyMap<string, Array<GitRepoInfoDto>>
  readonly isSessionsPending: boolean
  readonly draftSession: SessionDto | null
  readonly hotkeysEnabled: boolean
  readonly ensureDraftSession: () => void
  readonly onRenameSession: (sessionId: string, title: string) => void
  readonly onUpdateLayout: (sessionId: string, layout: SessionTilingState) => void
  readonly onChangeDraftProject: (sessionId: string, project: ProjectDto | null) => void
  readonly onChangeDraftEnv: (sessionId: string, envMode: EnvMode, branch: string | null) => void
  readonly onBeforeFirstSend: (
    sessionId: string,
    prompt: string,
    repositories: Array<GitRepoInfoDto>
  ) => Promise<SessionDto | null>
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

function useSessionTitleChanges() {
  const queryClient = useQueryClient()
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function watchTitles() {
      const changes = await client.session.titleChanges(undefined, { signal })
      for await (const _id of changes) {
        void queryClient.invalidateQueries({ queryKey: orpc.session.list.key() })
      }
    }
    void watchTitles().catch(() => {
      if (!signal.aborted) {
        toastManager.warning('Could not follow session title changes')
      }
    })
    return () => controller.abort()
  }, [queryClient])
}

export function SessionsWorkspaceLayout(): React.JSX.Element {
  const queryClient = useQueryClient()
  const disposeSession = useDisposeSession()
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const activeRouteSessionId =
    'sessionId' in params && typeof params.sessionId === 'string' ? params.sessionId : null

  const sidebarRef = useRef<HTMLElement>(null)
  const closeOrigin = useRef<HTMLElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const projectsQuery = useQuery(orpc.project.list.queryOptions())
  const sessionsQuery = useQuery(
    orpc.session.list.queryOptions({ input: { includeArchived: false } })
  )

  useSessionTitleChanges()
  useUnreadChanges()

  const [draftSession, setDraftSession] = useAtom(draftSessionAtom)
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const activePersisted = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data])

  const visibleSession = activeRouteSessionId
    ? activePersisted.find((item) => item.id === activeRouteSessionId)
    : draftSession
  const projectRoots = useMemo(
    () => projects.find((item) => item.id === visibleSession?.projectId)?.roots ?? [],
    [projects, visibleSession?.projectId]
  )
  const repoInfoQuery = useQuery({
    ...orpc.git.repoInfo.queryOptions({ input: { roots: projectRoots } }),
    enabled: projectRoots.length > 0 && !visibleSession?.worktreePath,
    staleTime: 10_000,
    refetchInterval: visibleSession?.envLocked ? false : 30_000
  })
  const repoInfoByRoot = useMemo(
    () => new Map(projectRoots.map((root, i) => [root, repoInfoQuery.data?.[i] ?? []])),
    [projectRoots, repoInfoQuery.data]
  )

  const {
    open,
    target: dialogState,
    show,
    close,
    onOpenChangeComplete
  } = useDialogState<PendingDialog>()

  const projectsById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects]
  )

  const questionSessions = useSyncExternalStore(subscribeQuestionSessions, getQuestionSessions)
  const activeSessions = useMemo<ReadonlyArray<SidebarSessionItem>>(() => {
    return activePersisted.map((session) => ({
      session,
      isDraft: false,
      attentionStatus: questionSessions.has(session.id) ? 'awaiting_input' : 'idle'
    }))
  }, [activePersisted, questionSessions])

  const invalidateWorkspace = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.project.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.session.list.key() })
    ])
  }, [queryClient])

  const ensureDraftSession = useCallback((): void => {
    setDraftSession((current) => current ?? createDraftSession(null))
  }, [setDraftSession])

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
    (sessionId: string, layout: SessionTilingState): void => {
      const layoutJson = serializeSessionLayout(layout)
      const activePanelId = layout.activeId
      if (draftSession?.id === sessionId) {
        const updatedDraft: SessionDto = {
          ...draftSession,
          layoutJson,
          activePanelId,
          updatedAtMs: Date.now()
        }
        if (
          Array.from(layout.panels.values()).every(
            (panel) => panel.kind === 'primary-chat' || panel.kind === 'new'
          )
        ) {
          setDraftSession(updatedDraft)
          return
        }
        setDraftSession(null)
        void orpc.session.save.call(updatedDraft).then(async () => {
          await invalidateWorkspace()
          await navigate({
            to: '/sessions/$sessionId',
            params: { sessionId: updatedDraft.id },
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

  const updateDraftEnvironment = useCallback(
    (
      sessionId: string,
      changes: DraftEnvironment | Pick<DraftEnvironment, 'envMode' | 'branch'>
    ): void => {
      if (draftSession?.id === sessionId && !draftSession.envLocked) {
        setDraftSession({ ...draftSession, ...changes })
        return
      }
      const existing = activePersisted.find((session) => session.id === sessionId)
      if (!existing || existing.envLocked) {
        return
      }
      void orpc.session.save.call({ ...existing, ...changes }).then(() => invalidateWorkspace())
    },
    [activePersisted, draftSession, invalidateWorkspace, setDraftSession]
  )

  const prepareSession = useCallback(
    async (
      sessionId: string,
      prompt: string,
      repositories: Array<GitRepoInfoDto>
    ): Promise<SessionDto | null> => {
      const target =
        draftSession?.id === sessionId
          ? draftSession
          : activePersisted.find((session) => session.id === sessionId)
      if (!target) {
        return null
      }
      if (target.envLocked) {
        return target
      }

      let nextCwd = target.cwd
      let nextWorktreePath = target.worktreePath
      let nextBranch = target.branch
      let worktrees = target.worktrees
      if (target.envMode === 'worktree') {
        if (!repositories.length) {
          toastManager.error('Select at least one repository with a commit.')
          return null
        }
        const created = await orpc.worktree.create.call({
          sessionId: target.id,
          projectRoot: target.cwd,
          repositories: repositories.map((repo) => ({
            repoRoot: repo.rootPath,
            baseBranch:
              target.branch && repo.branches.includes(target.branch)
                ? target.branch
                : (repo.currentBranch ?? 'HEAD')
          })),
          slug: prompt
        })
        worktrees = created.worktrees
        nextWorktreePath = created.worktreePath
        nextCwd = created.worktreePath
        nextBranch = created.branch
      }

      const saved = await orpc.session.save.call({
        ...target,
        envLocked: true,
        cwd: nextCwd,
        worktreePath: nextWorktreePath,
        worktrees,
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
      return saved
    },
    [activePersisted, draftSession, invalidateWorkspace, navigate, setDraftSession]
  )

  // Chat and Side Chat can submit together. Create and persist one shared
  // workspace even when both race to send the first message.
  const openingSessions = useRef(new Map<string, Promise<SessionDto | null>>())
  const handleBeforeFirstSend = useCallback(
    (sessionId: string, prompt: string, repositories: Array<GitRepoInfoDto>) => {
      const opening = openingSessions.current.get(sessionId)
      if (opening) {
        return opening
      }
      const pending = prepareSession(sessionId, prompt, repositories).finally(() => {
        openingSessions.current.delete(sessionId)
      })
      openingSessions.current.set(sessionId, pending)
      return pending
    },
    [prepareSession]
  )

  const handleRenameSession = useCallback(async (id: string, title: string) => {
    try {
      const status = await orpc.session.rename.call({ id, title })
      if (status === 'unsupported' || status === 'failed') {
        toastManager.info('Session renamed locally', {
          description:
            status === 'unsupported'
              ? 'This agent does not support renaming through ACP.'
              : 'Could not sync the new name with the agent.'
        })
      }
      if (status === 'deferred') {
        toastManager.info('Session renamed locally', {
          description: 'The name will sync when the main chat connects to a compatible agent.'
        })
      }
    } catch {
      toastManager.error('Could not rename session')
    }
  }, [])

  const finalizeArchive = useCallback(
    async (
      session: SessionDto,
      removeWorktree: boolean,
      repoRoot: string | null,
      force = false
    ) => {
      disposeSession(session.id)
      if (removeWorktree && session.worktreePath && repoRoot) {
        for (const entry of session.worktrees ?? [
          { repoRoot, worktreePath: session.worktreePath }
        ]) {
          try {
            await orpc.worktree.remove.call({ ...entry, force })
          } catch {
            toastManager.error('Could not remove worktree', { description: entry.worktreePath })
            return
          }
        }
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
    [activePersisted, activeRouteSessionId, disposeSession, invalidateWorkspace, navigate]
  )

  const handleRequestArchiveSession = useCallback(
    (session: SessionDto, origin: HTMLElement): void => {
      if (draftSession?.id === session.id) {
        setDraftSession(null)
        return
      }
      void (async () => {
        const project = session.projectId ? projectsById.get(session.projectId) : undefined
        const repoRoot = session.worktrees?.[0]?.repoRoot ?? project?.roots[0] ?? null
        if (session.worktreePath && repoRoot) {
          const entries: ReadonlyArray<{ worktreePath: string }> = session.worktrees ?? [
            { worktreePath: session.worktreePath }
          ]
          const checks = await Promise.all(
            entries.map(({ worktreePath }) => orpc.worktree.inspect.call({ worktreePath }))
          )
          const inspection = {
            path: session.worktreePath,
            exists: checks.some((item) => item.exists),
            dirty: checks.some((item) => item.dirty),
            unmergedCommits: checks.reduce((sum, item) => sum + item.unmergedCommits, 0)
          }
          if (inspection.exists && (inspection.dirty || inspection.unmergedCommits > 0)) {
            closeOrigin.current = origin
            show({ kind: 'archive-worktree', session, inspection, repoRoot })
            return
          }
          await finalizeArchive(session, inspection.exists, repoRoot)
          return
        }
        await finalizeArchive(session, false, null)
      })()
    },
    [draftSession, finalizeArchive, projectsById, setDraftSession, show]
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
      onRenameSession: (id, title) => void handleRenameSession(id, title),
      onChangeDraftProject: (id, project) =>
        updateDraftEnvironment(id, draftProjectDefaults(project)),
      onChangeDraftEnv: (id, envMode, branch) => updateDraftEnvironment(id, { envMode, branch }),
      onBeforeFirstSend: handleBeforeFirstSend
    }),
    [
      activePersisted,
      dialogState,
      draftSession,
      ensureDraftSession,
      handleBeforeFirstSend,
      handleRenameSession,
      handleUpdateLayout,
      projectsById,
      repoInfoByRoot,
      sessionsQuery.isPending,
      updateDraftEnvironment
    ]
  )

  return (
    <SessionsWorkspaceContext.Provider value={contextValue}>
      <WorkspaceSidebarContent>
        <SessionsSidebar
          activeSessions={activeSessions}
          onAddProject={() => void handleAddProject()}
          onAddProjectRoot={(project) => void handleAddProjectRoot(project)}
          onCreateDraftSession={handleCreateDraftSession}
          onRenameProject={(id, name) => void handleRenameProject(id, name)}
          onRenameSession={(id, title) => void handleRenameSession(id, title)}
          onRequestArchiveSession={handleRequestArchiveSession}
          onRequestRemoveProject={(project, origin) => {
            closeOrigin.current = origin
            show({ kind: 'remove-project', project })
          }}
          projects={projects}
          sidebarRef={sidebarRef}
        />
      </WorkspaceSidebarContent>

      <Outlet />

      <AlertDialog
        open={open}
        onOpenChangeComplete={onOpenChangeComplete}
        onOpenChange={(nextOpen, { returnValue }) => {
          if (nextOpen) {
            return
          }
          close()
          if (
            dialogState?.kind === 'archive-worktree' &&
            (returnValue === 'keep' || returnValue === 'remove')
          ) {
            void finalizeArchive(
              dialogState.session,
              returnValue === 'remove',
              dialogState.repoRoot,
              returnValue === 'remove'
            )
          } else if (dialogState?.kind === 'remove-project' && returnValue === 'remove-project') {
            const projectId = dialogState.project.id
            void orpc.project.delete.call({ id: projectId }).then(() => {
              setDraftSession((draft) =>
                draft?.projectId === projectId ? { ...draft, ...draftProjectDefaults(null) } : draft
              )
              return invalidateWorkspace()
            })
          }
        }}
      >
        <AlertDialogPopup
          className="h-fit"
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
                  {(dialogState.session.worktrees?.length ?? 0) > 1
                    ? 'These worktrees have '
                    : 'This worktree has '}
                  {dialogState.inspection.dirty ? 'uncommitted changes' : ''}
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
                <AlertDialogClose value="keep" render={<Button size="sm" variant="secondary" />}>
                  {(dialogState.session.worktrees?.length ?? 0) > 1
                    ? 'Keep All Worktrees'
                    : 'Keep Worktree'}
                </AlertDialogClose>
                <AlertDialogClose
                  value="remove"
                  data-agent-confirm="Force deletes the worktree and its local changes."
                  render={<Button size="sm" variant="destructive" />}
                >
                  {(dialogState.session.worktrees?.length ?? 0) > 1
                    ? 'Force Delete All Worktrees'
                    : 'Force Delete Worktree'}
                </AlertDialogClose>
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
                <AlertDialogClose
                  value="remove-project"
                  data-agent-confirm="Removes the project from the workspace."
                  render={<Button size="sm" variant="destructive" />}
                >
                  Remove Project
                </AlertDialogClose>
              </AlertDialogFooter>
            </>
          ) : null}
        </AlertDialogPopup>
      </AlertDialog>
    </SessionsWorkspaceContext.Provider>
  )
}
