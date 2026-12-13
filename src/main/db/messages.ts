import { EventEmitter, on } from 'node:events'
import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { finishAgentTurn, parsePanelStreamId, PRIMARY_PANEL_ID } from '../../shared/agent-turn'
import { agentTurnSchema, legacyReplySchema, unreadEventSchema } from '../../shared/contract'
import type { AcpProviderId, AgentTurnDto, UnreadEventDto } from '../../shared/contract'
import type { DrizzleDb } from './client'
import { agentSessions, sessionMessages, unreadReplies } from './schema'

interface AgentSessionKey {
  streamId: string
  providerId: AcpProviderId
  cwd: string
}

export interface AgentSessionRepo {
  readonly getPrimaryAgentSession: (
    sessionId: string
  ) => { providerId: AcpProviderId; acpSessionId: string; cwd: string } | undefined
  readonly getAgentSessionId: (key: AgentSessionKey) => string | undefined
  readonly saveAgentSessionId: (key: AgentSessionKey, acpSessionId: string) => void
}

export interface MessageRepo {
  readonly unreadChanges: (signal?: AbortSignal) => AsyncGenerator<UnreadEventDto, void>
  readonly clearUnread: (sessionId: string, panelId?: string, turnId?: string) => boolean
  readonly startTurn: (sessionId: string, panelId: string, turn: AgentTurnDto) => void
  readonly saveReply: (turn: AgentTurnDto) => void
  readonly listTurns: (sessionId: string, panelId: string) => Array<AgentTurnDto>
}

function replyContent(turn: AgentTurnDto): string {
  // A saved checkpoint must never reopen a stale approval or imply an agent is still running.
  const { id: _id, prompt: _prompt, ...reply } = finishAgentTurn(turn)
  return JSON.stringify({
    version: 2,
    ...reply,
    stopReason: turn.phase === 'streaming' ? 'interrupted' : turn.stopReason
  })
}

