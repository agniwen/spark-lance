import { SettingsStore } from '../settings/store'
import { expect, test } from 'bun:test'
import { rejects, throws } from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentEventDto } from '../../shared/contract'
import { createWorkspaceDb } from '../db'
import { LEGACY_MODE_ID } from './config-options'
import { AcpManager } from './manager'
import { AcpProviderStore } from './providers'

function setupTitleDb(cwd: string) {
  const db = createWorkspaceDb(':memory:')
  db.saveSession({
    id: 's1',
    projectId: null,
    title: 'New session',
    envMode: 'local',
    envLocked: true,
    cwd,
    worktreePath: null,
    branch: null,
    layoutJson: '{}',
    activePanelId: 'primary'
  })
  return db
}

function createMockAgentScript(
  dir: string,
  recovery: 'resume' | 'load' | 'fallback' | 'missing' | 'titles' | 'none' = 'none',
  extraRoots?: Array<string> | null
): string {
  const sdkPath = join(
    process.cwd(),
    'node_modules',
    '@agentclientprotocol',
    'sdk',
    'dist',
    'v1',
    recovery === 'titles' || extraRoots !== undefined ? 'unstable' : 'stable',
    'acp.js'
  )
  const scriptPath = join(dir, 'mock-acp-agent.mjs')
  const source = `
import { Readable, Writable } from 'node:stream'
import { agent, ndJsonStream, PROTOCOL_VERSION } from ${JSON.stringify(sdkPath)}

const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin)
)

const recovery = ${JSON.stringify(recovery)}
const extraRoots = ${JSON.stringify(extraRoots)}
function checkRoots(ctx) {
  if(extraRoots===undefined)return
  if(JSON.stringify(ctx.params.additionalDirectories ?? null)!==JSON.stringify(extraRoots))
    throw Error('Unexpected workspace roots: '+JSON.stringify(ctx.params))
}
let formSupport = false
let restored = 'new'
let currentModel = 'alpha'
let currentEffort = 'medium'
let currentSpeed = 'false'
let currentMode = 'default'

function buildConfigOptions() {
  const options = [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: currentModel,
      options: [
        { value: 'alpha', name: 'Alpha' },
        { value: 'beta', name: 'Beta' }
      ]
    },
    {
      id: 'reasoning_effort',
      name: 'Reasoning Effort',
      category: 'thought_level',
      type: 'select',
      currentValue: currentEffort,
      options:
        currentModel === 'beta'
          ? [
              { value: 'medium', name: 'Medium' },
              { value: 'high', name: 'High' },
              { value: 'xhigh', name: 'Extra High' }
            ]
          : [
              { value: 'low', name: 'Low' },
              { value: 'medium', name: 'Medium' },
              { value: 'high', name: 'High' }
            ]
    }
  ]
  if (currentModel === 'beta') {
    options.push({
      id: 'fast',
      name: 'Speed',
      category: 'speed',
      type: 'select',
      currentValue: currentSpeed,
      options: [
        { value: 'false', name: 'Standard' },
        { value: 'true', name: 'Fast' }
      ]
    })
  }
  return options
}

const app = agent({ name: 'mock-acp-agent' })
  .onRequest('initialize', (ctx) => {
    formSupport = !!ctx.params.clientCapabilities?.elicitation?.form
    return {
      protocolVersion: Math.min(ctx.params.protocolVersion, PROTOCOL_VERSION),
      agentInfo: { name: 'MockAgent', version: '0.9.0' },
      _meta: recovery === 'none' ? { steering: { supported: true } } : {},
      agentCapabilities: {
        loadSession: recovery !== 'none',
        sessionCapabilities: {
          ...(extraRoots ? {additionalDirectories:{}} : {}),
          ...(recovery === 'titles' ? {title:{},list:{}} : recovery === 'resume' || recovery === 'fallback' ? {resume: {}} : {})
        }
      }
    }
  })
  .onRequest('session/new', (ctx) => { checkRoots(ctx);return {
    sessionId: 'mock-session-1',
    ...(recovery === 'load' ? {modes:{
      currentModeId:currentMode,
      availableModes:[{id:'default',name:'Default'},{id:'plan',name:'Plan'}]
    }} : {}),
    configOptions: buildConfigOptions()
  }})
  .onRequest('session/set_mode', (ctx) => {
    currentMode = ctx.params.modeId
    return {}
  })
  .onRequest('session/list', (ctx) => ctx.params.cursor
    ? {sessions:[{sessionId:'mock-session-1',cwd:ctx.params.cwd,title:'Saved by the harness'}]}
    : {sessions:[{sessionId:'other',cwd:ctx.params.cwd,title:'Not ours'}],nextCursor:'next'})
  .onRequest('session/resume', (ctx) => {
    checkRoots(ctx)
    if (recovery === 'fallback') throw new Error('Resume unavailable')
    restored = 'resume-' + ctx.params.sessionId
    return {}
  })
  .onRequest('session/load', async (ctx) => {
    checkRoots(ctx)
    if (recovery === 'missing') throw new Error('Session not found')
    restored = 'load-' + ctx.params.sessionId
    if (recovery === 'titles') {
      await ctx.client.notify('session/update', {sessionId:ctx.params.sessionId,update:{sessionUpdate:'session_info_update',title:'Restored'}})
    }
    await ctx.client.notify('session/update', {
      sessionId: ctx.params.sessionId,
      update: {sessionUpdate: 'agent_message_chunk',content:{ type: 'text',text: 'replayed' }}
    })
    return {configOptions: buildConfigOptions()}
  })
  .onRequest('session/set_config_option', (ctx) => {
    if (ctx.params.configId === 'model' && typeof ctx.params.value === 'string') {
      currentModel = ctx.params.value
    } else if (ctx.params.configId === 'reasoning_effort' && typeof ctx.params.value === 'string') {
      currentEffort = ctx.params.value
    } else if (ctx.params.configId === 'fast' && typeof ctx.params.value === 'string') {
      currentSpeed = ctx.params.value
    }
    return { configOptions: buildConfigOptions() }
  })
  .onRequest('_session/steering', {parse: params => params}, ({ params }) => {
    if (params.sessionId !== 'mock-session-1' || params._meta.steering.idleBehavior !== 'promptRequired') throw Error('Bad steer')
    const text = params.prompt[0].text
    if (text === 'late') return {outcome:'promptRequired',reason:'noRunningTurn'}
    if (text === 'fail') throw Error('Agent rejected steering')
    return {outcome:'injected'}
  })
  .onRequest('session/prompt', async (ctx) => {
    if (recovery === 'titles') {
      const title = ctx.params.prompt[0]?.text
      await ctx.client.notify('session/update', {sessionId:'wrong',update:{sessionUpdate:'session_info_update',title:'Not ours'}})
      const sendTitle = () => ctx.client.notify('session/update', {sessionId:ctx.params.sessionId,update:{sessionUpdate:'session_info_update',title}})
      if (title === 'Side only') await sendTitle()
      if (title === 'Automatic') setTimeout(sendTitle, 30)
    }
    if (recovery !== 'none') {
      await ctx.client.notify('session/update', {
        sessionId: ctx.params.sessionId,
        update: {sessionUpdate: 'agent_message_chunk',content:{ type: 'text',text: restored }}
      })
      return {stopReason:'end_turn'}
    }
    const promptText = ctx.params.prompt[0]?.type === 'text' ? ctx.params.prompt[0].text : ''
    if (promptText === 'ask') {
      if (!formSupport) throw Error('Form elicitation was not negotiated')
      const sessionId = ctx.params.sessionId
      const response = await ctx.client.request('elicitation/create', {
        mode:'form', sessionId, message:'Pick a branch',
        requestedSchema:{type:'object', required:['branch'], properties:{
          branch:{type:'string', enum:['main','develop']}
        }}
      })
      await ctx.client.notify('session/update', {
        sessionId,
        update:{sessionUpdate:'agent_message_chunk', content:{type:'text', text:JSON.stringify(response)}}
      })
      return {stopReason:'end_turn'}
    }
    await ctx.client.notify('session/update', {
      sessionId: ctx.params.sessionId,
      update: {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Planning step' }
      }
    })
    await ctx.client.notify('session/update', {
      sessionId: ctx.params.sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'tool-1',
        title: 'Read README.md',
        kind: 'read',
        status: 'in_progress'
      }
    })
    const perm = await ctx.client.request('session/request_permission', {
      sessionId: ctx.params.sessionId,
      toolCall: { toolCallId: 'tool-1', title: 'Read README.md', kind: 'read' },
      options: [
        { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
      ]
    })
    const decision = perm.outcome.outcome === 'selected' ? perm.outcome.optionId : 'cancelled'
    await ctx.client.notify('session/update', {
      sessionId: ctx.params.sessionId,
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-1',
        status: 'completed'
      }
    })
    await ctx.client.notify('session/update', {
      sessionId: ctx.params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: \`Echo(\${decision},\${currentModel},\${currentEffort},\${currentSpeed}): \${promptText}\`
        }
      }
    })
    return { stopReason: 'end_turn' }
  })

if (recovery === 'titles') {
  app.onRequest('session/set_title', async (ctx) => {
    if (ctx.params.sessionId !== 'mock-session-1' || ctx.params.title === 'reject') throw Error('Rename failed')
    await ctx.client.notify('session/update', {sessionId:ctx.params.sessionId,update:{sessionUpdate:'session_info_update',title:'Stale notification'}})
    return {title:ctx.params.title.toUpperCase()}
  })
}
app.connect(stream)
`
  writeFileSync(scriptPath, source, 'utf8')
  return scriptPath
}

