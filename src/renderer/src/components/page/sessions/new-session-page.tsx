import { WorkspaceSidebarContent } from '@renderer/components/layout/workspace/workspace-sidebar-portal'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { useQuery } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import {
  getAgentStreamSnapshot,
  startAgentStream,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import { orpc } from '@renderer/lib/orpc'
import { SessionsSidebar } from './sessions-sidebar'

export function NewSessionPage(): React.JSX.Element {
  const [prompt, setPrompt] = useState('')
  const status = useQuery(orpc.session.status.queryOptions())
  const stream = useSyncExternalStore(subscribeAgentStream, getAgentStreamSnapshot)
  const agentConnected = status.data?.agent === 'connected'
  const statusLabel = status.isPending
    ? 'Connecting'
    : status.isError
      ? 'Host unreachable'
      : agentConnected
        ? 'Agent connected'
        : 'No agent connected'

  return (
    <>
      <WorkspaceSidebarContent>
        <SessionsSidebar />
      </WorkspaceSidebarContent>

      <section className="session-workspace" aria-labelledby="session-title">
        <div className="session-body">
          <h1 id="session-title">New session</h1>
          {stream.phase === 'streaming' || stream.phase === 'done' ? <p>{stream.text}</p> : null}
          {stream.phase === 'error' ? <p>{stream.message}</p> : null}
        </div>

        <div className="session-composer">
          <Textarea
            aria-label="Task prompt"
            aria-describedby="agent-status"
            className="min-h-20"
            placeholder="Describe a task…"
            rows={2}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <div className="session-composer-actions">
            <span id="agent-status">{statusLabel}</span>
            <Button
              disabled={
                !agentConnected || prompt.trim().length === 0 || stream.phase === 'streaming'
              }
              onClick={() => {
                void startAgentStream(prompt)
              }}
            >
              Send
            </Button>
          </div>
        </div>
      </section>
    </>
  )
}