export function createMessageRepo(db: DrizzleDb): MessageRepo & AgentSessionRepo {
  const changes = new EventEmitter<{ unread: [UnreadEventDto] }>()
  return {
    async *unreadChanges(signal) {
      // Subscribe before the snapshot so a reply during renderer startup cannot be missed.
      const events = on(changes, 'unread', { signal })
      try {
        yield { type: 'snapshot', replies: db.select().from(unreadReplies).all() }
        for await (const [event] of events) {
          const change = unreadEventSchema(event)
          if (!('type' in change)) {
            throw new Error('Invalid unread event')
          }
          yield change
        }
      } catch (error) {
        if (!signal?.aborted) {
          throw error
        }
      } finally {
        await events.return?.()
      }
    },

    clearUnread(sessionId, panelId, turnId) {
      // A late acknowledgement must never clear a newer reply in the same panel.
      const removed = db
        .delete(unreadReplies)
        .where(
          and(
            eq(unreadReplies.sessionId, sessionId),
            panelId === undefined ? undefined : eq(unreadReplies.panelId, panelId),
            turnId === undefined ? undefined : eq(unreadReplies.turnId, turnId)
          )
        )
        .returning()
        .all()
      for (const row of removed) {
        changes.emit('unread', { type: 'change', ...row, turnId: null })
      }
      return removed.length > 0
    },

    getPrimaryAgentSession(sessionId) {
      const [latest, previous] = db
        .select()
        .from(agentSessions)
        .where(
          and(eq(agentSessions.sessionId, sessionId), eq(agentSessions.panelId, PRIMARY_PANEL_ID))
        )
        .orderBy(desc(agentSessions.lastUsedAtMs))
        .limit(2)
        .all()
      // Never guess which harness to rename for an ambiguous pre-migration binding.
      return latest && latest.lastUsedAtMs !== previous?.lastUsedAtMs ? latest : undefined
    },

    getAgentSessionId({ streamId, providerId, cwd }) {
      const { sessionId, panelId } = parsePanelStreamId(streamId)
      return db
        .select()
        .from(agentSessions)
        .where(
          and(
            eq(agentSessions.sessionId, sessionId),
            eq(agentSessions.panelId, panelId),
            eq(agentSessions.providerId, providerId),
            eq(agentSessions.cwd, cwd)
          )
        )
        .get()?.acpSessionId
    },

    saveAgentSessionId({ streamId, providerId, cwd }, acpSessionId) {
      const lastUsedAtMs = Date.now()
      db.insert(agentSessions)
        .values({ ...parsePanelStreamId(streamId), providerId, cwd, acpSessionId, lastUsedAtMs })
        .onConflictDoUpdate({
          target: [
            agentSessions.sessionId,
            agentSessions.panelId,
            agentSessions.providerId,
            agentSessions.cwd
          ],
          set: { acpSessionId, lastUsedAtMs }
        })
        .run()
    },

    startTurn(sessionId, panelId, turn) {
      const common = { sessionId, panelId, createdAtMs: Date.now() }
      db.insert(sessionMessages)
        .values([
          { ...common, id: turn.id, role: 'user', content: turn.prompt },
          { ...common, id: `${turn.id}:assistant`, role: 'assistant', content: replyContent(turn) }
        ])
        .run()
    },

    saveReply(turn) {
      const content = replyContent(turn)
      const target = eq(sessionMessages.id, `${turn.id}:assistant`)
      if (
        turn.phase !== 'done' ||
        turn.stopReason === 'cancelled' ||
        turn.stopReason === 'interrupted' ||
        !turn.parts.some(
          (part) =>
            (part.type === 'text' && part.text.trim()) ||
            part.type === 'tool_call' ||
            part.type === 'resource' ||
            part.type === 'plan'
        )
      ) {
        db.update(sessionMessages).set({ content }).where(target).run()
        return
      }
      const reply = db.transaction((tx) => {
        const panel = tx
          .update(sessionMessages)
          .set({ content })
          .where(target)
          .returning({ sessionId: sessionMessages.sessionId, panelId: sessionMessages.panelId })
          .get()
        if (!panel) {
          return
        }
        const row = { ...panel, turnId: turn.id }
        tx.insert(unreadReplies)
          .values(row)
          .onConflictDoUpdate({
            target: [unreadReplies.sessionId, unreadReplies.panelId],
            set: { turnId: turn.id }
          })
          .run()
        return row
      })
      if (reply) {
        changes.emit('unread', { type: 'change', ...reply })
      }
    },

    listTurns(sessionId, panelId) {
      const rows = db
        .select()
        .from(sessionMessages)
        .where(and(eq(sessionMessages.sessionId, sessionId), eq(sessionMessages.panelId, panelId)))
        .orderBy(asc(sessionMessages.createdAtMs), sql`rowid`)
        .all()
      const turns: Array<AgentTurnDto> = []
      for (const [index, row] of rows.entries()) {
        if (row.role !== 'user') {
          continue
        }
        const reply = rows[index + 1]
        if (reply?.id !== `${row.id}:assistant`) {
          continue
        }
        const content: unknown = JSON.parse(reply.content)
        if (!content || typeof content !== 'object') {
          throw new Error('Invalid saved reply')
        }
        let normalized = content
        if (!('version' in content)) {
          // Old replies kept only the aggregate fields. Preserve their original display order.
          const old = legacyReplySchema(content)
          if (!('toolCalls' in old)) {
            throw new Error('Invalid legacy reply')
          }
          normalized = {
            ...content,
            parts: [
              ...(old.thought ? [{ type: 'thought', text: old.thought }] : []),
              ...old.toolCalls.map((tool) => ({ ...tool, type: 'tool_call' })),
              ...(old.text ? [{ type: 'text', text: old.text }] : [])
            ]
          }
        }
        const turn = agentTurnSchema({
          ...normalized,
          id: row.id,
          prompt: row.content
        })
        if (!('prompt' in turn)) {
          throw new Error('Invalid saved chat message')
        }
        // Strip storage metadata and the old aggregate fields before publishing history.
        const { id, prompt, providerId, phase, statusPhase, stopReason, errorMessage, parts } = turn
        turns.push(
          finishAgentTurn({
            id,
            prompt,
            providerId,
            phase,
            statusPhase,
            stopReason,
            errorMessage,
            parts
          })
        )
      }
      return turns
    }
  }
}
