import { desc } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { AcpProviderId, EnvMode, SessionDto } from '../../shared/contract'

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    defaultEnvMode: text('default_env_mode').$type<EnvMode>().notNull().default('local'),
    position: integer('position').notNull(),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
    archivedAtMs: integer('archived_at_ms')
  },
  (table) => [index('idx_projects_position').on(table.position, table.id)]
)

export const projectRoots = sqliteTable(
  'project_roots',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    path: text('path').notNull()
  },
  (table) => [primaryKey({ columns: [table.projectId, table.position] })]
)

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    titleMode: text('title_mode')
      .$type<'auto' | 'agent' | 'manual' | 'pending'>()
      .notNull()
      .default('auto'),
    envMode: text('env_mode').$type<EnvMode>().notNull().default('local'),
    envLocked: integer('env_locked', { mode: 'boolean' }).notNull().default(false),
    cwd: text('cwd'),
    worktreePath: text('worktree_path'),
    worktrees: text('worktrees', { mode: 'json' }).$type<NonNullable<SessionDto['worktrees']>>(),
    branch: text('branch'),
    layoutJson: text('layout_json').notNull(),
    activePanelId: text('active_panel_id').notNull(),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
    archivedAtMs: integer('archived_at_ms')
  },
  (table) => [
    index('idx_sessions_project').on(table.projectId, table.archivedAtMs, desc(table.updatedAtMs))
  ]
)

export const sessionMessages = sqliteTable(
  'session_messages',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    panelId: text('panel_id').notNull(),
    role: text('role').notNull(),
    content: text('content').notNull(),
    createdAtMs: integer('created_at_ms').notNull()
  },
  (table) => [
    index('idx_session_messages_panel').on(table.sessionId, table.panelId, table.createdAtMs)
  ]
)

// Only panels with an unseen reply have a row. Old history starts out read.
export const unreadReplies = sqliteTable(
  'unread_replies',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    panelId: text('panel_id').notNull(),
    turnId: text('turn_id').notNull()
  },
  (table) => [primaryKey({ columns: [table.sessionId, table.panelId] })]
)

export const agentSessions = sqliteTable(
  'agent_sessions',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    panelId: text('panel_id').notNull(),
    providerId: text('provider_id').$type<AcpProviderId>().notNull(),
    cwd: text('cwd').notNull(),
    acpSessionId: text('acp_session_id').notNull(),
    lastUsedAtMs: integer('last_used_at_ms').notNull().default(0)
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.panelId, table.providerId, table.cwd] })
  ]
)
