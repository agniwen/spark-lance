import type { AcpProviderId } from '../../../shared/contract'

export interface PromptOptions {
  readonly cwd?: string | null
  readonly providerId?: AcpProviderId
}

export interface QueuedMessage extends PromptOptions {
  readonly id: string
  readonly prompt: string
  readonly draft?: string
}

export interface QueueState {
  readonly items: ReadonlyArray<QueuedMessage>
  readonly paused: boolean
}

export const emptyQueue: QueueState = { items: [], paused: false }

export class FollowUpQueue {
  private holds = 0
  private disposed = false
  private current = emptyQueue

  constructor(
    private readonly notify: () => void,
    private readonly canSend: () => boolean,
    private readonly send: (item: QueuedMessage) => void
  ) {}

  get snapshot() {
    return this.current
  }

  restore(state: QueueState) {
    this.update(state.items, state.paused)
  }

  private update(items: ReadonlyArray<QueuedMessage>, paused = this.current.paused) {
    if (this.disposed) {
      return
    }
    this.current = items.length ? { items, paused } : emptyQueue
    this.notify()
  }

  enqueue(prompt: string, options: PromptOptions) {
    const item = { ...options, id: crypto.randomUUID(), prompt }
    this.update([...this.current.items, item])
    this.drain()
  }

  recall(id: string) {
    const items = this.current.items
    const item = items.find((entry) => entry.id === id)
    if (item) {
      this.update(items.filter((entry) => entry !== item))
      this.drain()
    }
    return item?.prompt
  }

  edit(id: string, draft: string) {
    const { items } = this.current
    const index = items.findIndex((item) => item.id === id)
    if (index !== -1) {
      this.update(items.with(index, { ...items[index], draft }))
    }
  }

  finishEdit(id: string, action: 'save' | 'cancel') {
    const { items } = this.current
    const index = items.findIndex((item) => item.id === id)
    if (index === -1) {
      return
    }
    const { draft, ...item } = items[index]
    if (draft === undefined) {
      return
    }
    const prompt = action === 'save' ? draft.trim() : item.prompt
    if (prompt) {
      this.update(items.with(index, { ...item, prompt }))
      this.drain()
    }
  }

  reorder(order: ReadonlyArray<string>) {
    const byId = new Map(this.current.items.map((entry) => [entry.id, entry]))
    const items: Array<QueuedMessage> = []
    for (const id of order) {
      const entry = byId.get(id)
      if (entry) {
        items.push(entry)
        byId.delete(id)
      }
    }
    // A late steering fallback can arrive after the drag has already started.
    this.update([...items, ...byId.values()])
    this.drain()
  }

  hold() {
    this.holds++
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      this.holds--
      queueMicrotask(() => this.drain())
    }
  }

  pause() {
    if (this.current.items.length) {
      this.update(this.current.items, true)
    }
  }

  resume() {
    this.update(this.current.items, false)
    this.drain()
  }

  drain() {
    const { items, paused } = this.current
    if (
      this.disposed ||
      paused ||
      this.holds ||
      !items.length ||
      items[0].draft !== undefined ||
      !this.canSend()
    ) {
      return
    }
    // send publishes the next streaming turn synchronously, before any other drain can run.
    this.current = items.length === 1 ? emptyQueue : { items: items.slice(1), paused: false }
    this.send(items[0])
  }

  dispose() {
    this.disposed = true
    this.current = emptyQueue
  }
}
