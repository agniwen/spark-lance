import { SessionGrid } from '@renderer/components/page/sessions/session-grid'
import { useSessionsWorkspace } from '@renderer/components/page/sessions/sessions-workspace'
import { lastSessionIdAtom } from '@renderer/state/workspace/session-ui-store'
import { createFileRoute, Navigate } from '@tanstack/react-router'
import { useSetAtom } from 'jotai'
import { useEffect } from 'react'

function useRecordLastSessionId(sessionId: string): void {
  const setLastSessionId = useSetAtom(lastSessionIdAtom)
  useEffect(() => {
    setLastSessionId(sessionId)
  }, [sessionId, setLastSessionId])
}

function SessionDetailRoute(): React.JSX.Element | null {
  const { sessionId } = Route.useParams()
  const {
    activePersisted,
    draftSession,
    isSessionsPending,
    projectsById,
    repoInfoByRoot,
    hotkeysEnabled,
    onBeforeFirstSend,
    onRenameSession,
    onChangeDraftEnv,
    onUpdateLayout
  } = useSessionsWorkspace()

  useRecordLastSessionId(sessionId)

  const session =
    activePersisted.find((item) => item.id === sessionId) ??
    (draftSession?.id === sessionId ? draftSession : undefined)

  if (!session) {
    return isSessionsPending ? null : <Navigate replace to="/" />
  }

  const project = session.projectId ? projectsById.get(session.projectId) : undefined
  const roots = project?.roots ?? []
  const repoInfo = roots.length === 1 ? (repoInfoByRoot.get(roots[0]) ?? null) : null

  return (
    <SessionGrid
      hotkeysEnabled={hotkeysEnabled}
      key={session.id}
      onBeforeFirstSend={onBeforeFirstSend}
      onRenameSession={onRenameSession}
      onChangeDraftEnv={onChangeDraftEnv}
      onUpdateLayout={onUpdateLayout}
      repoInfo={repoInfo}
      roots={roots}
      session={session}
    />
  )
}

export const Route = createFileRoute('/_workspace/_sessions/sessions/$sessionId')({
  component: SessionDetailRoute
})
