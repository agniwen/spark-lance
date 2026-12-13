import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAgentTurn, finishAgentTurn } from '../../shared/agent-turn'
import type { AgentEventDto } from '../../shared/contract'
import { createWorkspaceDb } from '../db'
import { openDatabase } from '../db/client'
import { sessionMessages } from '../db/schema'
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

test('only completed replies publish unread changes, independently of the harness or reader', async () => {
  const db = setup()
  const changes = db.unreadChanges()
  const chats = new AgentConversations(db, {
    async *stream() {
      yield { type: 'text', text: 'one' }
      yield { type: 'text', text: ' two' }
      yield { type: 'status', phase: 'completed', stopReason: 'end_turn' }
    }
  })
  try {
    expect((await changes.next()).value).toEqual({ type: 'snapshot', replies: [] })
    for (const providerId of [
      'codex',
      'antigravity',
      'claude',
      'grok',
      'pi',
      'opencode'
    ] as const) {
      const turnId = 'turn-' + providerId
      await Array.fromAsync(chats.send({ streamId, providerId, turnId, prompt: 'hello' }))
      expect((await changes.next()).value).toEqual({
        type: 'change',
        sessionId: 's1',
        panelId: 'primary',
        turnId
      })
    }
    expect(db.clearUnread('s1', 'primary', 'turn-codex')).toEqual(false)
    expect(db.clearUnread('s1', 'primary', 'turn-opencode')).toEqual(true)
    expect((await changes.next()).value).toEqual({
      type: 'change',
      sessionId: 's1',
      panelId: 'primary',
      turnId: null
    })
  } finally {
    await changes.return(undefined)
    db.close()
  }
})

test('unread replies survive restart, while checkpoints, errors and cancellations never replace them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-unread-'))
  const path = join(dir, 'workspace.sqlite')
  let db = setup(path)
  try {
    for (const panelId of ['primary', 'side']) {
      const turn = createAgentTurn(panelId, 'question', 'pi')
      turn.parts.push({ type: 'text', text: 'reply' })
      db.startTurn('s1', panelId, turn)
      db.saveReply(finishAgentTurn(turn))
    }
    for (const id of ['streaming', 'cancelled', 'interrupted', 'error', 'empty']) {
      const turn = createAgentTurn(id, 'question', 'codex')
      db.startTurn('s1', 'primary', turn)
      if (id !== 'empty') {
        turn.parts.push({ type: 'text', text: 'partial' })
      }
      db.saveReply(
        id === 'streaming'
          ? turn
          : {
              ...finishAgentTurn(turn),
              phase: id === 'error' ? 'error' : 'done',
              stopReason: id
            }
      )
    }
    db.close()
    db = createWorkspaceDb(path)
    const changes = db.unreadChanges()
    const snapshot = (await changes.next()).value
    if (snapshot?.type !== 'snapshot') {
      throw new Error('Missing unread snapshot')
    }
    expect(snapshot.replies.toSorted((a, b) => a.panelId.localeCompare(b.panelId))).toEqual([
      { sessionId: 's1', panelId: 'primary', turnId: 'primary' },
      { sessionId: 's1', panelId: 'side', turnId: 'side' }
    ])
    expect(db.clearUnread('s1', 'primary', 'primary')).toEqual(true)
    expect(db.clearUnread('s1', 'primary', 'primary')).toEqual(false)
    expect(db.clearUnread('s1', 'side')).toEqual(true)
    await changes.return(undefined)
    db.close()
    db = createWorkspaceDb(path)
    const reopened = db.unreadChanges()
    expect((await reopened.next()).value).toEqual({ type: 'snapshot', replies: [] })
    await reopened.return(undefined)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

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
    expect(snapshot.turns[0]?.parts).toEqual([
      { type: 'thought', text: 'plan' },
      { type: 'tool_call', toolCallId: 't', kind: 'read', title: 'Inspect', status: 'completed' },
      { type: 'text', text: 'Hello world' }
    ])
    expect(snapshot.turns[0]?.providerId).toEqual('codex')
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
    expect(value.turns.at(-1)?.parts).toEqual([{ type: 'text', text: 'one' }])
    expect(value.turns.at(-1)?.phase).toEqual('streaming')
    gate.resolve()
    expect(await Array.fromAsync(next)).toEqual([{ type: 'text', text: 'two' }])
    expect(db.listTurns('s1', 'primary').flatMap((turn) => turn.parts)).toEqual([
      { type: 'text', text: 'onetwo' }
    ])
    expect(sent).toEqual(1)
  } finally {
    gate.resolve()
    db.close()
  }
})

test('pending permissions survive a reload only while the request is live', async () => {
  const db = setup()
  const gate = Promise.withResolvers<void>()
  const decision = Promise.withResolvers<void>()
  async function* stream(): AsyncGenerator<AgentEventDto> {
    yield {
      type: 'permission_request',
      toolCallId: 'read',
      requestId: 'ask',
      title: 'Inspect',
      kind: 'read',
      options: []
    }
    await decision.promise
    yield { type: 'permission_result', requestId: 'ask', outcome: 'Deny' }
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
    expect(value.turns[0]?.parts[0]).toEqual({
      type: 'permission_request',
      requestId: 'ask',
      toolCallId: 'read',
      title: 'Inspect',
      kind: 'read',
      options: []
    })
    expect(
      db.listTurns('s1', 'primary')[0]?.parts.some((p) => p.type === 'permission_request')
    ).toEqual(false)
    decision.resolve()
    expect((await reload.next()).value).toEqual({
      type: 'permission_result',
      requestId: 'ask',
      outcome: 'Deny'
    })
    const next = chats.history(streamId)
    const replay = await next.next()
    if (replay.value?.type !== 'history') {
      throw new Error('Missing updated history')
    }
    expect(replay.value.turns[0]?.parts[0]).toEqual({
      type: 'permission_result',
      requestId: 'ask',
      outcome: 'Deny'
    })
    gate.resolve()
    await Array.fromAsync(next)
    const [saved] = db.listTurns('s1', 'primary')
    expect(saved.phase).toEqual('error')
    expect(saved.errorMessage).toEqual('Connection closed')
    expect(saved.parts).toEqual([
      { type: 'permission_result', requestId: 'ask', outcome: 'Deny' },
      { type: 'text', text: 'partial' }
    ])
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

test('loads unversioned replies in their original order without stale requests', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-chat-'))
  const path = join(dir, 'workspace.sqlite')
  try {
    setup(path).close()
    const connection = openDatabase(path)
    const common = { sessionId: 's1', panelId: 'primary', createdAtMs: 1 }
    const tool = { toolCallId: 'b', title: 'build', kind: 'execute', status: 'completed' }
    const content = JSON.stringify({
      phase: 'done',
      providerId: 'codex',
      statusPhase: 'completed',
      stopReason: 'end_turn',
      errorMessage: null,
      thought: 'Plan',
      text: '**Done**',
      toolCalls: [tool],
      pendingPermission: null
    })
    connection.db
      .insert(sessionMessages)
      .values([
        { ...common, id: 'old', role: 'user', content: 'Try' },
        { ...common, id: 'old:assistant', role: 'assistant', content }
      ])
      .run()
    connection.sqlite.close()
    const db = createWorkspaceDb(path)
    try {
      expect(db.listTurns('s1', 'primary')[0].parts).toEqual([
        { type: 'thought', text: 'Plan' },
        { type: 'tool_call', ...tool },
        { type: 'text', text: '**Done**' }
      ])
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