test('AcpManager probes, syncs configOptions, streams thought/tool/permission/text, and disposes cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-acp-mgr-'))
  try {
    const scriptPath = createMockAgentScript(dir)
    const nodeBin = process.execPath

    const store = new AcpProviderStore(openSettings(dir), {
      resolveBinary: (cmd) => (cmd === nodeBin ? nodeBin : null),
      readVersion: () => Promise.resolve('mock 0.9.0')
    })

    await store.addProvider('codex')
    await store.updateProviderConfig({
      id: 'codex',
      enabled: true,
      customCommand: nodeBin,
      customArgs: [scriptPath]
    })
    store.setDefaultProvider('codex')

    const manager = new AcpManager(store)
    try {
      const probe = await manager.probeProvider('codex')
      expect(probe).toEqual({
        ok: true,
        agentName: 'MockAgent',
        agentVersion: '0.9.0',
        protocolVersion: 1,
        error: null
      })

      const initialConfig = await manager.getProviderConfig('codex')
      expect(
        initialConfig.map((opt) => ({ id: opt.id, kind: opt.kind, value: opt.currentValue }))
      ).toEqual([
        { id: 'model', kind: 'model', value: 'alpha' },
        { id: 'reasoning_effort', kind: 'thought_level', value: 'medium' }
      ])

      const afterModelSwitch = await manager.setProviderConfigOption({
        id: 'codex',
        configId: 'model',
        value: 'beta'
      })
      expect(
        afterModelSwitch.map((opt) => ({ id: opt.id, kind: opt.kind, value: opt.currentValue }))
      ).toEqual([
        { id: 'model', kind: 'model', value: 'beta' },
        { id: 'reasoning_effort', kind: 'thought_level', value: 'medium' },
        { id: 'fast', kind: 'speed', value: 'false' }
      ])

      await manager.setProviderConfigOption({
        id: 'codex',
        configId: 'reasoning_effort',
        value: 'xhigh'
      })
      await manager.setProviderConfigOption({
        id: 'codex',
        configId: 'fast',
        value: 'true'
      })

      const events: Array<AgentEventDto> = []
      let seenRequestId = ''
      for await (const event of manager.stream({
        streamId: 'test-stream',
        prompt: 'hello acp',
        cwd: dir,
        providerId: 'codex'
      })) {
        events.push(event)
        if (event.type === 'permission_request') {
          seenRequestId = event.requestId
          expect(manager.respondPermission(seenRequestId, 'not-offered')).toEqual(false)
          throws(() => manager.prepareBridgeRemoval('codex'), /finish its current request/)
          expect(manager.respondPermission(event.requestId, 'allow')).toEqual(true)
        }
      }

      expect(seenRequestId.length > 0).toEqual(true)
      expect(events).toEqual([
        { type: 'status', phase: 'connecting', stopReason: null },
        { type: 'status', phase: 'ready', stopReason: null },
        { type: 'thought', text: 'Planning step' },
        {
          type: 'tool_call',
          toolCallId: 'tool-1',
          title: 'Read README.md',
          kind: 'read',
          status: 'in_progress'
        },
        {
          type: 'permission_request',
          source: 'Codex',
          cwd: dir,
          requestId: seenRequestId,
          toolCallId: 'tool-1',
          title: 'Read README.md',
          kind: 'read',
          options: [
            { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
            { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
          ]
        },
        { type: 'permission_result', requestId: seenRequestId, outcome: 'Allow' },
        {
          type: 'tool_call',
          toolCallId: 'tool-1',
          title: 'Read README.md',
          kind: 'read',
          status: 'completed'
        },
        { type: 'text', text: 'Echo(allow,beta,xhigh,true): hello acp' },
        { type: 'status', phase: 'completed', stopReason: 'end_turn' }
      ])
    } finally {
      manager.disposeAll()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('steering stays inside one live prompt and idle or failed steers are never echoed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-steer-'))
  const store = new AcpProviderStore(openSettings(dir), {
    resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
    readVersion: () => Promise.resolve('mock 0.9.0')
  })
  const manager = new AcpManager(store)
  try {
    await store.addProvider('codex')
    await store.updateProviderConfig({
      id: 'codex',
      enabled: true,
      customCommand: process.execPath,
      customArgs: [createMockAgentScript(dir)]
    })
    const active = { streamId: 'session-s1:primary', turnId: 'current' }
    const events: Array<AgentEventDto> = []
    for await (const event of manager.stream({
      ...active,
      prompt: 'first',
      cwd: dir,
      providerId: 'codex'
    })) {
      events.push(event)
      if (event.type === 'permission_request') {
        expect(await manager.steer({ ...active, prompt: 'x', turnId: 'old' })).toEqual('idle')
        expect(
          await manager.steer({ ...active, prompt: 'x', streamId: 'session-s1:side' })
        ).toEqual('idle')
        expect(
          await Promise.all(
            ['note', 'update', 'fail', 'late'].map((prompt) => manager.steer({ ...active, prompt }))
          )
        ).toEqual(['injected', 'injected', 'failed', 'idle'])
        manager.respondPermission(event.requestId, 'allow')
      }
    }
    expect(events.filter((event) => event.type === 'steer')).toEqual([
      { type: 'steer', text: 'note' },
      { type: 'steer', text: 'update' }
    ])
    expect(events.at(-1)).toEqual({ type: 'status', phase: 'completed', stopReason: 'end_turn' })
    expect(await manager.steer({ ...active, prompt: 'late' })).toEqual('idle')
  } finally {
    manager.disposeAll()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('form answers are scoped to the original panel and sent to the agent once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-questions-'))
  const store = new AcpProviderStore(openSettings(dir), {
    resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
    readVersion: () => Promise.resolve('mock 0.9.0')
  })
  const manager = new AcpManager(store)
  try {
    await store.addProvider('codex')
    await store.updateProviderConfig({
      id: 'codex',
      enabled: true,
      customCommand: process.execPath,
      customArgs: [createMockAgentScript(dir)]
    })
    const streamId = 'session-s1:side-chat'
    const result: Array<string> = []
    for await (const event of manager.stream({
      streamId,
      prompt: 'ask',
      providerId: 'codex',
      cwd: dir
    })) {
      if (event.type === 'question_request') {
        const answer = [{ choices: [1], text: '' }]
        expect(manager.respondQuestion('session-s1:primary', event.requestId, answer)).toEqual(
          false
        )
        expect(
          manager.respondQuestion(streamId, event.requestId, [{ choices: [], text: 'other' }])
        ).toEqual(false)
        expect(manager.respondQuestion(streamId, event.requestId, answer)).toEqual(true)
        expect(manager.respondQuestion(streamId, event.requestId, answer)).toEqual(false)
      }
      if (event.type === 'question_result') {
        result.push(event.outcome)
      }
      if (event.type === 'text') {
        result.push(event.text)
      }
    }
    expect(result).toEqual([
      'answered',
      JSON.stringify({ action: 'accept', content: { branch: 'develop' } })
    ])
  } finally {
    manager.disposeAll()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reconnects the saved ACP session by capability without duplicating replayed messages', async () => {
  for (const mode of ['resume', 'load', 'fallback', 'missing'] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'spark-lance-reconnect-'))
    const db = setupTitleDb(dir)
    try {
      const store = new AcpProviderStore(openSettings(dir), {
        resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
        readVersion: () => Promise.resolve('mock 0.9.0')
      })
      await store.addProvider('codex')
      await store.updateProviderConfig({
        id: 'codex',
        enabled: true,
        customCommand: process.execPath,
        customArgs: [createMockAgentScript(dir, mode)]
      })
      const savedId = () => db.getPrimaryAgentSession('s1')?.acpSessionId
      const send = async (): Promise<string> => {
        const manager = new AcpManager(store, db)
        try {
          let text = ''
          for await (const event of manager.stream({
            streamId: 'session-s1:primary',
            prompt: 'hello',
            cwd: dir,
            providerId: 'codex'
          })) {
            if (event.type === 'text') {
              text += event.text
            }
          }
          return text
        } finally {
          manager.disposeAll()
        }
      }
      expect(await send()).toEqual('new')
      expect(savedId()).toEqual('mock-session-1')
      if (mode === 'missing') {
        await rejects(send(), /Could not restore the agent session/)
        expect(savedId()).toEqual('mock-session-1')
        continue
      }
      expect(await send()).toEqual(
        mode === 'resume' ? 'resume-mock-session-1' : 'load-mock-session-1'
      )
      if (mode === 'resume') {
        const manager = new AcpManager(store, db)
        db.renameSession('s1', 'Local only')
        expect(await manager.syncSessionTitle('s1')).toEqual('unsupported')
        expect(db.listSessions(false)[0].title).toEqual('Local only')
        manager.disposeAll()
      }
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('primary titles survive the end of a turn, restore and explicit online and offline renames', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-lance-titles-'))
  const db = setupTitleDb(dir)
  const store = new AcpProviderStore(openSettings(dir), {
    resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
    readVersion: () => Promise.resolve('mock')
  })
  const manager = new AcpManager(store, db)
  const streamId = 'session-s1:primary'
  const send = (prompt: string, panel = streamId) =>
    Array.fromAsync(manager.stream({ streamId: panel, prompt, cwd: dir, providerId: 'codex' }))
  const title = () => db.listSessions(false)[0].title
  const signal = AbortSignal.timeout(4000)
  const changes = db.titleChanges(signal)
  try {
    await store.addProvider('codex')
    await store.updateProviderConfig({
      id: 'codex',
      enabled: true,
      customCommand: process.execPath,
      customArgs: [createMockAgentScript(dir, 'titles')]
    })
    const listed = changes.next()
    db.saveAgentSessionId({ streamId, providerId: 'codex', cwd: dir }, 'mock-session-1')
    await manager.getProviderConfig('codex', streamId)
    expect((await listed).value).toEqual('s1')
    expect(title()).toEqual('Saved by the harness')
    await send('no title')
    expect(title()).toEqual('Restored')
    expect((await changes.next()).value).toEqual('s1')
    await send('Side only', 'session-s1:side')
    expect(title()).toEqual('Restored')
    await send('Automatic')
    expect((await changes.next()).value).toEqual('s1')
    expect(title()).toEqual('Automatic')
    db.renameSession('s1', 'custom')
    expect(await manager.syncSessionTitle('s1')).toEqual('synced')
    expect(title()).toEqual('CUSTOM')
    manager.dispose(streamId)
    db.renameSession('s1', 'offline')
    expect(await manager.syncSessionTitle('s1')).toEqual('synced')
    expect(title()).toEqual('OFFLINE')
    db.renameSession('s1', 'reject')
    expect(await manager.syncSessionTitle('s1')).toEqual('failed')
    expect(title()).toEqual('reject')
  } finally {
    manager.disposeAll()
    await changes.return(undefined)
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

function openSettings(root: string) {
  const settings = new SettingsStore(root, root)
  settings.initialize()
  return settings
}

test('draft mode stays in its panel across model changes and defaults do not overwrite a loaded session', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'spark-config-'))
  const db = setupTitleDb(dir)
  const store = new AcpProviderStore(openSettings(dir), {
    resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
    readVersion: async () => 'fixture'
  })
  const manager = new AcpManager(store, db)
  try {
    const id = 'codex'
    const streamId = 'session-s1:primary'
    await store.addProvider(id)
    await store.updateProviderConfig({
      id,
      enabled: true,
      customCommand: process.execPath,
      customArgs: [createMockAgentScript(dir, 'load')]
    })
    await manager.setProviderConfigOption({ id, streamId, configId: LEGACY_MODE_ID, value: 'plan' })
    const draft = await manager.setProviderConfigOption({
      id,
      streamId,
      configId: 'model',
      value: 'beta'
    })
    expect(draft.find((o) => o.kind === 'mode')?.currentValue).toEqual('plan')
    const other = await manager.getProviderConfig(id, 'session-s1:side')
    expect(other.find((o) => o.kind === 'mode')?.currentValue).toEqual('default')

    const send = async () => {
      await Array.fromAsync(manager.stream({ streamId, prompt: 'test', cwd: dir, providerId: id }))
      return manager.getProviderConfig(id, streamId)
    }
    const first = await send()
    expect(first.find((o) => o.kind === 'mode')?.currentValue).toEqual('plan')
    expect(first.find((o) => o.kind === 'model')?.currentValue).toEqual('beta')
    manager.dispose(streamId)
    const restored = await send()
    expect(restored.find((o) => o.kind === 'model')?.currentValue).toEqual('alpha')
  } finally {
    manager.disposeAll()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('six-provider ACP replay negotiates project roots on new, resume and load', async () => {
  const providers = ['codex', 'antigravity', 'claude', 'grok', 'pi', 'opencode'] as const
  for (const [index, id] of providers.entries()) {
    const dir = mkdtempSync(join(tmpdir(), 'spark-roots-'))
    const db = setupTitleDb(dir)
    const settings = openSettings(dir)
    const store = new AcpProviderStore(settings, {
      resolveBinary: (cmd) => (cmd === process.execPath ? cmd : null),
      readVersion: async () => 'fixture'
    })
    const manager = new AcpManager(store, db)
    try {
      const roots = [dir, join(dir, 'shared'), join(dir, 'ui')]
      const project = db.createProject({ name: 'multi', roots: [...roots, roots[1]] })
      db.saveSession({ ...db.listSessions(false)[0], projectId: project.id })
      const mode = index % 2 ? 'resume' : 'load'
      // Capability is a fixture parameter, not a claim about a particular CLI version.
      const expected = index % 3 ? roots.slice(1) : null
      await store.addProvider(id)
      await store.updateProviderConfig({
        id,
        enabled: true,
        customCommand: process.execPath,
        customArgs: [createMockAgentScript(dir, mode, expected)]
      })
      const input = { streamId: 'session-s1:primary', prompt: 'test', cwd: dir, providerId: id }
      for (const stage of ['new', mode + '-mock-session-1']) {
        let result = ''
        for await (const event of manager.stream(input)) {
          if (event.type === 'text') {
            result += event.text
          }
        }
        expect(result).toEqual(stage)
        manager.dispose(input.streamId)
      }
      db.saveSession({ ...db.listSessions(false)[0], envMode: 'worktree', worktreePath: dir })
      expect(db.sessionRoots('s1')).toEqual([])
    } finally {
      manager.disposeAll()
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
})
