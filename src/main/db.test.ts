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
