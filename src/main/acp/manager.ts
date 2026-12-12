import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, resolve } from 'node:path'
import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk/unstable'
import type {
  ClientConnection,
  InitializeResponse,
  NewSessionRequest,
  PromptResponse,
  ClientContext,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionId,
  SessionNotification
} from '@agentclientprotocol/sdk/unstable'
import type {
  AcpConfigOptionDto,
  AcpProbeResultDto,
  AcpProviderAuthMethod,
  AcpProviderAuthStatus,
  AcpProviderId,
  AgentAnswerDto,
  AgentEventDto
} from '../../shared/contract'
import { PROVIDER_ORDER } from './providers'
import type { AcpLaunchSpec, AcpProviderStore } from './providers'
import { permissionDetails, toolDetails } from './chat-content'
import { TurnQuestions } from './questions'
import { AsyncEventQueue } from './async-event-queue'
import {
  configOptionRequest,
  normalizeConfigOptions,
  refreshSessionOptions,
  sessionOptions,
  LEGACY_MODE_ID,
  replaceLegacyMode
} from './config-options'
import { panelStreamId, parsePanelStreamId, PRIMARY_PANEL_ID } from '../../shared/agent-turn'
import type { AgentSessionRepo } from '../db/messages'
import type { SessionRepo } from '../db/sessions'
import type { TerminalManager } from '../pty'

const PROBE_TIMEOUT_MS = 45_000
const INIT_TIMEOUT_MS = 60_000
const MAX_STDERR_CHARS = 8192

interface PendingPermission {
  readonly streamId: string
  readonly options: ReadonlySet<string>
  readonly resolve: (response: RequestPermissionResponse) => void
}

type TitleSync = 'synced' | 'deferred' | 'unsupported' | 'failed'

type SteeringResult = 'injected' | 'unsupported' | 'idle' | 'failed'

interface LiveAcpSession {
  readonly canSteer: boolean
  steer?: (turnId: string, prompt: string) => Promise<SteeringResult>
  readonly canSetTitle: boolean
  readonly streamId: string
  readonly providerId: AcpProviderId
  readonly cwd: string
  readonly extraRoots: Array<string>
  readonly child: ChildProcessWithoutNullStreams
  readonly connection: ClientConnection
  readonly agent: ClientContext
  readonly acpSessionId: SessionId
  readonly stderrLines: Array<string>
  readonly redact?: (message: string) => string
  readonly toolCalls: Map<string, { title: string; kind: string; status: string }>
  configOptions: Array<SessionConfigOption>
  questions: TurnQuestions | null
  activeQueue: AsyncEventQueue<AgentEventDto> | null
  activeTurnAbort: AbortController | null
  disposed: boolean
}

interface ConfigSession {
  readonly canListSessions: boolean
  readonly redact?: (message: string) => string
  readonly providerId: AcpProviderId
  readonly child: ChildProcessWithoutNullStreams
  readonly connection: ClientConnection
  readonly agent: ClientContext
  readonly acpSessionId: SessionId
  configOptions: Array<SessionConfigOption>
  disposed: boolean
}

type SavedConfigValue = Pick<AcpConfigOptionDto, 'kind' | 'currentValue'>

function primarySessionId(streamId: string) {
  if (!streamId.startsWith('session-') || !streamId.endsWith(':' + PRIMARY_PANEL_ID)) {
    return
  }
  const { sessionId, panelId } = parsePanelStreamId(streamId)
  return panelId === PRIMARY_PANEL_ID ? sessionId : undefined
}

async function promptWithSteering(
  session: LiveAcpSession,
  activeId: string | undefined,
  text: string,
  signal: AbortSignal,
  queue: AsyncEventQueue<AgentEventDto>
): Promise<PromptResponse> {
  // Stop accepting steers when the prompt settles, but publish any in-flight acknowledgement before closing.
  let pending = Promise.resolve()
  const steer = (turnId: string, message: string): Promise<SteeringResult> => {
    const injected = pending.then(async (): Promise<SteeringResult> => {
      if (turnId !== activeId || session.steer !== steer || signal.aborted) {
        return 'idle'
      }
      try {
        const result = await session.agent.request<{ outcome: string }>(
          '_session/steering',
          {
            sessionId: session.acpSessionId,
            prompt: [{ type: 'text', text: message }],
            _meta: { steering: { idleBehavior: 'promptRequired' } }
          },
          {
            cancellationSignal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
            stopWaitingOnCancel: true
          }
        )
        if (result.outcome === 'promptRequired') {
          return 'idle'
        }
        if (result.outcome !== 'injected' && result.outcome !== 'startedNewTurn') {
          return 'failed'
        }
        queue.push({ type: 'steer', text: message })
        return 'injected'
      } catch {
        // A lost acknowledgement doesn't mean the agent rejected the input.
        return 'failed'
      }
    })
    pending = injected.then(() => {})
    return injected
  }
  session.steer = steer
  try {
    return await session.agent.request(
      'session/prompt',
      { sessionId: session.acpSessionId, prompt: [{ type: 'text', text }] },
      { cancellationSignal: signal, stopWaitingOnCancel: true }
    )
  } finally {
    if (session.steer === steer) {
      session.steer = undefined
    }
    await pending
  }
}

function readErrorMessage(error: unknown, stderrTail?: string): string {
  const base =
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error)
  const tail = stderrTail?.trim()
  if (tail && tail.length > 0 && !base.includes(tail)) {
    return `${base} (${tail})`
  }
  return base
}

interface SubprocessTransport {
  readonly child: ChildProcessWithoutNullStreams
  readonly stream: ReturnType<typeof ndJsonStream>
  readonly stderrLines: Array<string>
}

