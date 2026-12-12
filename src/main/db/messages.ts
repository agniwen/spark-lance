import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { finishAgentTurn, parsePanelStreamId, PRIMARY_PANEL_ID } from '../../shared/agent-turn'
import { agentTurnSchema, legacyReplySchema } from '../../shared/contract'
import type { AcpProviderId, AgentTurnDto } from '../../shared/contract'
import type { DrizzleDb } from './client'
import { agentSessions, sessionMessages } from './schema'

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
  return {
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
      db.update(sessionMessages)
        .set({ content: replyContent(turn) })
        .where(eq(sessionMessages.id, `${turn.id}:assistant`))
        .run()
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
