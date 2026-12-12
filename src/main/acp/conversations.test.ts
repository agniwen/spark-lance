import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentEventDto } from '../../shared/contract'
import { createWorkspaceDb } from '../db'
import type { WorkspaceDb } from '../db'
import { AgentConversations } from './conversations'

function setup(path = ':memory:'): WorkspaceDb {
  const db = createWorkspaceDb(path)
  db.saveSession({
    id: 's1',
    projectId: null,
    title: 'Chat',
    envMode: 'local',
    envLocked: true,
    cwd: null,
    worktreePath: null,
    branch: null,
    layoutJson: '{}',
    activePanelId: 'primary'
  })
  return db
}

const streamId = 'session-s1:primary'

test('a fresh renderer can read the saved conversation without repeating the prompt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-chat-'))
  const path = join(dir, 'workspace.sqlite')
  let db = setup(path)
  let sent = 0
  async function* stream(): AsyncGenerator<AgentEventDto> {
    sent++
    yield { type: 'thought', text: 'plan' }
    yield {
      type: 'tool_call',
      toolCallId: 't',
      title: 'Inspect',
      kind: 'read',
      status: 'completed'
    }
    yield { type: 'text', text: 'Hello' }
    yield { type: 'text', text: ' world' }
    yield { type: 'status', phase: 'completed', stopReason: 'end_turn' }
  }
  try {
    const chats = new AgentConversations(db, { stream })
    await Array.fromAsync(chats.send({ streamId, prompt: 'first', providerId: 'codex' }))
    await Array.fromAsync(chats.send({ streamId: 'session-s1:side-chat-1', prompt: 'side' }))
    await Array.fromAsync(chats.send({ streamId, prompt: 'second' }))
    db.archiveSession('s1')
    db.close()
    db = createWorkspaceDb(path)
    db.unarchiveSession('s1')
    const restored = new AgentConversations(db, { stream })
    const [snapshot] = await Array.fromAsync(restored.history(streamId))
    if (snapshot?.type !== 'history') {
      throw new Error('Missing chat history')
    }
    expect(snapshot.turns.map((turn) => turn.prompt)).toEqual(['first', 'second'])
    expect(snapshot.turns[0]?.text).toEqual('Hello world')
    expect(snapshot.turns[0]?.providerId).toEqual('codex')
    expect(snapshot.turns[0]?.thought).toEqual('plan')
    expect(snapshot.turns[0]?.toolCalls[0]?.title).toEqual('Inspect')
    expect(snapshot.turns[0]?.phase).toEqual('done')
    expect(db.listTurns('s1', 'side-chat-1').map((turn) => turn.prompt)).toEqual(['side'])
    expect(sent).toEqual(3)
    db.deleteSession('s1')
    expect(db.listTurns('s1', 'primary')).toEqual([])
    expect(db.listTurns('s1', 'side-chat-1')).toEqual([])
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reloading during a reply attaches to the same running turn and misses no chunks', async () => {
  const db = setup()
  const gate = Promise.withResolvers<void>()
  let sent = 0
  async function* stream(): AsyncGenerator<AgentEventDto> {
    sent++
    yield { type: 'text', text: 'one' }
    await gate.promise
    yield { type: 'text', text: 'two' }
  }
  try {
    const chats = new AgentConversations(db, { stream })
    const first = chats.send({ streamId, prompt: 'hello' })
    await first.next()
    await first.return(undefined)
    const next = chats.history(streamId)
    const { value } = await next.next()
    if (value?.type !== 'history') {
      throw new Error('Missing partial reply')
    }
    expect(value.turns.at(-1)?.text).toEqual('one')
    expect(value.turns.at(-1)?.phase).toEqual('streaming')
    gate.resolve()
    expect(await Array.fromAsync(next)).toEqual([{ type: 'text', text: 'two' }])
    expect(db.listTurns('s1', 'primary').map((turn) => turn.text)).toEqual(['onetwo'])
    expect(sent).toEqual(1)
  } finally {
    gate.resolve()
    db.close()
  }
})

test('pending permissions survive a reload only while the request is live', async () => {
  const db = setup()
  const gate = Promise.withResolvers<void>()
  async function* stream(): AsyncGenerator<AgentEventDto> {
    yield {
      type: 'permission_request',
      requestId: 'ask',
      title: 'Inspect',
      kind: 'read',
      options: []
    }
    await gate.promise
    yield { type: 'text', text: 'partial' }
    throw new Error('Connection closed')
  }
  try {
    const chats = new AgentConversations(db, { stream })
    const first = chats.send({ streamId, prompt: 'hello' })
    await first.next()
    const reload = chats.history(streamId)
    const { value } = await reload.next()
    if (value?.type !== 'history') {
      throw new Error('Missing permission request')
    }
    expect(value.turns[0]?.pendingPermission?.requestId).toEqual('ask')
    expect(db.listTurns('s1', 'primary')[0]?.pendingPermission).toEqual(null)
    chats.clearPermission('ask')
    const next = chats.history(streamId)
    const replay = await next.next()
    if (replay.value?.type !== 'history') {
      throw new Error('Missing updated history')
    }
    expect(replay.value.turns[0]?.pendingPermission).toEqual(null)
    gate.resolve()
    await Array.fromAsync(next)
    const [saved] = db.listTurns('s1', 'primary')
    expect(saved.phase).toEqual('error')
    expect(saved.errorMessage).toEqual('Connection closed')
    expect(saved.text).toEqual('partial')
    expect(saved.pendingPermission).toEqual(null)
  } finally {
    gate.resolve()
    db.close()
  }
})

test('native sessions are isolated by panel, provider and working directory', () => {
  const db = setup()
  const key = { streamId, providerId: 'codex', cwd: '/work' } as const
  try {
    db.saveAgentSessionId(key, 'original')
    expect(db.getAgentSessionId(key)).toEqual('original')
    expect(db.getAgentSessionId({ ...key, providerId: 'claude' })).toEqual(undefined)
    expect(db.getAgentSessionId({ ...key, cwd: '/worktree' })).toEqual(undefined)
    expect(db.getAgentSessionId({ ...key, streamId: 'session-s1:side' })).toEqual(undefined)
    db.deleteSession('s1')
    expect(db.getAgentSessionId(key)).toEqual(undefined)
  } finally {
    db.close()
  }
})
