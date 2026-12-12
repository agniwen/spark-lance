import { SessionGrid } from '@renderer/components/page/sessions/session-grid'
import {
  useEnsureDraftSession,
  useSessionsWorkspace
} from '@renderer/components/page/sessions/sessions-workspace'
import { createFileRoute } from '@tanstack/react-router'

function DraftSessionRoute(): React.JSX.Element | null {
  const draftSession = useEnsureDraftSession()
  const {
    projectsById,
    repoInfoByRoot,
    hotkeysEnabled,
    onBeforeFirstSend,
    onChangeDraftEnv,
    onUpdateLayout
  } = useSessionsWorkspace()

  if (!draftSession) {
    return null
  }

  const project = draftSession.projectId ? projectsById.get(draftSession.projectId) : undefined
  const roots = project?.roots ?? []

  return (
    <SessionGrid
      hotkeysEnabled={hotkeysEnabled}
      key={draftSession.id}
      onBeforeFirstSend={onBeforeFirstSend}
      onChangeDraftEnv={onChangeDraftEnv}
      onUpdateLayout={onUpdateLayout}
      repoInfoByRoot={repoInfoByRoot}
      roots={roots}
      session={draftSession}
    />
  )
}

export const Route = createFileRoute('/_workspace/_sessions/')({
  component: DraftSessionRoute
})
