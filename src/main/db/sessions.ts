import { desc, eq, isNull } from 'drizzle-orm'
import type { EnvMode, SessionDto } from '../../shared/contract'
import type { DrizzleDb } from './client'
import { sessions } from './schema'

export interface SaveSessionInput {
  readonly id: string
  readonly projectId: string | null
  readonly title: string
  readonly envMode: EnvMode
  readonly envLocked: boolean
  readonly cwd: string | null
  readonly worktreePath: string | null
  readonly branch: string | null
  readonly layoutJson: string
  readonly activePanelId: string
}

export interface SessionRepo {
  readonly listSessions: (includeArchived: boolean) => Array<SessionDto>
  readonly saveSession: (input: SaveSessionInput) => SessionDto
  readonly archiveSession: (id: string) => SessionDto
  readonly unarchiveSession: (id: string) => SessionDto
  readonly deleteSession: (id: string) => boolean
}

function getSessionOrThrow(id: string, db: DrizzleDb): SessionDto {
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get()
  if (!row) {
    throw new Error(`Session not found: ${id}`)
  }
  return row
}

export function createSessionRepo(db: DrizzleDb): SessionRepo {
  return {
    listSessions(includeArchived: boolean): Array<SessionDto> {
      const query = db.select().from(sessions)
      const filtered = includeArchived ? query : query.where(isNull(sessions.archivedAtMs))
      return filtered.orderBy(desc(sessions.updatedAtMs), desc(sessions.createdAtMs)).all()
    },

    saveSession(input: SaveSessionInput): SessionDto {
      const now = Date.now()
      db.insert(sessions)
        .values({
          id: input.id,
          projectId: input.projectId,
          title: input.title,
          envMode: input.envMode,
          envLocked: input.envLocked,
          cwd: input.cwd,
          worktreePath: input.worktreePath,
          branch: input.branch,
          layoutJson: input.layoutJson,
          activePanelId: input.activePanelId,
          createdAtMs: now,
          updatedAtMs: now
        })
        .onConflictDoUpdate({
          target: sessions.id,
          set: {
            projectId: input.projectId,
            title: input.title,
            envMode: input.envMode,
            envLocked: input.envLocked,
            cwd: input.cwd,
            worktreePath: input.worktreePath,
            branch: input.branch,
            layoutJson: input.layoutJson,
            activePanelId: input.activePanelId,
            updatedAtMs: now
          }
        })
        .run()

      return getSessionOrThrow(input.id, db)
    },

    archiveSession(id: string): SessionDto {
      const now = Date.now()
      db.update(sessions)
        .set({ archivedAtMs: now, updatedAtMs: now })
        .where(eq(sessions.id, id))
        .run()
      return getSessionOrThrow(id, db)
    },

    unarchiveSession(id: string): SessionDto {
      const now = Date.now()
      db.update(sessions)
        .set({ archivedAtMs: null, updatedAtMs: now })
        .where(eq(sessions.id, id))
        .run()
      return getSessionOrThrow(id, db)
    },

    deleteSession(id: string): boolean {
      const result = db.delete(sessions).where(eq(sessions.id, id)).run()
      return result.changes > 0
    }
  }
}
