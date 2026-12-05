import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SQLOutputValue } from 'node:sqlite'
import type { EnvMode, ProjectDto, SessionDto } from '../shared/contract'

type SqlRow = Record<string, SQLOutputValue>

function readString(row: SqlRow, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') {
    throw new TypeError(`Expected string column "${key}"`)
  }
  return value
}

function readNullableString(row: SqlRow, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== 'string') {
    throw new TypeError(`Expected nullable string column "${key}"`)
  }
  return value
}

function readNumber(row: SqlRow, key: string): number {
  const value = row[key]
  if (typeof value !== 'number') {
    throw new TypeError(`Expected number column "${key}"`)
  }
  return value
}

function readNullableNumber(row: SqlRow, key: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== 'number') {
    throw new TypeError(`Expected nullable number column "${key}"`)
  }
  return value
}

function toEnvMode(value: string): EnvMode {
  return value === 'worktree' ? 'worktree' : 'local'
}

function toSessionDto(row: SqlRow): SessionDto {
  return {
    id: readString(row, 'id'),
    projectId: readNullableString(row, 'project_id'),
    title: readString(row, 'title'),
    envMode: toEnvMode(readString(row, 'env_mode')),
    envLocked: readNumber(row, 'env_locked') === 1,
    cwd: readNullableString(row, 'cwd'),
    worktreePath: readNullableString(row, 'worktree_path'),
    branch: readNullableString(row, 'branch'),
    layoutJson: readString(row, 'layout_json'),
    activePanelId: readString(row, 'active_panel_id'),
    createdAtMs: readNumber(row, 'created_at_ms'),
    updatedAtMs: readNumber(row, 'updated_at_ms'),
    archivedAtMs: readNullableNumber(row, 'archived_at_ms')
  }
}

function toProjectDto(row: SqlRow, roots: Array<string>): ProjectDto {
  return {
    id: readString(row, 'id'),
    name: readString(row, 'name'),
    roots,
    defaultEnvMode: toEnvMode(readString(row, 'default_env_mode')),
    position: readNumber(row, 'position'),
    createdAtMs: readNumber(row, 'created_at_ms'),
    updatedAtMs: readNumber(row, 'updated_at_ms'),
    archivedAtMs: readNullableNumber(row, 'archived_at_ms')
  }
}

export interface CreateProjectInput {
  readonly name: string
  readonly roots: ReadonlyArray<string>
  readonly defaultEnvMode?: EnvMode
}

export interface UpdateProjectInput {
  readonly id: string
  readonly name?: string
  readonly roots?: ReadonlyArray<string>
  readonly defaultEnvMode?: EnvMode
}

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

export interface WorkspaceDb {
  readonly listProjects: () => Array<ProjectDto>
  readonly createProject: (input: CreateProjectInput) => ProjectDto
  readonly updateProject: (input: UpdateProjectInput) => ProjectDto
  readonly deleteProject: (id: string) => boolean
  readonly listSessions: (includeArchived: boolean) => Array<SessionDto>
  readonly saveSession: (input: SaveSessionInput) => SessionDto
  readonly archiveSession: (id: string) => SessionDto
  readonly unarchiveSession: (id: string) => SessionDto
  readonly deleteSession: (id: string) => boolean
  readonly close: () => void
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  default_env_mode TEXT NOT NULL DEFAULT 'local',
  position INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  archived_at_ms INTEGER
);

CREATE TABLE IF NOT EXISTS project_roots (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  path TEXT NOT NULL,
  PRIMARY KEY (project_id, position)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  env_mode TEXT NOT NULL DEFAULT 'local',
  env_locked INTEGER NOT NULL DEFAULT 0,
  cwd TEXT,
  worktree_path TEXT,
  branch TEXT,
  layout_json TEXT NOT NULL,
  active_panel_id TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  archived_at_ms INTEGER
);

