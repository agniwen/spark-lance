import { createChange, createReorder, definePrimitive } from '@ui-sdk/core'
import type { ChangeDetails, ReorderDraft, ReorderReason } from '@ui-sdk/core'
import { createParts } from '@ui-sdk/react/primitive'

function isElement(target: EventTarget | null): target is Element {
  return target !== null && 'closest' in target
}

interface QueueOrderOptions {
  value: Array<string>
  onValueChange: (value: Array<string>, details: ChangeDetails<ReorderReason>) => void
  hold: () => () => void
}

const queueOrder = definePrimitive({
  name: 'queue-order',
  options: { value: 'list', onValueChange: 'callback', hold: 'action' },
  controlled: ['value'],
  state: ({ value }: QueueOrderOptions) => ({ value, moving: null as ReorderDraft | null }),
  sync: ({ value }) => ({ value }),
  api: (context) => {
    const change = createChange(context)
    const reorder = createReorder(context, {
      slot: 'item',
      key: 'value',
      draft: 'moving',
      preview: true,
      label: (id) => 'Message ' + (context.store.get().value.indexOf(id) + 1),
      set: (value, details) => change('value', value, details)
    })
    return {
      reorder,
      move: (id: string, index: number) => reorder.move(id, index),
      hold: () => context.options().hold()
    }
  },
  slots: (slot) => ({
    root: slot<Record<never, never>, { order: Array<string> }>({
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
      attrs: (state) => ({ 'data-sorting': state.moving ? '' : undefined }),
      bind: (el, { store, api }) => {
        let release: (() => void) | undefined
        let pressed = false
        let frame = 0
        function sync() {
          if (pressed || store.get().moving) {
            release ??= api.hold()
          } else {
            release?.()
            release = undefined
          }
        }
        const unsubscribe = store.subscribe(sync)
        const win = el.ownerDocument.defaultView
        // Keep the next turn from starting between pointerdown and the drag threshold or click.
        const press = (event: PointerEvent) => {
          if (
            event.isPrimary &&
            event.button === 0 &&
            isElement(event.target) &&
            event.target.closest('button')
          ) {
            cancelAnimationFrame(frame)
            pressed = true
            sync()
          }
        }
        const endPress = () => {
          if (pressed) {
            frame = requestAnimationFrame(() => {
              pressed = false
              sync()
            })
          }
        }
        const cancel = () => {
          cancelAnimationFrame(frame)
          pressed = false
          api.reorder.cancel()
          sync()
        }
        // Picking up with Space then clicking back into the editor must not leave the queue on hold.
        const leaveKeyboardSort = () => {
          const moving = store.get().moving
          if (moving && !moving.pointer) {
            api.reorder.cancel()
          }
        }
        const controller = new AbortController()
        const options = { signal: controller.signal, capture: true }
        el.addEventListener('pointerdown', press, options)
        win?.addEventListener('pointerdown', leaveKeyboardSort, options)
        win?.addEventListener('pointerup', endPress, options)
        win?.addEventListener('pointercancel', cancel, options)
        win?.addEventListener('blur', cancel, { signal: controller.signal })
        return () => {
          unsubscribe()
          controller.abort()
          cancelAnimationFrame(frame)
          release?.()
        }
      }
    }),
    item: slot<{ value: string }>({
      props: { value: 'string' },
      attrs: (state, { key, api }) => ({
        'data-moving': api.reorder.moving(state, key) ? '' : undefined,
        'data-dragging': api.reorder.dragging(state, key) ? '' : undefined
      }),
      bind: (el, part) => part.api.reorder.bind(el, part)
    }),
    handle: slot<{ value: string }>({
      props: { value: 'string' },
      attrs: (state, { api, key }) => ({
        type: 'button',
        'aria-pressed': api.reorder.moving(state, key) ? 'true' : 'false'
      }),
      on: {
        keydown: (event, { api, key }) => api.reorder.keydown(event, key),
        pointerdown: (event, { api, key }) => api.reorder.pointerdown(event, key)
      }
    })
  }),
  agent: { actions: ['move'] }
})

export const QueueOrder = createParts(queueOrder, { root: 'ol', item: 'li', handle: 'button' })
