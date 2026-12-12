import { ChevronDownIcon, ChevronRightIcon, FolderIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Spinner } from '@renderer/components/ui/spinner'
import {
  getAgentStreamSnapshot,
  respondAgentPermission,
  subscribeAgentStream
} from '@renderer/lib/agent-stream'
import type { AgentTurn } from '@renderer/lib/agent-stream'
import { memo, useCallback, useState, useSyncExternalStore } from 'react'
import { useSessionContext } from './session-context'
import { useSessionsWorkspace } from './sessions-workspace'

export interface SessionMessagesProps {
  readonly streamId?: string
  readonly headingLevel?: 'h1' | 'h2'
  readonly headingId?: string
}

const noProject = { value: '', label: 'No project' }

function SessionProject(): React.JSX.Element | null {
  const { sessionId, projectId, envLocked } = useSessionContext()
  const { projectsById, onChangeDraftProject } = useSessionsWorkspace()
  const project = projectId ? projectsById.get(projectId) : undefined
  if (projectId && !project) {
    return null
  }

  const icon = project ? <FolderIcon aria-hidden="true" className="size-3.5 shrink-0" /> : null
  if (envLocked || projectsById.size === 0) {
    return (
      <p className="flex h-7 max-w-full items-center gap-1 text-sm text-muted-foreground">
        {icon}
        <span className="truncate" title={project?.name}>
          {project?.name ?? noProject.label}
        </span>
      </p>
    )
  }

  const items = [
    noProject,
    ...Array.from(projectsById.values(), ({ id, name }) => ({ value: id, label: name }))
  ]
  const selected = projectId ?? noProject.value
  return (
    <Select
      items={items}
      onValueChange={(value) => {
        if (value === null || value === selected) {
          return
        }
        const next = value === noProject.value ? null : projectsById.get(value)
        if (next !== undefined) {
          onChangeDraftProject(sessionId, next)
        }
      }}
      value={selected}
    >
      <SelectTrigger
        aria-label="Project"
        className="w-auto max-w-full min-w-0 gap-1 px-2 focus-visible:bg-accent"
        size="sm"
        title={project?.name}
        variant="ghost"
      >
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectPopup
        align="center"
        alignItemWithTrigger={false}
        className="min-w-44 max-w-[min(20rem,100cqw-2rem)]"
      >
        {items.map(({ value, label }) => (
          <SelectItem className="*:truncate" key={value} label={label} title={label} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}

const TurnView = memo(function TurnView({
  turn,
  streamId
}: {
  readonly turn: AgentTurn
  readonly streamId: string
}): React.JSX.Element {
  const [thoughtOpen, setThoughtOpen] = useState(false)
  const isWaitingText =
    turn.phase === 'streaming' &&
    turn.text.length === 0 &&
    turn.toolCalls.length === 0 &&
    turn.pendingPermission === null

  return (
    <article className="session-turn" data-selectable>
      <div className="session-turn-prompt">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{turn.prompt}</p>
      </div>

      <div className="session-turn-response">
        {turn.thought.length > 0 ? (
          <div className="session-turn-thought">
            <button
              aria-expanded={thoughtOpen}
              className="session-turn-thought-toggle"
              onClick={() => setThoughtOpen((open) => !open)}
              type="button"
            >
              {thoughtOpen ? (
                <ChevronDownIcon className="size-3.5 shrink-0" />
              ) : (
                <ChevronRightIcon className="size-3.5 shrink-0" />
              )}
              <span>Thinking</span>
            </button>
            {thoughtOpen ? (
              <p className="session-turn-thought-body whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                {turn.thought}
              </p>
            ) : null}
          </div>
        ) : null}

        {turn.toolCalls.length > 0 ? (
          <ul className="session-turn-tools" aria-label="Tool calls">
            {turn.toolCalls.map((tool) => (
              <li className="session-turn-tool-item" key={tool.toolCallId}>
                <span className="session-turn-tool-dot" data-status={tool.status} />
                <span className="truncate text-xs text-foreground">{tool.title}</span>
                <span className="session-turn-tool-status">{tool.status}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {turn.pendingPermission ? (
          <div className="session-turn-permission" role="region" aria-label="Permission request">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-xs text-foreground">
                {turn.pendingPermission.title}
              </p>
              <p className="text-xs text-muted-foreground">
                Permission requested ({turn.pendingPermission.kind})
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {turn.pendingPermission.options.map((option) => {
                const isAllow = option.kind === 'allow_once' || option.kind === 'allow_always'
                return (
                  <Button
                    key={option.optionId}
                    onClick={() =>
                      void respondAgentPermission(
                        turn.pendingPermission?.requestId ?? '',
                        option.optionId,
                        streamId
                      )
                    }
                    size="xs"
                    variant={isAllow ? 'default' : 'outline'}
                  >
                    {option.name}
                  </Button>
                )
              })}
              <Button
                onClick={() =>
                  void respondAgentPermission(
                    turn.pendingPermission?.requestId ?? '',
                    null,
                    streamId
                  )
                }
                size="xs"
                variant="ghost"
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {isWaitingText ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner />
            <span>{turn.statusPhase === 'connecting' ? 'Starting ACP session…' : 'Thinking…'}</span>
          </div>
        ) : null}

        {turn.text.length > 0 ? (
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {turn.text}
          </div>
        ) : null}

        {turn.phase === 'error' && turn.errorMessage ? (
          <p className="text-xs text-destructive">{turn.errorMessage}</p>
        ) : null}
      </div>
    </article>
  )
})

export const SessionMessages = memo(function SessionMessages({
  streamId = 'main',
  headingLevel = 'h1',
  headingId
}: SessionMessagesProps): React.JSX.Element {
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getSnapshot = useCallback(() => getAgentStreamSnapshot(streamId), [streamId])
  const stream = useSyncExternalStore(subscribe, getSnapshot)
  const Heading = headingLevel

  if (stream.turns.length === 0) {
    if (stream.phase === 'loading') {
      return <div aria-busy="true" className="session-empty" />
    }
    if (stream.phase === 'error') {
      return (
        <p className="session-body text-sm text-destructive" role="alert">
          {stream.message}
        </p>
      )
    }
    return (
      <div className="session-empty">
        <div className="session-empty-content">
          <Heading id={headingId}>Spark Lance</Heading>
          <SessionProject />
        </div>
      </div>
    )
  }

  return (
    <ScrollArea className="session-scroll" scrollFade>
      <div className="session-thread">
        <Heading className="sr-only" id={headingId}>
          Spark Lance
        </Heading>
        {stream.turns.map((turn) => (
          <TurnView key={turn.id} streamId={streamId} turn={turn} />
        ))}
      </div>
    </ScrollArea>
  )
})
