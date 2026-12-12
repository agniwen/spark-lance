import { CloseIcon, PlusIcon, ResetIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Kbd } from '@renderer/components/ui/kbd'
import {
  allowedShortcut,
  recordedShortcut,
  sameKeys,
  shortcutConflict,
  shortcutGroups,
  shortcutIds,
  shortcuts
} from '@renderer/lib/shortcuts'
import type { Bindings, ShortcutId } from '@renderer/lib/shortcuts'
import { followUpBehaviorAtom } from '@renderer/state/workspace/settings-atoms'
import { shortcutsAtom, shortcutDefaultsAtom } from '@renderer/state/workspace/shortcut-atoms'
import { useFormatForDisplay } from '@tanstack/react-hotkeys'
import { useAtom, useAtomValue } from 'jotai'
import { useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { SettingsGroup } from './settings-card'

function ShortcutRow({ id }: { id: ShortcutId }) {
  const [bindings, setBindings] = useAtom(shortcutsAtom)
  const defaults = useAtomValue(shortcutDefaultsAtom)
  const format = useFormatForDisplay()
  const [index, setIndex] = useState<number | null>(null)
  const [failure, setFailure] = useState<{ bindings: Bindings; message: string } | null>(null)
  const error = failure?.bindings === bindings ? failure.message : ''
  const addButton = useRef<HTMLButtonElement>(null)
  const errorId = useId()
  const keys = bindings[id]
  const behavior = useAtomValue(followUpBehaviorAtom)
  const label =
    id === 'submitMessage'
      ? 'Send message · ' + (behavior === 'queue' ? 'Queue' : 'Steer') + ' while replying'
      : id === 'submitAlternate'
        ? (behavior === 'queue' ? 'Steer' : 'Queue') + ' while replying'
        : shortcuts[id].label
  const modified = !sameKeys(keys, defaults[id])

  function edit(target: number | null) {
    setFailure(null)
    setIndex(target)
  }

  function save(next: Bindings[ShortcutId]) {
    const conflict = shortcutConflict(bindings, id, next)
    if (conflict) {
      setFailure({
        bindings,
        message:
          format(conflict.key) + ' is already assigned to ' + shortcuts[conflict.owner].label + '.'
      })
      return
    }
    void setBindings({ ...bindings, [id]: next })
    edit(null)
    if (index !== null) {
      addButton.current?.focus()
    }
  }

  function record(event: KeyboardEvent<HTMLInputElement>) {
    if (index === null) {
      return
    }
    event.stopPropagation()
    if (event.key === 'Tab') {
      return
    }
    event.preventDefault()
    if (
      event.key === 'Escape' &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      edit(null)
      addButton.current?.focus()
      return
    }
    const key = recordedShortcut(event.nativeEvent)
    if (!key) {
      return
    }
    if (!allowedShortcut(id, key)) {
      setFailure({ bindings, message: 'Use a modifier with a key, or press a function key.' })
      return
    }
    save(index === keys.length ? [...keys, key] : keys.with(index, key))
  }

  const recorder = (
    <Input
      aria-label={'Record shortcut for ' + label}
      aria-invalid={Boolean(error)}
      aria-describedby={error ? errorId : undefined}
      autoFocus
      className="w-44 border-ring text-center text-xs"
      onBlur={() => edit(null)}
      onKeyDown={record}
      placeholder="Press keys… Esc to cancel"
      readOnly
      size="sm"
      title="Press a shortcut or Esc to cancel"
    />
  )
  return (
    <div className="grid min-w-0 grid-cols-[minmax(8rem,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 @max-sm:grid-cols-1">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 @max-sm:justify-start">
        {keys.length === 0 && index === null ? (
          <span className="text-xs text-muted-foreground">Unassigned</span>
        ) : null}
        {keys.map((key, i) => (
          <div key={key} className="inline-flex items-center rounded-lg bg-muted">
            {index === i ? (
              recorder
            ) : (
              <>
                <Button
                  aria-label={'Change ' + format(key) + ' for ' + label}
                  className="px-2 text-xs font-normal"
                  title="Change shortcut"
                  variant="ghost"
                  size="xs"
                  onClick={() => edit(i)}
                >
                  <Kbd className="h-auto min-w-0 bg-transparent px-0 text-foreground">
                    {format(key)}
                  </Kbd>
                </Button>
                <Button
                  aria-label={'Remove ' + format(key) + ' from ' + label}
                  className="size-5 me-0.5 text-muted-foreground hover:text-foreground"
                  title="Remove shortcut"
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => save(keys.filter((item) => item !== key))}
                >
                  <CloseIcon aria-hidden="true" className="size-3" />
                </Button>
              </>
            )}
          </div>
        ))}
        {index === keys.length ? recorder : null}
        {modified ? (
          <Button
            aria-label={'Reset ' + label}
            title="Reset to default"
            className="text-muted-foreground"
            size="icon-xs"
            variant="ghost"
            onClick={() => save(defaults[id])}
          >
            <ResetIcon aria-hidden="true" />
          </Button>
        ) : null}
        <Button
          ref={addButton}
          aria-label={'Add shortcut for ' + label}
          title="Add shortcut"
          size="icon-xs"
          className="text-muted-foreground"
          variant="ghost"
          onClick={() => edit(keys.length)}
        >
          <PlusIcon aria-hidden="true" />
        </Button>
      </div>
      {error ? (
        <p
          className="col-span-full text-end text-xs text-destructive-foreground"
          role="alert"
          id={errorId}
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function ShortcutsSettings() {
  const [bindings, setBindings] = useAtom(shortcutsAtom)
  const defaults = useAtomValue(shortcutDefaultsAtom)
  const modified = shortcutIds.some((id) => !sameKeys(bindings[id], defaults[id]))
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold" id="settings-title">
          Keyboard shortcuts
        </h1>
        <Button
          size="sm"
          variant="outline"
          disabled={!modified}
          onClick={() => void setBindings(defaults)}
        >
          <ResetIcon aria-hidden="true" />
          Reset all
        </Button>
      </div>
      {shortcutGroups.map((group) => (
        <SettingsGroup key={group.title} title={group.title} className="@container min-w-0">
          {group.actions.map((id) => (
            <ShortcutRow key={id} id={id} />
          ))}
        </SettingsGroup>
      ))}
    </>
  )
}