CREATE TABLE IF NOT EXISTS session_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  panel_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_position ON projects(position ASC, id ASC);
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id, archived_at_ms, updated_at_ms DESC);
`

export function createWorkspaceDb(dbPath: string): WorkspaceDb {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON;')
  // Skip WAL on in-memory databases where it is unsupported. / 内存数据库不支持 WAL，仅对文件库启用。
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;')
  }
  db.exec(SCHEMA_SQL)

  function runTransaction<T>(fn: () => T): T {
    db.exec('BEGIN;')
    try {
      const result = fn()
      db.exec('COMMIT;')
      return result
    } catch (error) {
      db.exec('ROLLBACK;')
      throw error
    }
  }

  function readProjectRoots(projectIds: ReadonlyArray<string>): Map<string, Array<string>> {
    const map = new Map<string, Array<string>>()
    if (projectIds.length === 0) {
      return map
    }
    const rows = db
      .prepare('SELECT project_id, path FROM project_roots ORDER BY position ASC')
      .all()
    for (const row of rows) {
      const projectId = readString(row, 'project_id')
      const rootPath = readString(row, 'path')
      const existing = map.get(projectId)
      if (existing) {
        existing.push(rootPath)
      } else {
        map.set(projectId, [rootPath])
      }
    }
    return map
  }

  function getProjectOrThrow(id: string): ProjectDto {
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
    if (!row) {
      throw new Error(`Project not found: ${id}`)
    }
    const roots = db
      .prepare('SELECT path FROM project_roots WHERE project_id = ? ORDER BY position ASC')
      .all(id)
      .map((entry) => readString(entry, 'path'))
    return toProjectDto(row, roots)
  }

  function getSessionOrThrow(id: string): SessionDto {
    const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id)
    if (!row) {
      throw new Error(`Session not found: ${id}`)
    }
    return toSessionDto(row)
  }

  return {
    listProjects(): Array<ProjectDto> {
      const rows = db
        .prepare(
          'SELECT * FROM projects WHERE archived_at_ms IS NULL ORDER BY position ASC, created_at_ms ASC'
        )
        .all()
      const rootsByProject = readProjectRoots(rows.map((row) => readString(row, 'id')))
      return rows.map((row) => toProjectDto(row, rootsByProject.get(readString(row, 'id')) ?? []))
    },

    createProject(input: CreateProjectInput): ProjectDto {
      const id = randomUUID()
      const now = Date.now()
      const defaultEnvMode: EnvMode =
        input.roots.length > 1 ? 'local' : (input.defaultEnvMode ?? 'local')

      return runTransaction(() => {
        const maxPosRow = db
          .prepare('SELECT COALESCE(MAX(position), -1) AS max_pos FROM projects')
          .get()
        const position = (maxPosRow ? readNumber(maxPosRow, 'max_pos') : -1) + 1

        db.prepare(
          `INSERT INTO projects (id, name, default_env_mode, position, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(id, input.name, defaultEnvMode, position, now, now)

        const insertRoot = db.prepare(
          'INSERT INTO project_roots (project_id, position, path) VALUES (?, ?, ?)'
        )
        for (const [index, rootPath] of input.roots.entries()) {
          insertRoot.run(id, index, rootPath)
        }
        return getProjectOrThrow(id)
      })
    },

    updateProject(input: UpdateProjectInput): ProjectDto {
      const existing = getProjectOrThrow(input.id)
      const now = Date.now()
      const nextRoots = input.roots ?? existing.roots
      // Multi-root projects always run in local mode. / 多根目录 Project 始终以 local 模式运行。
      const nextDefaultEnvMode: EnvMode =
        nextRoots.length > 1 ? 'local' : (input.defaultEnvMode ?? existing.defaultEnvMode)

      return runTransaction(() => {
        db.prepare(
          `UPDATE projects
           SET name = ?, default_env_mode = ?, updated_at_ms = ?
           WHERE id = ?`
        ).run(input.name ?? existing.name, nextDefaultEnvMode, now, input.id)

        if (input.roots) {
          db.prepare('DELETE FROM project_roots WHERE project_id = ?').run(input.id)
          const insertRoot = db.prepare(
            'INSERT INTO project_roots (project_id, position, path) VALUES (?, ?, ?)'
          )
          for (const [index, rootPath] of input.roots.entries()) {
            insertRoot.run(input.id, index, rootPath)
          }
        }
        return getProjectOrThrow(input.id)
      })
    },

    deleteProject(id: string): boolean {
      const result = db.prepare('DELETE FROM projects WHERE id = ?').run(id)
      return result.changes > 0
    },

    listSessions(includeArchived: boolean): Array<SessionDto> {
      const sql = includeArchived
        ? 'SELECT * FROM sessions ORDER BY updated_at_ms DESC, created_at_ms DESC'
        : 'SELECT * FROM sessions WHERE archived_at_ms IS NULL ORDER BY updated_at_ms DESC, created_at_ms DESC'
      const rows = db.prepare(sql).all()
      return rows.map(toSessionDto)
    },

    saveSession(input: SaveSessionInput): SessionDto {
      const now = Date.now()
      const existing = db.prepare('SELECT id FROM sessions WHERE id = ?').get(input.id)

      if (existing) {
        db.prepare(
          `UPDATE sessions
           SET project_id = ?, title = ?, env_mode = ?, env_locked = ?, cwd = ?,
               worktree_path = ?, branch = ?, layout_json = ?, active_panel_id = ?, updated_at_ms = ?
           WHERE id = ?`
        ).run(
          input.projectId,
          input.title,
          input.envMode,
          input.envLocked ? 1 : 0,
          input.cwd,
          input.worktreePath,
          input.branch,
          input.layoutJson,
          input.activePanelId,
          now,
          input.id
        )
      } else {
        db.prepare(
          `INSERT INTO sessions (
             id, project_id, title, env_mode, env_locked, cwd,
             worktree_path, branch, layout_json, active_panel_id, created_at_ms, updated_at_ms
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          input.id,
          input.projectId,
          input.title,
          input.envMode,
          input.envLocked ? 1 : 0,
          input.cwd,
          input.worktreePath,
          input.branch,
          input.layoutJson,
          input.activePanelId,
          now,
          now
        )
      }

      return getSessionOrThrow(input.id)
    },

    archiveSession(id: string): SessionDto {
      const now = Date.now()
      db.prepare('UPDATE sessions SET archived_at_ms = ?, updated_at_ms = ? WHERE id = ?').run(
        now,
        now,
        id
      )
      return getSessionOrThrow(id)
    },

    unarchiveSession(id: string): SessionDto {
      const now = Date.now()
      db.prepare('UPDATE sessions SET archived_at_ms = NULL, updated_at_ms = ? WHERE id = ?').run(
        now,
        id
      )
      return getSessionOrThrow(id)
    },

    deleteSession(id: string): boolean {
      const result = db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
      return result.changes > 0
    },

    close(): void {
      db.close()
    }
  }
}
