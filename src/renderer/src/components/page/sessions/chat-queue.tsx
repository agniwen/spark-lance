import { CheckIcon, CloseIcon, EditIcon, GripIcon, UndoIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { getFollowUpQueue, subscribeAgentStream } from '@renderer/lib/agent-stream'
import { emptyQueue } from '@renderer/lib/follow-up-queue'
import type { FollowUpQueue } from '@renderer/lib/follow-up-queue'
import { restoreComposerDraftAtom } from '@renderer/state/workspace/session-ui-store'
import { useSetAtom } from 'jotai'
import { memo, useCallback, useId, useSyncExternalStore } from 'react'
import type { MouseEvent } from 'react'
import { QueueOrder } from './queue-order'

function QueueEditor({
  queue,
  id,
  position,
  draft
}: {
  queue: FollowUpQueue
  id: string
  position: number
  draft: string
}) {
  const save = () => queue.finishEdit(id, 'save')
  const cancel = () => queue.finishEdit(id, 'cancel')
  return (
    <>
      <Textarea
        unstyled
        autoFocus
        aria-label={'Queued message ' + position}
        className="session-turn-prompt chat-queue-editor"
        rows={2}
        value={draft}
        onValueChange={(value) => queue.edit(id, value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
            return
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            cancel()
          } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
        }}
      />
      <div className="flex items-center gap-1">
        <Button
          className="text-muted-foreground hover:text-foreground"
          size="xs"
          variant="ghost"
          onClick={cancel}
        >
          <CloseIcon aria-hidden="true" />
          Cancel
        </Button>
        <Button size="xs" variant="ghost" disabled={!draft.trim()} onClick={save}>
          <CheckIcon aria-hidden="true" />
          Save
        </Button>
      </div>
    </>
  )
}

export const ChatQueue = memo(function ChatQueue({
  streamId,
  anchor
}: {
  streamId: string
  anchor: () => (() => void) | undefined
}) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeAgentStream(listener, streamId),
    [streamId]
  )
  const getSnapshot = useCallback(
    () => getFollowUpQueue(streamId)?.snapshot ?? emptyQueue,
    [streamId]
  )
  const { items, paused } = useSyncExternalStore(subscribe, getSnapshot)
  const restore = useSetAtom(restoreComposerDraftAtom)
  const helpId = useId()
  const queue = getFollowUpQueue(streamId)
  if (!queue || !items.length) {
    return null
  }
  const byId = new Map(items.map((item) => [item.id, item]))

  function recall(event: MouseEvent<HTMLElement>, id: string) {
    const input = event.currentTarget
      .closest('.session-workspace')
      ?.querySelector<HTMLElement>('.session-composer-default [data-slot="composer-input"]')
    const text = queue?.recall(id)
    if (!text) {
      return
    }
    restore(streamId, text)
    requestAnimationFrame(() => {
      if (!input?.isConnected || !input.getClientRects().length) {
        return
      }
      input.focus({ preventScroll: true })
      input.ownerDocument.getSelection()?.selectAllChildren(input)
      input.ownerDocument.getSelection()?.collapseToEnd()
      input.scrollTop = input.scrollHeight
    })
  }

  return (
    <div className="chat-queue">
      <span className="sr-only" id={helpId}>
        Press Space to pick up, use arrow keys to move, then Space to drop or Escape to cancel.
      </span>
      <QueueOrder.Root
        aria-label="Queued messages"
        value={items.map((item) => item.id)}
        hold={() => {
          const release = queue.hold()
          const unpin = anchor()
          return () => {
            unpin?.()
            release()
          }
        }}
        onValueChange={(order) => queue.reorder(order)}
      >
        {({ order }) =>
          order.map((id, index) => {
            const item = byId.get(id)
            if (!item) {
              return null
            }
            const number = index + 1
            if (item.draft !== undefined) {
              return (
                <QueueOrder.Item
                  key={id}
                  value={id}
                  data-chat-row={id}
                  className="chat-queue-item chat-queue-editing"
                >
                  <QueueEditor queue={queue} id={id} position={number} draft={item.draft} />
                </QueueOrder.Item>
              )
            }
            return (
              <QueueOrder.Item key={id} value={id} data-chat-row={id} className="chat-queue-item">
                <div className="chat-queue-message">
                  {items.length > 1 ? (
                    <QueueOrder.Handle
                      value={id}
                      aria-label={'Reorder queued message ' + number}
                      aria-describedby={helpId}
                      title="Drag to reorder"
                      className="chat-queue-handle"
                    >
                      <GripIcon aria-hidden="true" />
                    </QueueOrder.Handle>
                  ) : null}
                  <div className="session-turn-prompt" data-selectable>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.prompt}</p>
                  </div>
                </div>
                <div className="chat-queue-actions">
                  <span className="me-1 text-xs">Queued</span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    title="Withdraw"
                    aria-label={'Withdraw queued message ' + number}
                    onClick={(event) => recall(event, id)}
                  >
                    <UndoIcon aria-hidden="true" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    title="Edit"
                    aria-label={'Edit queued message ' + number}
                    onClick={() => queue.edit(id, item.prompt)}
                  >
                    <EditIcon aria-hidden="true" />
                  </Button>
                </div>
              </QueueOrder.Item>
            )
          })
        }
      </QueueOrder.Root>
      {paused ? (
        <Button
          size="xs"
          className="mt-2 self-end"
          variant="outline"
          onClick={() => queue.resume()}
        >
          Resume queue
        </Button>
      ) : null}
    </div>
  )
})
