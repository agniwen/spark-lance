import { FolderIcon } from '@renderer/components/icons'
import { ChatDisclosure, ChatThread } from './chat-thread'
import { ChatMarkdown, CopyButton } from './chat-markdown'
import { QuestionResult } from './chat-question'
import { Activity, PermissionRow, ToolRow } from './chat-activity'
import { timeline, summarizeTools } from './chat-timeline'
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue
} from '@renderer/components/ui/select'
import { Spinner } from '@renderer/components/ui/spinner'
import { getAgentStreamSnapshot, subscribeAgentStream } from '@renderer/lib/agent-stream'
import type { AgentTurn } from '@renderer/lib/agent-stream'
import { memo, useCallback, useSyncExternalStore } from 'react'
import { ReadReceipt, useUnreadTurn } from './chat-unread'
import { useSessionContext } from './session-context'
import { useSessionsWorkspace } from './sessions-workspace'

export interface SessionMessagesProps {
  readonly active: boolean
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

const TurnContent = memo(function TurnContent({ turn }: { turn: AgentTurn }) {
  const live = turn.phase === 'streaming'
  const rows = timeline(turn.parts)
  const pending = turn.parts.filter((part) => part.type === 'permission_request')
  const hasText = turn.parts.some((part) => part.type === 'text')
  const interrupted = turn.stopReason === 'interrupted' || turn.stopReason === 'cancelled'
  return (
    <>
      <div className="session-turn-prompt" data-chat-row={turn.id}>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{turn.prompt}</p>
      </div>
      <div className="session-turn-response">
        {live && !rows.length ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            {turn.statusPhase === 'connecting' ? 'Starting ACP session…' : 'Thinking…'}
          </div>
        ) : null}
        {rows.map(({ part, index, group }) => {
          const id = turn.id + ':' + index
          const tail = live && index === turn.parts.length - 1
          if (group) {
            return (
              <div key={id} data-chat-row={id} data-activity>
                <ChatDisclosure id={id + ':group'} label={summarizeTools(group)}>
                  {group.map((tool) => (
                    <ToolRow
                      key={tool.toolCallId}
                      id={turn.id + ':' + tool.toolCallId}
                      tool={tool}
                      live={false}
                    />
                  ))}
                </ChatDisclosure>
              </div>
            )
          }
          if (part.type === 'steer') {
            return (
              <div key={id} className="session-turn-prompt" data-chat-row={id}>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                  {part.text}
                </p>
              </div>
            )
          }
          if (part.type === 'text') {
            return (
              <div key={id} data-chat-row={id}>
                <ChatMarkdown text={part.text} streaming={tail} />
              </div>
            )
          }
          if (
            part.type === 'tool_call' &&
            (part.status === 'pending' || part.status === 'in_progress') &&
            pending.some((request) => request.toolCallId === part.toolCallId) &&
            !part.diffs?.length &&
            !part.output
          ) {
            return null
          }
          if (part.type === 'question_request') {
            return null
          }
          if (part.type === 'question_result') {
            return <QuestionResult key={part.requestId} result={part} />
          }
          if (part.type === 'permission_request') {
            const tool = turn.parts.find(
              (p) => p.type === 'tool_call' && p.toolCallId === part.toolCallId
            )
            return (
              <PermissionRow
                key={part.requestId}
                request={part}
                tool={tool?.type === 'tool_call' ? tool : undefined}
              />
            )
          }
          return (
            <div key={id} data-chat-row={id} data-activity>
              <Activity part={part} id={id} live={part.type === 'thought' ? tail : live} />
            </div>
          )
        })}
        {turn.errorMessage ? (
          <p className="text-xs text-destructive-foreground" role="alert">
            {turn.errorMessage}
          </p>
        ) : null}
        {interrupted ? (
          <p className="text-xs text-muted-foreground">
            {turn.stopReason === 'cancelled' ? 'Cancelled' : 'Interrupted'}
          </p>
        ) : null}
        {!live && hasText ? (
          <div className="chat-reply-controls">
            <CopyButton
              label="Copy response"
              value={turn.parts
                .filter((p) => p.type === 'text')
                .map((p) => p.text)
                .join('\n\n')}
            />
          </div>
        ) : null}
      </div>
    </>
  )
})

const TurnView = memo(function TurnView({
  turn,
  readStream,
  active
}: {
  turn: AgentTurn
  readStream?: string
  active: boolean
}) {
  return (
    <article className="session-turn relative" data-selectable>
      <TurnContent turn={turn} />
      {readStream && turn.phase === 'done' ? (
        <ReadReceipt streamId={readStream} turnId={turn.id} active={active} />
      ) : null}
    </article>
  )
})

export const SessionMessages = memo(function SessionMessages({
  active,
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
  const unreadTurn = useUnreadTurn(streamId)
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

  const pending = stream.turns.at(-1)?.parts.find((part) => part.type === 'permission_request')
  return (
    <ChatThread key={streamId} streamId={streamId} pendingRequest={pending?.requestId}>
      <Heading className="sr-only" id={headingId}>
        Spark Lance
      </Heading>
      {stream.turns.map((turn) => (
        <TurnView
          key={turn.id}
          turn={turn}
          readStream={unreadTurn === turn.id ? streamId : undefined}
          active={active && unreadTurn === turn.id}
        />
      ))}
    </ChatThread>
  )
})