function createSubprocessTransport(spec: AcpLaunchSpec, cwd: string): SubprocessTransport {
  const child = spawn(spec.command, [...spec.args], {
    cwd,
    env: spec.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })

  // Prevent unhandled EPIPE errors if the child exits while writing.
  child.stdin.on('error', () => {})

  const stderrLines: Array<string> = []
  let stderrCharCount = 0
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderrLines.push(chunk)
    stderrCharCount += chunk.length
    while (stderrCharCount > MAX_STDERR_CHARS && stderrLines.length > 1) {
      const removed = stderrLines.shift()
      stderrCharCount -= removed?.length ?? 0
    }
  })

  const output = new WritableStream<Uint8Array>({
    write(chunk) {
      return new Promise<void>((resolve, reject) => {
        if (child.stdin.destroyed || child.stdin.writableEnded) {
          resolve()
          return
        }
        const ok = child.stdin.write(chunk, (err) => {
          if (err) {
            reject(err)
          }
        })
        if (ok) {
          resolve()
        } else {
          child.stdin.once('drain', () => resolve())
        }
      })
    },
    close() {
      child.stdin.end()
    },
    abort() {
      child.stdin.destroy()
    }
  })

  let inputClosed = false
  const input = new ReadableStream<Uint8Array>({
    start(controller) {
      const safeClose = (): void => {
        if (!inputClosed) {
          inputClosed = true
          try {
            controller.close()
          } catch {
            // Stream already closed/errored.
          }
        }
      }
      child.stdout.on('data', (chunk: Buffer | string) => {
        if (inputClosed) {
          return
        }
        const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
        try {
          controller.enqueue(new Uint8Array(bytes))
        } catch {
          inputClosed = true
        }
      })
      child.stdout.once('end', safeClose)
      child.stdout.once('close', safeClose)
      child.stdout.once('error', (err) => {
        if (!inputClosed) {
          inputClosed = true
          try {
            controller.error(err)
          } catch {
            // Ignore closed stream.
          }
        }
      })
    },
    cancel() {
      inputClosed = true
      child.stdout.destroy()
    }
  })

  return {
    child,
    stream: ndJsonStream(output, input),
    stderrLines
  }
}

function terminateChild(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    return
  }
  try {
    child.kill('SIGTERM')
  } catch {
    return
  }
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill('SIGKILL')
      } catch {
        // Ignore already-exited process.
      }
    }
  }, 1500)
  timer.unref()
}

function readTextFileSlice(filePath: string, line?: number | null, limit?: number | null): string {
  const raw = readFileSync(filePath, 'utf8')
  if (line === undefined || line === null) {
    return raw
  }
  const lines = raw.split('\n')
  const startIndex = Math.max(0, line - 1)
  const endIndex =
    limit !== undefined && limit !== null && limit > 0 ? startIndex + limit : lines.length
  return lines.slice(startIndex, endIndex).join('\n')
}

export class AcpManager {
  private readonly store: AcpProviderStore
  private readonly sessions = new Map<string, LiveAcpSession>()
  private readonly configSessions = new Map<AcpProviderId, ConfigSession>()
  private readonly configInflight = new Map<AcpProviderId, Promise<ConfigSession | null>>()
  private readonly configGenerations = new Map<AcpProviderId, number>()
  private readonly pendingConfig = new Map<string, Map<string, SavedConfigValue>>()
  private readonly selectedConfigValues = new Map<AcpProviderId, Map<string, SavedConfigValue>>()
  private readonly pendingPermissions = new Map<string, PendingPermission>()

  constructor(
    store: AcpProviderStore,
    private readonly bindings?: AgentSessionRepo &
      Pick<
        SessionRepo,
        'suggestTitle' | 'needsAgentTitle' | 'pendingTitle' | 'finishRename' | 'sessionRoots'
      >
  ) {
    this.store = store
  }

  private async withProviderHandshake<T>(
    id: AcpProviderId,
    run: (
      agent: ClientContext,
      response: InitializeResponse,
      spec: AcpLaunchSpec
    ) => T | Promise<T>,
    signal?: AbortSignal,
    cwd = tmpdir()
  ): Promise<T> {
    const spec = await this.store.resolveLaunchSpec(id)
    if (!spec) {
      throw new Error('Enable and set up the provider first.')
    }
    signal?.throwIfAborted()

    const { child, stream, stderrLines } = createSubprocessTransport(spec, cwd)
    const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS)
    const startupSignal = signal ? AbortSignal.any([timeout, signal]) : timeout
    let initialized = false
    const exitPromise = new Promise<never>((_resolve, reject) => {
      child.once('error', reject)
      child.once('exit', (code, exitSignal) => {
        reject(
          new Error(`Provider exited (code=${code ?? 'null'}, signal=${exitSignal ?? 'null'})`)
        )
      })
    })
    void exitPromise.catch(() => {})

