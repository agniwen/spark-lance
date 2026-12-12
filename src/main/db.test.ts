import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'bun:test'
import { createWorkspaceDb } from './db'

test('multi-root project forces local defaultEnvMode and preserves ordered roots', () => {
  const db = createWorkspaceDb(':memory:')
  try {
    const project = db.createProject({
      name: 'Workspace',
      roots: ['/tmp/web', '/tmp/api'],
      defaultEnvMode: 'worktree'
    })

    expect(project.roots).toEqual(['/tmp/web', '/tmp/api'])
    expect(project.defaultEnvMode).toEqual('local')

    const updated = db.updateProject({
      id: project.id,
      roots: ['/tmp/api', '/tmp/web', '/tmp/shared']
    })
    expect(updated.roots).toEqual(['/tmp/api', '/tmp/web', '/tmp/shared'])
    expect(db.listProjects().map((entry) => entry.id)).toEqual([project.id])
  } finally {
    db.close()
  }
})

test('deleting a project preserves historical sessions via ON DELETE SET NULL', () => {
  const db = createWorkspaceDb(':memory:')
  try {
    const project = db.createProject({
      name: 'Spark',
      roots: ['/tmp/spark']
    })

    const saved = db.saveSession({
      id: 'session-1',
      projectId: project.id,
      title: 'Fix routing',
      envMode: 'local',
      envLocked: true,
      cwd: '/tmp/spark',
      worktreePath: null,
      branch: 'main',
      layoutJson: '{"type":"panel","id":"primary"}',
      activePanelId: 'primary'
    })
    expect(saved.projectId).toEqual(project.id)

    expect(db.deleteProject(project.id)).toEqual(true)
    const remaining = db.listSessions(true)
    expect(remaining.length).toEqual(1)
    expect(remaining[0].id).toEqual('session-1')
    expect(remaining[0].projectId).toEqual(null)
  } finally {
    db.close()
  }
})

test('session archive, unarchive, and delete update visibility cleanly', () => {
  const db = createWorkspaceDb(':memory:')
  try {
    db.saveSession({
      id: 's1',
      projectId: null,
      title: 'Scratch note',
      envMode: 'local',
      envLocked: true,
      cwd: null,
      worktreePath: null,
      branch: null,
      layoutJson: '{"type":"panel","id":"primary"}',
      activePanelId: 'primary'
    })

    const archived = db.archiveSession('s1')
    expect(archived.archivedAtMs !== null).toEqual(true)
    expect(db.listSessions(false)).toEqual([])
    expect(db.listSessions(true).length).toEqual(1)

    const restored = db.unarchiveSession('s1')
    expect(restored.archivedAtMs).toEqual(null)
    expect(db.listSessions(false).length).toEqual(1)

    expect(db.deleteSession('s1')).toEqual(true)
    expect(db.listSessions(true)).toEqual([])
  } finally {
    db.close()
  }
})

test('migrates pre-existing raw sqlite database without losing data', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'spark-lance-db-migrate-'))
  const dbPath = join(tempDir, 'spark-lance.sqlite')

  try {
    const legacy = new DatabaseSync(dbPath)
    legacy.exec(`
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        default_env_mode TEXT NOT NULL DEFAULT 'local',
        position INTEGER NOT NULL,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL,
        archived_at_ms INTEGER
      );
      CREATE TABLE project_roots (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        path TEXT NOT NULL,
        PRIMARY KEY (project_id, position)
      );
      CREATE TABLE sessions (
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
      CREATE TABLE session_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        panel_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
      INSERT INTO projects (id, name, default_env_mode, position, created_at_ms, updated_at_ms)
      VALUES ('proj-legacy', 'Legacy', 'local', 0, 1000, 1000);
      INSERT INTO project_roots (project_id, position, path)
      VALUES ('proj-legacy', 0, '/tmp/legacy');
      INSERT INTO sessions (
        id, project_id, title, env_mode, env_locked, cwd, worktree_path, branch,
        layout_json, active_panel_id, created_at_ms, updated_at_ms
      ) VALUES (
        'sess-legacy', 'proj-legacy', 'Old session', 'local', 1, '/tmp/legacy',
        NULL, 'main', '{"type":"panel","id":"primary"}', 'primary', 1000, 1000
      );
    `)
    legacy.exec(`
      INSERT INTO sessions (id, title, layout_json, active_panel_id, created_at_ms, updated_at_ms)
      VALUES ('automatic', 'Initial prompt', '{}', 'primary', 500, 500);
      INSERT INTO session_messages (id, session_id, panel_id, role, content, created_at_ms)
      VALUES ('msg', 'automatic', 'primary', 'user', 'Initial prompt' || char(10) || 'more', 500);
    `)
    legacy.close()

    const db = createWorkspaceDb(dbPath)
    try {
      const projects = db.listProjects()
      expect(projects.length).toEqual(1)
      expect(projects[0].id).toEqual('proj-legacy')
      expect(projects[0].roots).toEqual(['/tmp/legacy'])

      db.suggestTitle('sess-legacy', 'Wrong title', 'agent')
      db.suggestTitle('automatic', 'Title from agent', 'list')
      const sessions = db.listSessions(true)
      expect(sessions.length).toEqual(2)
      expect(sessions.map(({ title }) => title)).toEqual(['Old session', 'Title from agent'])
      expect(sessions[0].id).toEqual('sess-legacy')
      expect(sessions[0].envLocked).toEqual(true)
    } finally {
      db.close()
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('titles are independent of layout saves and a newer rename wins over late replies', () => {
  const db = createWorkspaceDb(':memory:')
  try {
    const original = db.saveSession({
      id: 's1',
      projectId: null,
      title: 'New session',
      envMode: 'local',
      envLocked: true,
      cwd: null,
      worktreePath: null,
      branch: null,
      layoutJson: '{}',
      activePanelId: 'primary'
    })
    const title = () => db.listSessions(false)[0].title
    db.suggestTitle('s1', 'First line', 'prompt')
    db.suggestTitle('s1', 'Later prompt', 'prompt')
    expect(title()).toEqual('First line')
    db.suggestTitle('s1', 'Generated\n title', 'agent')
    db.suggestTitle('s1', 'Stale metadata', 'list')
    db.suggestTitle('s1', '   ', 'agent')
    db.saveSession({ ...original, activePanelId: 'diff' })
    expect(title()).toEqual('Generated title')
    db.renameSession('s1', 'First edit')
    db.renameSession('s1', 'Second edit')
    db.finishRename('s1', 'First edit', 'Stale echo')
    expect(db.pendingTitle('s1')).toEqual('Second edit')
    db.finishRename('s1', 'Second edit', 'Stored edit')
    db.suggestTitle('s1', 'Too late', 'agent')
    expect(title()).toEqual('Stored edit')
    expect(db.pendingTitle('s1')).toEqual(undefined)
  } finally {
    db.close()
  }
})
