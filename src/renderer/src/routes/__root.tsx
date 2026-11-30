import { WorkspaceLayout } from '@renderer/components/layout/workspace/workspace-layout'
import { createRootRoute } from '@tanstack/react-router'

export const Route = createRootRoute({ component: WorkspaceLayout })