    const { promise: agentPromise, resolve: resolveAgent } = Promise.withResolvers<ClientContext>()
    const connection = client({ name: 'spark-lance' })
      .onConnect(({ agent }) => resolveAgent(agent))
      .connect(stream)
    try {
      const agent = await Promise.race([agentPromise, exitPromise])
      const response = await Promise.race([
        agent.request(
          'initialize',
          {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: { auth: { terminal: true } },
            clientInfo: { name: 'spark-lance', version: '1.0.0' }
          },
          { cancellationSignal: startupSignal, stopWaitingOnCancel: true }
        ),
        exitPromise
      ])
      initialized = true
      return await Promise.race([run(agent, response, spec), exitPromise])
    } catch (error) {
      const message = readErrorMessage(
        !initialized && timeout.aborted
          ? `ACP startup timed out after ${PROBE_TIMEOUT_MS / 1000}s`
          : error,
        stderrLines.join('')
      )
      throw new Error(spec.redact?.(message) ?? message, { cause: error })
    } finally {
      connection.close()
      terminateChild(child)
    }
  }

  async probeProvider(id: AcpProviderId): Promise<AcpProbeResultDto> {
    try {
      return await this.withProviderHandshake(id, (_agent, response, spec) => ({
        ok: true,
        agentName: response.agentInfo?.name ?? spec.providerName,
        agentVersion: response.agentInfo?.version ?? null,
        protocolVersion: response.protocolVersion,
        error: null
      }))
    } catch (error) {
      return {
        ok: false,
        agentName: null,
        agentVersion: null,
        protocolVersion: null,
        error: readErrorMessage(error)
      }
    }
  }

  async getProviderAuth(
    id: AcpProviderId,
    signal?: AbortSignal
  ): Promise<{
    methods: Array<AcpProviderAuthMethod>
    status: AcpProviderAuthStatus
    error?: string
  }> {
    try {
      return await this.withProviderHandshake(
        id,
        async (agent, response) => {
          const methods = (response.authMethods ?? []).map((method): AcpProviderAuthMethod => ({
            id: method.id,
            name: method.name,
            description: method.description ?? null,
            kind: 'type' in method && method.type === 'terminal' ? 'terminal' : 'agent'
          }))
          let status: AcpProviderAuthStatus = 'unknown'
          if (response.agentCapabilities?.auth?.status) {
            const timeout = AbortSignal.timeout(PROBE_TIMEOUT_MS)
            const { state } = await agent.request(
              'auth/status',
              {},
              {
                cancellationSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
                stopWaitingOnCancel: true
              }
            )
            switch (state) {
              case 'authenticated':
                status = 'signed_in'
                break
              case 'unauthenticated':
                status = 'sign_in_required'
                break
              case 'not_required':
                status = 'not_required'
                break
            }
          }
          return { methods, status }
        },
        signal
      )
    } catch (error) {
      return { methods: [], status: 'unknown', error: readErrorMessage(error) }
    }
  }

  async authenticateProvider(
    id: AcpProviderId,
    methodId: string,
    terminals: TerminalManager,
    signal?: AbortSignal
  ): Promise<{ terminalId?: string; error?: string }> {
    try {
      return await this.withProviderHandshake(
        id,
        async (agent, response, spec) => {
          const method = response.authMethods?.find((candidate) => candidate.id === methodId)
          if (!method) {
            throw new Error('This sign-in method is no longer available.')
          }
          signal?.throwIfAborted()
          if ('type' in method && method.type === 'terminal') {
            const terminalId = `provider-auth:${randomUUID()}`
            terminals.ensure(
              { id: terminalId, cwd: tmpdir(), cols: 80, rows: 24 },
              {
                command: spec.command,
                args: [...spec.args, ...(method.args ?? [])],
                env: { ...spec.env, ...method.env }
              }
            )
            this.invalidateProviderConfig(id)
            return { terminalId }
          }

          const timeout = AbortSignal.timeout(5 * 60_000)
          await agent.request(
            'authenticate',
            { methodId },
            {
              cancellationSignal: signal ? AbortSignal.any([signal, timeout]) : timeout,
              stopWaitingOnCancel: true
            }
          )
          this.invalidateProviderConfig(id)
          return {}
        },
        signal
      )
    } catch (error) {
      return { error: readErrorMessage(error) }
    }
  }

  // Serialize edits per workspace session, including renames made while its agent is closed.
  private readonly titleWrites = new Map<string, Promise<TitleSync>>()

  async syncSessionTitle(id: string): Promise<TitleSync> {
    const previous = this.titleWrites.get(id)
    const next = Promise.resolve(previous).then(() => this.writeSessionTitle(id))
    this.titleWrites.set(id, next)
    try {
      return await next
    } finally {
      if (this.titleWrites.get(id) === next) {
        this.titleWrites.delete(id)
      }
    }
  }

  private async writeSessionTitle(id: string): Promise<TitleSync> {
    const db = this.bindings
    const title = db?.pendingTitle(id)
    if (!db || !title) {
      return 'synced'
    }
    const live = this.sessions.get(panelStreamId(id, PRIMARY_PANEL_ID))
    const target = live ?? db.getPrimaryAgentSession(id)
    if (!target) {
      return 'deferred'
    }

    const write = async (
      agent: ClientContext,
      supported: boolean,
      redact?: (text: string) => string
    ) => {
      if (!supported) {
        return null
      }
      const result = await agent.request(
        'session/set_title',
        { sessionId: target.acpSessionId, title },
        { cancellationSignal: AbortSignal.timeout(10_000), stopWaitingOnCancel: true }
      )
      const stored = result.title.trim()
      if (!stored) {
        throw new Error('Missing stored title')
      }
      return redact?.(stored) ?? stored
    }
    try {
      const stored = live
        ? await write(live.agent, live.canSetTitle, live.redact)
        : await this.withProviderHandshake(
            target.providerId,
            (agent, response, spec) =>
              write(agent, !!response.agentCapabilities?.sessionCapabilities?.title, spec.redact),
            undefined,
            target.cwd
          )
      db.finishRename(id, title, stored ?? title)
      return stored ? 'synced' : 'unsupported'
    } catch {
      // Preserve the local edit without replaying it into an unrelated provider later.
      db.finishRename(id, title, title)
      return 'failed'
    }
  }

  private cancelPermissionsForStream(streamId: string): void {
    for (const [requestId, pending] of this.pendingPermissions) {
      if (pending.streamId === streamId) {
        this.pendingPermissions.delete(requestId)
        pending.resolve({ outcome: { outcome: 'cancelled' } })
      }
    }
  }

  respondQuestion(
    streamId: string,
    requestId: string,
    answers: Array<AgentAnswerDto> | null
  ): boolean {
    return this.sessions.get(streamId)?.questions?.respond(requestId, answers) ?? false
  }

  respondPermission(requestId: string, optionId: string | null): boolean {
    const pending = this.pendingPermissions.get(requestId)
    if (!pending || (optionId !== null && !pending.options.has(optionId))) {
      return false
    }
    this.pendingPermissions.delete(requestId)
    if (optionId === null) {
      pending.resolve({ outcome: { outcome: 'cancelled' } })
    } else {
      pending.resolve({ outcome: { outcome: 'selected', optionId } })
    }
    return true
  }

  async steer(input: {
    streamId: string
    turnId: string
    prompt: string
  }): Promise<SteeringResult> {
    const session = this.sessions.get(input.streamId)
    if (!session?.steer || session.disposed) {
      return 'idle'
    }
    if (!session.canSteer) {
      return 'unsupported'
    }
    return session.steer(input.turnId, input.prompt)
  }

  async cancel(streamId: string): Promise<boolean> {
    const session = this.sessions.get(streamId)
    if (!session || session.disposed) {
      return false
    }
    this.cancelPermissionsForStream(streamId)
    session.activeTurnAbort?.abort()
    try {
      await session.agent.notify('session/cancel', { sessionId: session.acpSessionId })
    } catch {
      // Ignore notification failure if the subprocess has already closed.
    }
    return true
  }

  dispose(streamId: string): boolean {
    for (const id of PROVIDER_ORDER) {
      this.pendingConfig.delete(id + ':' + streamId)
    }
    const session = this.sessions.get(streamId)
    if (!session) {
      return false
    }
    this.sessions.delete(streamId)
    session.disposed = true
    this.cancelPermissionsForStream(streamId)
    session.activeTurnAbort?.abort()
    session.activeQueue?.close()
    session.connection.close()
    terminateChild(session.child)
    return true
  }

  disposeSession(sessionId: string): void {
    const prefix = panelStreamId(sessionId, '')
    for (const key of this.pendingConfig.keys()) {
      if (key.slice(key.indexOf(':') + 1).startsWith(prefix)) {
        this.pendingConfig.delete(key)
      }
    }
    for (const streamId of this.sessions.keys()) {
      if (streamId.startsWith(prefix)) {
        this.dispose(streamId)
      }
    }
  }

  disposeAll(): void {
    this.pendingConfig.clear()
    for (const streamId of this.sessions.keys()) {
      this.dispose(streamId)
    }
    for (const providerId of this.configSessions.keys()) {
      this.disposeConfigSession(providerId)
    }
  }

  invalidateProviderConfig(providerId: AcpProviderId): void {
    this.configGenerations.set(providerId, (this.configGenerations.get(providerId) ?? 0) + 1)
    this.disposeConfigSession(providerId)
  }

  prepareBridgeRemoval(providerId: AcpProviderId): void {
    if (
      this.configInflight.has(providerId) ||
      [...this.sessions.values()].some(
        (session) => session.providerId === providerId && session.activeQueue
      )
    ) {
      throw new Error(
        'Wait for the provider to finish its current request before clearing the bridge.'
      )
    }

    this.disposeConfigSession(providerId)
    for (const [streamId, session] of this.sessions) {
      if (session.providerId === providerId) {
        this.dispose(streamId)
      }
    }
  }

  private disposeConfigSession(providerId: AcpProviderId): void {
    const configSession = this.configSessions.get(providerId)
    if (!configSession) {
      return
    }
    this.configSessions.delete(providerId)
    configSession.disposed = true
    configSession.connection.close()
    terminateChild(configSession.child)
  }

  private async ensureConfigSession(providerId: AcpProviderId): Promise<ConfigSession | null> {
    const existing = this.configSessions.get(providerId)
    if (
      existing &&
      !existing.disposed &&
      existing.child.exitCode === null &&
      existing.child.signalCode === null
    ) {
      return existing
    }
    if (existing) {
      this.disposeConfigSession(providerId)
    }

    const inflight = this.configInflight.get(providerId)
    if (inflight) {
      return inflight
    }

    const generation = this.configGenerations.get(providerId)
    const promise = (async (): Promise<ConfigSession | null> => {
      const spec = await this.store.resolveLaunchSpec(providerId)
      if (!spec) {
        return null
      }
      const { child, stream } = createSubprocessTransport(spec, tmpdir())
      let resolveAgent: ((agent: ClientContext) => void) | null = null
      const agentPromise = new Promise<ClientContext>((resolve) => {
        resolveAgent = resolve
      })

      let configRef: ConfigSession | null = null
      const app = client({ name: 'spark-lance-config' })
        .onConnect((conn) => {
          resolveAgent?.(conn.agent)
        })
        .onNotification('session/update', (ctx) => {
          if (!configRef || ctx.params.sessionId !== configRef.acpSessionId) {
            return
          }
          this.updateSessionOptions(configRef, ctx.params.update)
        })

      const connection = app.connect(stream)

      try {
        const agent = await agentPromise
        const initialized = await agent.request(
          'initialize',
          {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {
              fs: { readTextFile: false, writeTextFile: false },
              terminal: false,
              session: { configOptions: { boolean: {} } }
            },
            clientInfo: { name: 'spark-lance', version: '1.0.0' }
          },
          { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
        )

        const newSession = await agent.request(
          'session/new',
          { cwd: tmpdir(), mcpServers: [] },
          { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
        )

        const configOptions = await this.applySavedConfigOptions(
          agent,
          newSession.sessionId,
          providerId,
          sessionOptions(newSession)
        )
        if (generation !== this.configGenerations.get(providerId)) {
          connection.close()
          terminateChild(child)
          return null
        }

        const created: ConfigSession = {
          canListSessions: !!initialized.agentCapabilities?.sessionCapabilities?.list,
          redact: spec.redact,
          providerId,
          child,
          connection,
          agent,
          acpSessionId: newSession.sessionId,
          configOptions,
          disposed: false
        }
        configRef = created
        child.once('exit', () => {
          if (!created.disposed) {
            created.disposed = true
            this.configSessions.delete(providerId)
          }
        })
        this.configSessions.set(providerId, created)
        return created
      } catch {
        connection.close()
        terminateChild(child)
        return null
      }
    })().finally(() => {
      this.configInflight.delete(providerId)
    })

    this.configInflight.set(providerId, promise)
    return promise
  }

  private async updateSessionConfigOption(
    agent: ClientContext,
    acpSessionId: SessionId,
    providerId: AcpProviderId,
    options: Array<SessionConfigOption>,
    configId: string,
    value: string
  ): Promise<Array<SessionConfigOption>> {
    const option = normalizeConfigOptions(providerId, options).find(({ id }) => id === configId)
    if (!option?.options.some((choice) => choice.value === value)) {
      throw new Error('This setting is unavailable for the current model.')
    }
    if (option.currentValue === value) {
      return options
    }
    if (configId === LEGACY_MODE_ID) {
      await agent.request(
        'session/set_mode',
        { sessionId: acpSessionId, modeId: value },
        {
          cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS),
          stopWaitingOnCancel: true
        }
      )
      return replaceLegacyMode(options, value)
    }
    const request = configOptionRequest(providerId, acpSessionId, options, configId, value)
    if (!request) {
      return options
    }
    const updated = await agent.request('session/set_config_option', request, {
      cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS),
      stopWaitingOnCancel: true
    })
    return refreshSessionOptions(options, updated.configOptions)
  }

  private async applySavedConfigOptions(
    agent: ClientContext,
    acpSessionId: SessionId,
    providerId: AcpProviderId,
    initialOptions: Array<SessionConfigOption>,
    saved = this.selectedConfigValues.get(providerId)
  ): Promise<Array<SessionConfigOption>> {
    if (!saved?.size) {
      return initialOptions
    }

    // Apply the model first so the next changes use that model's available choices.
    const modelId = normalizeConfigOptions(providerId, initialOptions).find(
      ({ kind }) => kind === 'model'
    )?.id
    const orderedSettings = [...saved].sort(
      ([left], [right]) => Number(right === modelId) - Number(left === modelId)
    )

    let options = initialOptions
    for (const [configId, { currentValue }] of orderedSettings) {
      try {
        options = await this.updateSessionConfigOption(
          agent,
          acpSessionId,
          providerId,
          options,
          configId,
          currentValue
        )
      } catch {
        // The current model or account may no longer offer a previously selected value.
      }
    }
    return options
  }

  async getProviderConfig(
    providerId: AcpProviderId,
    streamId?: string
  ): Promise<Array<AcpConfigOptionDto>> {
    if (streamId) {
      const live = this.sessions.get(streamId)
      if (live && !live.disposed && live.providerId === providerId) {
        return normalizeConfigOptions(providerId, live.configOptions)
      }
    }
    const generation = this.configGenerations.get(providerId)
    let configSession = await this.ensureConfigSession(providerId)
    if (generation !== this.configGenerations.get(providerId) || configSession?.disposed) {
      configSession = await this.ensureConfigSession(providerId)
    }
    if (configSession?.canListSessions && streamId && !this.sessions.has(streamId)) {
      // Recover missed titles for saved chats using the existing connection, without replaying turns.
      void this.restoreSessionTitle(configSession, streamId).catch(() => {
        // An unavailable metadata index must not block the composer.
      })
    }
    return this.withPendingConfig(
      normalizeConfigOptions(providerId, configSession?.configOptions ?? []),
      streamId ? this.pendingConfig.get(providerId + ':' + streamId) : undefined
    )
  }

  private withPendingConfig(
    options: Array<AcpConfigOptionDto>,
    pending?: ReadonlyMap<string, SavedConfigValue>
  ) {
    if (!pending) {
      return options
    }
    return options.map((option) => {
      const saved = pending.get(option.id)
      return saved && option.options.some((choice) => choice.value === saved.currentValue)
        ? { ...option, currentValue: saved.currentValue }
        : option
    })
  }

  private async restoreSessionTitle(config: ConfigSession, streamId: string) {
    const id = primarySessionId(streamId)
    if (!id || !this.bindings?.needsAgentTitle(id)) {
      return
    }
    const binding = this.bindings.getPrimaryAgentSession(id)
    if (!binding || binding.providerId !== config.providerId) {
      return
    }
    const signal = AbortSignal.timeout(5000)
    const seen = new Set<string>()
    let cursor: string | undefined
    while (!signal.aborted && !config.disposed && !this.sessions.has(streamId)) {
      const page = await config.agent.request(
        'session/list',
        { cwd: binding.cwd, cursor },
        { cancellationSignal: signal, stopWaitingOnCancel: true }
      )
      const found = page.sessions.find((item) => item.sessionId === binding.acpSessionId)
      if (found) {
        if (found.title && !config.disposed && !this.sessions.has(streamId)) {
          this.bindings.suggestTitle(id, config.redact?.(found.title) ?? found.title, 'list')
        }
        return
      }
      if (!page.nextCursor || seen.has(page.nextCursor)) {
        return
      }
      cursor = page.nextCursor
      seen.add(cursor)
    }
  }

  async setProviderConfigOption(input: {
    readonly id: AcpProviderId
    readonly configId: string
    readonly value: string
    readonly streamId?: string
  }): Promise<Array<AcpConfigOptionDto>> {
    const live = input.streamId ? this.sessions.get(input.streamId) : undefined
    const active =
      live &&
      !live.disposed &&
      live.providerId === input.id &&
      live.child.exitCode === null &&
      live.child.signalCode === null
        ? live
        : await this.ensureConfigSession(input.id)
    if (!active || active.disposed) {
      throw new Error('The provider is not ready to change settings.')
    }

    const modelChanged = normalizeConfigOptions(input.id, active.configOptions).some(
      ({ id, kind }) => kind === 'model' && id === input.configId
    )
    active.configOptions = await this.updateSessionConfigOption(
      active.agent,
      active.acpSessionId,
      input.id,
      active.configOptions,
      input.configId,
      input.value
    )
    const options = normalizeConfigOptions(input.id, active.configOptions)
    const defaults = this.selectedConfigValues.get(input.id) ?? new Map<string, SavedConfigValue>()
    const key = input.streamId ? input.id + ':' + input.streamId : undefined
    const pending =
      key && active !== live
        ? (this.pendingConfig.get(key) ?? new Map<string, SavedConfigValue>())
        : undefined
    if (modelChanged) {
      for (const [id, option] of defaults) {
        if (option.kind === 'speed' || option.kind === 'thought_level') {
          defaults.delete(id)
        }
      }
      for (const [id, option] of pending ?? []) {
        if (option.kind === 'speed' || option.kind === 'thought_level') {
          pending?.delete(id)
        }
      }
    }
    for (const { id, kind, currentValue } of options) {
      if (
        id !== input.configId &&
        !(modelChanged && (kind === 'speed' || kind === 'thought_level'))
      ) {
        continue
      }
      pending?.set(id, { kind, currentValue })
      // Mode and provider-defined switches may grant permissions. Scope these
      // to the panel that selected them, including during session restoration.
      if (id !== LEGACY_MODE_ID && kind !== 'mode' && kind !== 'other') {
        defaults.set(id, { kind, currentValue })
      }
    }
    this.selectedConfigValues.set(input.id, defaults)
    if (key && pending) {
      this.pendingConfig.set(key, pending)
    }
    const changed = options.find((option) => option.id === input.configId)
    if (active === live || changed?.kind === 'mode' || changed?.kind === 'other') {
      this.invalidateProviderConfig(input.id)
    }
    return this.withPendingConfig(options, pending)
  }

  private updateSessionOptions(
    session: ConfigSession | LiveAcpSession,
    update: SessionNotification['update']
  ) {
    if (update.sessionUpdate === 'current_mode_update') {
      session.configOptions = replaceLegacyMode(session.configOptions, update.currentModeId)
    } else if (update.sessionUpdate === 'config_option_update') {
      session.configOptions = refreshSessionOptions(session.configOptions, update.configOptions)
    } else {
      return false
    }
    return true
  }

  private handleSessionNotification(
    session: LiveAcpSession,
    notification: SessionNotification
  ): void {
    if (session.disposed || notification.sessionId !== session.acpSessionId) {
      return
    }
    const { update } = notification
    if (update.sessionUpdate === 'session_info_update') {
      const id = primarySessionId(session.streamId)
      if (id && update.title) {
        this.bindings?.suggestTitle(id, session.redact?.(update.title) ?? update.title, 'agent')
      }
      return
    }
    if (this.updateSessionOptions(session, update)) {
      return
    }
    const queue = session.activeQueue
    if (!queue) {
      return
    }
    const redact = session.redact ?? ((text: string) => text)
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk':
        if (update.content.type === 'text') {
          const chunk: Extract<AgentEventDto, { type: 'text' | 'thought' }> = {
            type: update.sessionUpdate === 'agent_message_chunk' ? 'text' : 'thought',
            text: update.content.text
          }
          if (update.messageId) {
            chunk.messageId = update.messageId
          }
          queue.push(chunk)
        } else if (update.sessionUpdate === 'agent_message_chunk') {
          const item = update.content
          const label =
            item.type === 'resource_link'
              ? item.name
              : item.type === 'resource'
                ? 'Embedded resource'
                : item.type === 'image'
                  ? 'Image'
                  : 'Audio'
          queue.push({ type: 'resource', label: redact(label) })
        }
        break
      case 'plan':
        queue.push({
          type: 'plan',
          entries: update.entries.map(({ content, status }) => ({
            content: redact(content),
            status
          }))
        })
        break
      case 'tool_call':
      case 'tool_call_update': {
        const previous = session.toolCalls.get(update.toolCallId)
        const entry = {
          title: redact(update.title ?? previous?.title ?? update.name ?? 'Tool call'),
          kind: update.kind ?? previous?.kind ?? 'other',
          status: update.status ?? previous?.status ?? 'pending'
        }
        session.toolCalls.set(update.toolCallId, entry)
        queue.push({
          type: 'tool_call',
          toolCallId: update.toolCallId,
          ...entry,
          ...toolDetails(update, redact)
        })
        break
      }
      default:
        break
    }
  }

  private async openAgentSession(
    agent: ClientContext,
    capabilities: InitializeResponse['agentCapabilities'],
    streamId: string,
    providerId: AcpProviderId,
    cwd: string,
    extraRoots: Array<string>
  ) {
    const workspace: NewSessionRequest = {
      cwd,
      mcpServers: [],
      ...(capabilities?.sessionCapabilities?.additionalDirectories &&
        extraRoots.length && { additionalDirectories: extraRoots })
    }
    const key = { streamId, providerId, cwd }
    const sessionId = this.bindings?.getAgentSessionId(key)
    const options = {
      cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS),
      stopWaitingOnCancel: true
    }
    if (sessionId) {
      try {
        if (capabilities?.sessionCapabilities?.resume) {
          try {
            const resumed = await agent.request(
              'session/resume',
              { sessionId, ...workspace },
              options
            )
            return { sessionId, restored: true, configOptions: sessionOptions(resumed) }
          } catch (error) {
            if (!capabilities.loadSession || options.cancellationSignal.aborted) {
              throw error
            }
          }
        }
        if (!capabilities?.loadSession) {
          throw new Error('This agent no longer supports restoring sessions.')
        }
        // The live handler attaches after load, so replay cannot duplicate the local transcript.
        const loaded = await agent.request('session/load', { sessionId, ...workspace }, options)
        return { sessionId, restored: true, configOptions: sessionOptions(loaded) }
      } catch (error) {
        throw new Error(`Could not restore the agent session. ${readErrorMessage(error)}`, {
          cause: error
        })
      }
    }
    const created = await agent.request('session/new', workspace, options)
    return { sessionId: created.sessionId, configOptions: sessionOptions(created), restored: false }
  }

  private async createLiveSession(
    streamId: string,
    spec: AcpLaunchSpec,
    cwd: string,
    extraRoots: Array<string>
  ): Promise<LiveAcpSession> {
    const { child, stream, stderrLines } = createSubprocessTransport(spec, cwd)

    let liveSessionRef: LiveAcpSession | null = null
    const openingTitles = new Map<string, SessionNotification>()
    let resolveAgent: ((agent: ClientContext) => void) | null = null
    const agentPromise = new Promise<ClientContext>((resolve) => {
      resolveAgent = resolve
    })

    const app = client({ name: 'spark-lance' })
      .onConnect((conn) => {
        resolveAgent?.(conn.agent)
      })
      .onNotification('session/update', (ctx) => {
        if (liveSessionRef) {
          this.handleSessionNotification(liveSessionRef, ctx.params)
        } else if (
          ctx.params.update.sessionUpdate === 'session_info_update' &&
          ctx.params.update.title
        ) {
          // A load can publish the title before its response. Ignore replayed messages.
          openingTitles.set(ctx.params.sessionId, ctx.params)
        }
      })
      .onRequest('elicitation/create', (ctx) => {
        if (!liveSessionRef?.questions || liveSessionRef.activeTurnAbort?.signal.aborted) {
          return { action: 'cancel' as const }
        }
        return liveSessionRef.questions.ask(ctx.params, ctx.signal)
      })
      .onRequest('session/request_permission', async (ctx): Promise<RequestPermissionResponse> => {
        const req: RequestPermissionRequest = ctx.params
        const session = liveSessionRef
        if (
          !session ||
          !session.activeQueue ||
          session.disposed ||
          req.sessionId !== session.acpSessionId ||
          ctx.signal.aborted ||
          session.activeTurnAbort?.signal.aborted
        ) {
          return { outcome: { outcome: 'cancelled' } }
        }
        const choice = session.questions?.permissionChoice(req, ctx.signal)
        if (choice) {
          return choice
        }
        const requestId = randomUUID()
        const options = req.options.map((option) => ({
          optionId: option.optionId,
          name: session.redact?.(option.name) ?? option.name,
          kind: option.kind
        }))
        const queue = session.activeQueue
        const redact = session.redact ?? ((value: string) => value)
        queue.push({
          type: 'permission_request',
          toolCallId: req.toolCall.toolCallId,
          source: redact(spec.providerName),
          cwd: redact(cwd),
          ...permissionDetails(req.toolCall, redact),
          requestId,
          title: redact(
            req.toolCall.title ??
              req.toolCall.name ??
              session.toolCalls.get(req.toolCall.toolCallId)?.title ??
              'Permission requested'
          ),
          kind:
            req.toolCall.kind ?? session.toolCalls.get(req.toolCall.toolCallId)?.kind ?? 'other',
          options
        })

        return new Promise<RequestPermissionResponse>((resolve) => {
          const finish = (response: RequestPermissionResponse) => {
            const { outcome } = response
            const option =
              outcome.outcome === 'selected'
                ? options.find((o) => o.optionId === outcome.optionId)
                : undefined
            queue.push({
              type: 'permission_result',
              requestId,
              outcome: option?.name ?? 'Cancelled'
            })
            resolve(response)
          }
          this.pendingPermissions.set(requestId, {
            streamId,
            options: new Set(options.map((option) => option.optionId)),
            resolve: finish
          })
          ctx.signal.addEventListener(
            'abort',
            () => {
              if (this.pendingPermissions.delete(requestId)) {
                finish({ outcome: { outcome: 'cancelled' } })
              }
            },
            { once: true }
          )
        })
      })
      .onRequest('fs/read_text_file', (ctx) => {
        const content = readTextFileSlice(ctx.params.path, ctx.params.line, ctx.params.limit)
        return { content }
      })
      .onRequest('fs/write_text_file', (ctx) => {
        mkdirSync(dirname(ctx.params.path), { recursive: true })
        writeFileSync(ctx.params.path, ctx.params.content, 'utf8')
        return {}
      })

    const connection = app.connect(stream)

    child.once('exit', () => {
      if (liveSessionRef && !liveSessionRef.disposed) {
        liveSessionRef.disposed = true
        this.sessions.delete(streamId)
        this.cancelPermissionsForStream(streamId)
        liveSessionRef.questions?.cancelAll()
        liveSessionRef.activeQueue?.close()
      }
    })

    const agent = await agentPromise

    try {
      const initialized = await agent.request(
        'initialize',
        {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
            elicitation: { form: {} },
            terminal: false,
            session: { configOptions: { boolean: {} } }
          },
          clientInfo: { name: 'spark-lance', version: '1.0.0' }
        },
        { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
      )

      const opened = await this.openAgentSession(
        agent,
        initialized.agentCapabilities,
        streamId,
        spec.providerId,
        cwd,
        extraRoots
      )

      const configKey = spec.providerId + ':' + streamId
      const overrides = new Map(
        opened.restored ? [] : this.selectedConfigValues.get(spec.providerId)
      )
      for (const [id, value] of this.pendingConfig.get(configKey) ?? []) {
        overrides.set(id, value)
      }
      const configOptions = await this.applySavedConfigOptions(
        agent,
        opened.sessionId,
        spec.providerId,
        opened.configOptions,
        overrides
      )
      this.pendingConfig.delete(configKey)

      const capabilities = initialized.agentCapabilities
      if (capabilities?.loadSession || capabilities?.sessionCapabilities?.resume) {
        this.bindings?.saveAgentSessionId(
          { streamId, providerId: spec.providerId, cwd },
          opened.sessionId
        )
      }
      const steering = initialized._meta?.steering
      const session: LiveAcpSession = {
        canSteer:
          !!steering &&
          typeof steering === 'object' &&
          'supported' in steering &&
          steering.supported === true,
        canSetTitle: !!capabilities?.sessionCapabilities?.title,
        streamId,
        providerId: spec.providerId,
        cwd,
        extraRoots,
        child,
        connection,
        agent,
        acpSessionId: opened.sessionId,
        stderrLines,
        redact: spec.redact,
        toolCalls: new Map(),
        configOptions,
        questions: null,
        activeQueue: null,
        activeTurnAbort: null,
        disposed: false
      }
      liveSessionRef = session
      this.sessions.set(streamId, session)
      const openingTitle = openingTitles.get(opened.sessionId)
      openingTitles.clear()
      if (openingTitle) {
        this.handleSessionNotification(session, openingTitle)
      }
      const id = primarySessionId(streamId)
      if (id && this.bindings?.pendingTitle(id)) {
        void this.syncSessionTitle(id)
      }
      return session
    } catch (error) {
      connection.close()
      terminateChild(child)
      const message = readErrorMessage(error, stderrLines.join(''))
      throw new Error(spec.redact?.(message) ?? message, { cause: error })
    }
  }

  async *stream(
    input: {
      readonly streamId: string
      readonly prompt: string
      readonly turnId?: string
      readonly cwd?: string | null
      readonly providerId?: AcpProviderId
    },
    signal?: AbortSignal
  ): AsyncGenerator<AgentEventDto> {
    const spec = await this.store.resolveLaunchSpec(input.providerId)
    if (!spec) {
      throw new Error('NO_ACP_PROVIDER')
    }

    const resolvedCwd = input.cwd && input.cwd.trim().length > 0 ? input.cwd : homedir()

    yield { type: 'status', phase: 'connecting', stopReason: null }

    const roots = this.bindings?.sessionRoots(parsePanelStreamId(input.streamId).sessionId) ?? []
    const extraRoots = [
      ...new Set(roots.filter((path) => isAbsolute(path)).map((path) => resolve(path)))
    ].filter((path) => path !== resolve(resolvedCwd))
    const existing = this.sessions.get(input.streamId)
    let session: LiveAcpSession
    if (
      existing &&
      !existing.disposed &&
      existing.providerId === spec.providerId &&
      existing.cwd === resolvedCwd &&
      existing.extraRoots.length === extraRoots.length &&
      extraRoots.every((path, i) => existing.extraRoots[i] === path) &&
      existing.child.exitCode === null &&
      existing.child.signalCode === null
    ) {
      session = existing
    } else {
      if (existing) {
        this.dispose(input.streamId)
      }
      session = await this.createLiveSession(input.streamId, spec, resolvedCwd, extraRoots)
    }

    if (signal?.aborted) {
      this.dispose(input.streamId)
      return
    }
    yield { type: 'status', phase: 'ready', stopReason: null }

    const queue = new AsyncEventQueue<AgentEventDto>()
    const turnAbort = new AbortController()
    session.toolCalls.clear()
    const questions = new TurnQuestions(
      session.acpSessionId,
      (event) => queue.push(event),
      session.redact,
      session.providerId
    )
    turnAbort.signal.addEventListener('abort', () => questions.cancelAll(), { once: true })
    session.questions = questions
    session.activeQueue = queue
    session.activeTurnAbort = turnAbort

    const onCallerAbort = (): void => {
      turnAbort.abort()
      void this.cancel(input.streamId)
    }
    signal?.addEventListener('abort', onCallerAbort, { once: true })

    const prompt = async () => {
      let text = input.prompt
      while (true) {
        const response = await promptWithSteering(
          session,
          input.turnId,
          text,
          turnAbort.signal,
          queue
        )
        if (response.stopReason !== 'end_turn' || turnAbort.signal.aborted) {
          return response
        }
        const reply = await questions.waitForReply()
        if (turnAbort.signal.aborted) {
          return { stopReason: 'cancelled' }
        }
        if (!reply) {
          return response
        }
        text = reply
      }
    }
    const promptPromise: Promise<
      | { readonly ok: true; readonly stopReason: string }
      | { readonly ok: false; readonly message: string }
    > = prompt()
      .then(
        (response) => {
          queue.push({ type: 'status', phase: 'completed', stopReason: response.stopReason })
          return { ok: true as const, stopReason: response.stopReason }
        },
        (error: unknown) => {
          const message = readErrorMessage(error, session.stderrLines.join(''))
          return { ok: false as const, message: session.redact?.(message) ?? message }
        }
      )
      .finally(() => {
        questions.cancelAll()
        queue.close()
      })

    try {
      while (true) {
        const next = await queue.next()
        if (next.done) {
          break
        }
        yield next.value
      }
      const promptOutcome = await promptPromise
      if (!promptOutcome.ok && !turnAbort.signal.aborted) {
        yield {
          type: 'error',
          message: promptOutcome.message
        }
      } else if (
        turnAbort.signal.aborted &&
        (!promptOutcome.ok || promptOutcome.stopReason === '')
      ) {
        yield { type: 'status', phase: 'completed', stopReason: 'cancelled' }
      }
    } finally {
      signal?.removeEventListener('abort', onCallerAbort)
      this.cancelPermissionsForStream(input.streamId)
      questions.cancelAll()
      if (session.activeQueue === queue) {
        session.questions = null
        session.activeQueue = null
      }
      if (session.activeTurnAbort === turnAbort) {
        session.activeTurnAbort = null
      }
    }
  }
}
