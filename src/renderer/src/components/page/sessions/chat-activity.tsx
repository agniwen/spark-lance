import { parseDiffFromFile } from '@pierre/diffs'
import { FileDiff, WorkerPoolContext } from '@pierre/diffs/react'
import { CheckIcon, WarningIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { respondAgentPermission } from '@renderer/lib/agent-stream'
import { DIFF_HIGHLIGHT_OPTIONS } from '@renderer/lib/highlight-options'
import { getDiffWorkerPool } from '@renderer/lib/diff-worker-pool'
import { memo, useMemo, useState } from 'react'
import type { AgentPartDto } from '../../../../../shared/contract'
import { ChatMarkdown, CopyButton } from './chat-markdown'
import { ChatDisclosure } from './chat-thread'
import { useSessionContext } from './session-context'
import { useResolvedThemeType } from '@renderer/hooks/use-theme-sync'

type Tool = Extract<AgentPartDto, { type: 'tool_call' }>
type Request = Extract<AgentPartDto, { type: 'permission_request' }>
type Diff = NonNullable<Tool['diffs']>[number]

function parseChange(diff: Diff) {
  const name = diff.path
  try {
    return parseDiffFromFile(diff.oldText === null ? null : { name, contents: diff.oldText }, {
      name,
      contents: diff.newText
    })
  } catch {
    return null
  }
}

function Changes({ changes }: { changes: Array<ReturnType<typeof parseChange>> }) {
  const themeType = useResolvedThemeType()
  const { isScratch, openWorkspaceDiff } = useSessionContext()
  return (
    <div className="chat-changes">
      <WorkerPoolContext.Provider value={getDiffWorkerPool()}>
        {changes.map((fileDiff, i) =>
          fileDiff ? (
            <FileDiff
              key={i}
              fileDiff={fileDiff}
              options={{
                ...DIFF_HIGHLIGHT_OPTIONS,
                themeType,
                diffStyle: 'unified',
                disableLineNumbers: true
              }}
            />
          ) : (
            <span key={i}>Diff unavailable</span>
          )
        )}
      </WorkerPoolContext.Provider>
      {!isScratch ? (
        <Button size="xs" variant="outline" onClick={openWorkspaceDiff}>
          View workspace diff
        </Button>
      ) : null}
    </div>
  )
}

export function PermissionRow({ request, tool }: { request: Request; tool?: Tool }) {
  const [state, setState] = useState<'ready' | 'sending' | 'failed' | 'expired'>('ready')
  const busy = state === 'sending'
  const { cwd } = useSessionContext()
  const directory = request.cwd ?? cwd
  const diffs = request.diffs ?? tool?.diffs
  const [preview, setPreview] = useState(false)
  const changes = useMemo(() => (preview ? (diffs?.map(parseChange) ?? []) : []), [preview, diffs])
  const command = request.command ?? tool?.command
  const locations = request.locations ?? tool?.locations
  const decide = async (id: string | null) => {
    setState('sending')
    try {
      const resolved = await respondAgentPermission(request.requestId, id)
      if (!resolved) {
        setState('expired')
      }
    } catch {
      setState('failed')
    }
  }
  if (state === 'expired') {
    return <div className="chat-activity-label">Permission request expired</div>
  }
  return (
    <div
      className="session-turn-permission"
      role="region"
      aria-label="Permission request"
      data-chat-request
    >
      <div className="flex min-w-0 gap-1 text-xs text-muted-foreground">
        {request.source ? <span className="shrink-0">{request.source} ·</span> : null}
        <span className="truncate" title={directory ?? undefined}>
          {directory}
        </span>
      </div>
      <p className="font-medium">{request.title}</p>
      {request.reason && request.reason !== request.title && request.reason !== command ? (
        <p className="max-h-32 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">
          {request.reason}
        </p>
      ) : null}
      {command && command !== request.title ? <pre>{command}</pre> : null}
      {locations?.length ? <pre>{locations.join('\n')}</pre> : null}
      {diffs?.length ? (
        <div className="grid min-w-0 gap-1">
          <Button
            className="justify-self-start"
            variant="ghost"
            size="xs"
            aria-expanded={preview}
            onClick={() => setPreview(!preview)}
          >
            {preview ? 'Hide changes' : 'Preview changes'} · {diffs.length}
          </Button>
          {preview ? (
            <div className="max-h-64 overflow-auto">
              <Changes changes={changes} />
            </div>
          ) : null}
        </div>
      ) : request.kind === 'edit' || tool?.kind === 'edit' ? (
        <span className="text-xs text-muted-foreground">No change preview provided</span>
      ) : null}
      {request.omitted ? (
        <span className="text-xs text-muted-foreground">Some details omitted</span>
      ) : null}
      <div className="flex flex-wrap gap-1.5" data-request-actions>
        {request.options.map((option) => (
          <Button
            size="xs"
            className="h-auto min-h-6 max-w-full whitespace-normal"
            variant={option.kind === 'allow_once' ? 'default' : 'outline'}
            key={option.optionId}
            disabled={busy}
            onClick={() => void decide(option.optionId)}
          >
            {option.name}
          </Button>
        ))}
        <Button variant="ghost" size="xs" disabled={busy} onClick={() => void decide(null)}>
          Cancel
        </Button>
      </div>
      {state === 'failed' ? <p role="alert">Could not send the decision. Try again.</p> : null}
    </div>
  )
}

export const ToolRow = memo(function ToolRow({
  id,
  tool,
  live
}: {
  id: string
  tool: Tool
  live: boolean
}) {
  const { title, output, locations, command, status, exitCode, omitted, diffs } = tool
  const changes = useMemo(() => diffs?.map(parseChange) ?? [], [diffs])
  const hunks = changes.flatMap((file) => file?.hunks ?? [])
  const added = hunks.reduce((n, h) => n + h.additionLines, 0)
  const deleted = hunks.reduce((n, h) => n + h.deletionLines, 0)
  const failed = status === 'failed' || (exitCode !== undefined && exitCode !== 0)
  const active = status === 'pending' || status === 'in_progress'
  const paths = [...new Set(diffs?.map((diff) => diff.path))]
  const label =
    paths.length === 1
      ? paths[0].split('/').at(-1)
      : paths.length > 1
        ? `${paths.length} files`
        : command || title
  const heading = (
    <>
      {active && live ? (
        <Spinner className="size-3.5" />
      ) : failed ? (
        <WarningIcon className="size-3.5 text-destructive-foreground" aria-hidden="true" />
      ) : null}
      <span className="truncate" title={command || title}>
        {paths.length ? (status === 'completed' ? 'Edited ' : 'Edit ') : null}
        {label}
      </span>
      {added > 0 ? <span className="chat-added">+{added}</span> : null}
      {deleted > 0 ? <span className="chat-deleted">−{deleted}</span> : null}
      {failed ? (
        <span className="chat-deleted">Failed</span>
      ) : active && !live ? (
        <span>Stopped</span>
      ) : null}
    </>
  )
  const error = failed ? output?.trim().split('\n').find(Boolean) : null
  const details =
    command ||
    output ||
    locations?.length ||
    changes.length ||
    omitted ||
    exitCode !== undefined ||
    title.length > 36
  return (
    <div className="chat-tool">
      {details ? (
        <ChatDisclosure id={id} label={heading}>
          {command || !paths.length ? <pre>{command || title}</pre> : null}
          {locations?.length ? <pre>{locations.join('\n')}</pre> : null}
          {changes.length ? <Changes changes={changes} /> : null}
          {output ? (
            <div className="chat-output">
              <CopyButton label="Copy output" value={output} />
              <pre>{output}</pre>
            </div>
          ) : null}
          {exitCode !== undefined ? <div>Exit code {exitCode}</div> : null}
          {omitted ? <div>Some output omitted</div> : null}
        </ChatDisclosure>
      ) : (
        <div className="chat-activity-label">{heading}</div>
      )}
      {error ? <div className="chat-tool-error">{error}</div> : null}
    </div>
  )
})

export const Activity = memo(function Activity({
  part,
  id,
  live
}: {
  part: AgentPartDto
  id: string
  live: boolean
}) {
  if (part.type === 'tool_call') {
    return <ToolRow tool={part} id={id} live={live} />
  }
  if (part.type === 'thought') {
    return (
      <div className="text-muted-foreground text-xs leading-5">
        <ChatDisclosure id={id} label={<span>{live ? 'Thinking…' : 'Thought'}</span>}>
          <ChatMarkdown text={part.text} streaming={live} />
        </ChatDisclosure>
        {live ? <div className="chat-preview">{part.text.slice(-360)}</div> : null}
      </div>
    )
  }
  if (part.type === 'plan' && part.entries.length) {
    const complete = part.entries.filter((entry) => entry.status === 'completed').length
    const current = part.entries.find((entry) => entry.status === 'in_progress')
    return (
      <ChatDisclosure
        id={id}
        label={
          <>
            <span>
              Plan {complete}/{part.entries.length}
            </span>
            <span className="truncate">{current?.content}</span>
          </>
        }
      >
        <ol>
          {part.entries.map((entry, i) => (
            <li key={i} className="flex items-start gap-2 py-0.5">
              {entry.status === 'completed' ? (
                <CheckIcon aria-label="Completed" className="mt-0.5 size-3.5 shrink-0" />
              ) : (
                <span>{i + 1}.</span>
              )}
              <span className={entry.status === 'in_progress' ? 'text-foreground' : ''}>
                {entry.content}
              </span>
            </li>
          ))}
        </ol>
      </ChatDisclosure>
    )
  }
  if (part.type === 'resource') {
    return <div className="chat-activity-label">{part.label} · Preview unavailable</div>
  }
  if (part.type === 'permission_result') {
    return <div className="chat-activity-label">Permission · {part.outcome}</div>
  }
  return null
})
