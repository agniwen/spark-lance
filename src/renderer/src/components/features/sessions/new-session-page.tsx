import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { SessionsSidebar } from './sessions-sidebar'

export function NewSessionPage(): React.JSX.Element {
  return (
    <>
      <WorkspaceSidebarContent>
        <SessionsSidebar />
      </WorkspaceSidebarContent>

      <section className="session-workspace" aria-labelledby="session-title">
        <div className="session-body">
          <h1 id="session-title">New session</h1>
        </div>

        <div className="session-composer">
          <Textarea
            aria-label="Task prompt"
            aria-describedby="agent-status"
            className="min-h-20"
            placeholder="Describe a task…"
            rows={2}
          />
          <div className="session-composer-actions">
            <span id="agent-status">No agent connected</span>
            <Button disabled>Send</Button>
          </div>
        </div>
      </section>
    </>
  )
}
