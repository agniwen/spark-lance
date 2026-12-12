import { EventEmitter, on } from 'node:events'
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { EnvMode, SessionDto } from '../../shared/contract'
import type { DrizzleDb } from './client'
import { projectRoots, sessions } from './schema'

export interface SaveSessionInput {
  readonly id: string
  readonly projectId: string | null
  readonly title: string
  readonly envMode: EnvMode
  readonly envLocked: boolean
  readonly cwd: string | null
  readonly worktrees?: SessionDto['worktrees']
  readonly worktreePath: string | null
  readonly branch: string | null
  readonly layoutJson: string
  readonly activePanelId: string
}

export interface SessionRepo {
  readonly sessionRoots: (sessionId: string) => Array<string>
  readonly titleChanges: (signal?: AbortSignal) => AsyncGenerator<string>
  readonly needsAgentTitle: (id: string) => boolean
  readonly suggestTitle: (id: string, title: string, source: 'prompt' | 'agent' | 'list') => void
  readonly renameSession: (id: string, title: string) => void
  readonly pendingTitle: (id: string) => string | undefined
  readonly finishRename: (id: string, requested: string, stored: string) => void
  readonly listSessions: (includeArchived: boolean) => Array<SessionDto>
  readonly saveSession: (input: SaveSessionInput) => SessionDto
  readonly archiveSession: (id: string) => SessionDto
  readonly unarchiveSession: (id: string) => SessionDto
  readonly deleteSession: (id: string) => boolean
}

function sessionDto({
  titleMode: _titleMode,
  ...session
}: typeof sessions.$inferSelect): SessionDto {
  return session
}

function getSessionOrThrow(id: string, db: DrizzleDb): SessionDto {
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get()
  if (!row) {
    throw new Error(`Session not found: ${id}`)
  }
  return sessionDto(row)
}

export function createSessionRepo(db: DrizzleDb): SessionRepo {
  const changes = new EventEmitter()
  return {
    sessionRoots(sessionId) {
      // Managed worktrees already share an isolated working directory. Do not
      // add the source repositories to a worktree agent's scope.
      return db
        .select({ path: projectRoots.path })
        .from(sessions)
        .innerJoin(projectRoots, eq(sessions.projectId, projectRoots.projectId))
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.envMode, 'local'),
            isNull(sessions.worktreePath)
          )
        )
        .orderBy(projectRoots.position)
        .all()
        .map(({ path }) => path)
    },
    // Titles can arrive even after the prompt stream has finished.
    async *titleChanges(signal) {
      const events = on(changes, 'title', { signal })
      try {
        for await (const [id] of events) {
          yield String(id)
        }
      } catch (error) {
        if (!signal?.aborted) {
          throw error
        }
      } finally {
        await events.return?.()
      }
    },

    needsAgentTitle(id) {
      return !!db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(eq(sessions.id, id), eq(sessions.titleMode, 'auto'), isNull(sessions.archivedAtMs))
        )
        .get()
    },

    suggestTitle(id, title, source) {
      const clean = title.replaceAll(/\s+/g, ' ').trim()
      if (!clean) {
        return
      }
      const result = db
        .update(sessions)
        .set({ title: clean, titleMode: source === 'prompt' ? 'auto' : 'agent' })
        .where(
          and(
            eq(sessions.id, id),
            isNull(sessions.archivedAtMs),
            source === 'agent'
              ? inArray(sessions.titleMode, ['auto', 'agent'])
              : eq(sessions.titleMode, 'auto'),
            source === 'prompt' ? eq(sessions.title, 'New session') : undefined,
            ne(sessions.title, clean)
          )
        )
        .run()
      if (result.changes) {
        changes.emit('title', id)
      }
    },

    renameSession(id, title) {
      const result = db
        .update(sessions)
        .set({ title, titleMode: 'pending', updatedAtMs: Date.now() })
        .where(and(eq(sessions.id, id), isNull(sessions.archivedAtMs)))
        .run()
      if (!result.changes) {
        throw new Error('Session not found')
      }
      changes.emit('title', id)
    },

    pendingTitle(id) {
      return db
        .select({ title: sessions.title })
        .from(sessions)
        .where(
          and(eq(sessions.id, id), eq(sessions.titleMode, 'pending'), isNull(sessions.archivedAtMs))
        )
        .get()?.title
    },

    finishRename(id, requested, stored) {
      // A slow response must never overwrite a more recent edit.
      const result = db
        .update(sessions)
        .set({ title: stored, titleMode: 'manual' })
        .where(
          and(eq(sessions.id, id), eq(sessions.titleMode, 'pending'), eq(sessions.title, requested))
        )
        .run()
      if (result.changes && stored !== requested) {
        changes.emit('title', id)
      }
    },

    listSessions(includeArchived: boolean): Array<SessionDto> {
      const query = db.select().from(sessions)
      const filtered = includeArchived ? query : query.where(isNull(sessions.archivedAtMs))
      return filtered
        .orderBy(desc(sessions.updatedAtMs), desc(sessions.createdAtMs))
        .all()
        .map(sessionDto)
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
          worktrees: input.worktrees,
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
            // Layout and environment saves may carry a stale title.
            envMode: input.envMode,
            envLocked: input.envLocked,
            cwd: input.cwd,
            worktreePath: input.worktreePath,
            worktrees: input.worktrees,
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
