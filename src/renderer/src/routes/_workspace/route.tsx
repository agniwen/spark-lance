import { WorkspaceLayout } from '@renderer/components/layout/workspace/workspace-layout'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_workspace')({ component: WorkspaceLayout })
