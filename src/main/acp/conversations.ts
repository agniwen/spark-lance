import { randomUUID } from 'node:crypto'
import {
  applyAgentEvent,
  createAgentTurn,
  finishAgentTurn,
  parsePanelStreamId,
  PRIMARY_PANEL_ID
} from '../../shared/agent-turn'
import type { AgentEventDto, AgentHistoryEventDto, AgentTurnDto } from '../../shared/contract'
import type { MessageRepo } from '../db/messages'
import type { SessionRepo } from '../db/sessions'
import { AsyncEventQueue } from './async-event-queue'
import type { AcpManager } from './manager'

type PromptInput = Parameters<AcpManager['stream']>[0]

interface ActiveTurn {
  turn: AgentTurnDto
  queue: AsyncEventQueue<AgentEventDto>
  controller: AbortController
}

export class AgentConversations {
  private readonly active = new Map<string, ActiveTurn>()

  constructor(
    private readonly db: MessageRepo & Pick<SessionRepo, 'suggestTitle'>,
    private readonly acp: Pick<AcpManager, 'stream'>
  ) {}

  async *send(input: PromptInput, signal?: AbortSignal): AsyncGenerator<AgentEventDto, void> {
    const { streamId, prompt, providerId } = input
    const { sessionId, panelId } = parsePanelStreamId(streamId)
    if (this.active.has(streamId)) {
      throw new Error('A reply is already in progress')
    }
    const turn = createAgentTurn(input.turnId ?? randomUUID(), prompt, providerId ?? null)
    this.db.startTurn(sessionId, panelId, turn)
    if (panelId === PRIMARY_PANEL_ID) {
      const line = Array.from(prompt.split('\n', 1)[0].trim())
      this.db.suggestTitle(
        sessionId,
        line.length > 48 ? line.slice(0, 48).join('') + '…' : line.join(''),
        'prompt'
      )
    }
    const run: ActiveTurn = {
      turn,
      queue: new AsyncEventQueue(),
      controller: new AbortController()
    }
    this.active.set(streamId, run)
    // A renderer reload disconnects the reader, but the main process still owns the reply.
    void this.generate({ ...input, turnId: turn.id }, run)
    yield* this.read(run.queue, signal)
  }

  async *history(
    streamId: string,
    signal?: AbortSignal
  ): AsyncGenerator<AgentHistoryEventDto, void> {
    const { sessionId, panelId } = parsePanelStreamId(streamId)
    const turns = this.db.listTurns(sessionId, panelId)
    const run = this.active.get(streamId)
    if (!run) {
      yield { type: 'history', turns }
      return
    }

    // Attach before yielding the snapshot so chunks arriving during IPC are queued exactly once.
    run.queue.close()
    const queue = new AsyncEventQueue<AgentEventDto>()
    run.queue = queue
    yield {
      type: 'history',
      turns: turns.map((turn) => (turn.id === run.turn.id ? run.turn : turn))
    }
    yield* this.read(queue, signal)
  }

  private async *read(
    queue: AsyncEventQueue<AgentEventDto>,
    signal?: AbortSignal
  ): AsyncGenerator<AgentEventDto, void> {
    const close = (): void => queue.close()
    signal?.addEventListener('abort', close, { once: true })
    try {
      while (!signal?.aborted) {
        const next = await queue.next()
        if (next.done) {
          return
        }
        yield next.value
      }
    } finally {
      signal?.removeEventListener('abort', close)
      close()
    }
  }

  private async generate(input: PromptInput, run: ActiveTurn): Promise<void> {
    let savedAt = Date.now()
    try {
      for await (const event of this.acp.stream(input, run.controller.signal)) {
        if (run.controller.signal.aborted) {
          return
        }
        run.turn = applyAgentEvent(run.turn, event)
        if (Date.now() - savedAt >= 1000) {
          this.db.saveReply(run.turn)
          savedAt = Date.now()
        }
        run.queue.push(event)
      }
    } catch (error) {
      if (run.controller.signal.aborted) {
        return
      }
      const event = {
        type: 'error' as const,
        message: error instanceof Error ? error.message : 'Agent stream failed'
      }
      run.turn = applyAgentEvent(run.turn, event)
      run.queue.push(event)
    } finally {
      if (this.active.get(input.streamId) === run) {
        this.active.delete(input.streamId)
        try {
          this.db.saveReply(finishAgentTurn(run.turn))
        } catch {
          run.queue.push({ type: 'error', message: 'Could not save the reply.' })
        }
        run.queue.close()
      }
    }
  }

  dispose(streamId: string): void {
    const run = this.active.get(streamId)
    if (!run) {
      return
    }
    this.active.delete(streamId)
    run.controller.abort()
    run.queue.close()
    this.db.saveReply(run.turn)
  }

  disposeAll(sessionId?: string): void {
    for (const streamId of this.active.keys()) {
      if (sessionId === undefined || parsePanelStreamId(streamId).sessionId === sessionId) {
        this.dispose(streamId)
      }
    }
  }
}
