import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname } from 'node:path'
import { client, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type {
  ClientConnection,
  ClientContext,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionId,
  SessionNotification
} from '@agentclientprotocol/sdk'
import type {
  AcpConfigOptionDto,
  AcpConfigOptionKind,
  AcpConfigSelectValueDto,
  AcpProbeResultDto,
  AcpProviderId,
  AgentEventDto
} from '../../shared/contract'
import type { AcpLaunchSpec, AcpProviderStore } from './providers'

const PROBE_TIMEOUT_MS = 45_000
const INIT_TIMEOUT_MS = 60_000
const MAX_STDERR_CHARS = 8192

class AsyncEventQueue<T> {
  private readonly items: Array<T> = []
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = []
  private closed = false

  push(item: T): void {
    if (this.closed) {
      return
    }
    const waiter = this.waiters.shift()
    if (waiter) {
      waiter({ done: false, value: item })
      return
    }
    this.items.push(item)
  }

  close(): void {
    if (this.closed) {
      return
    }
    this.closed = true
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift()
      waiter?.({ done: true, value: undefined })
    }
  }

  async next(): Promise<IteratorResult<T>> {
    if (this.items.length > 0) {
      const value = this.items.shift()
      if (value !== undefined) {
        return { done: false, value }
      }
    }
    if (this.closed) {
      return { done: true, value: undefined }
    }
    return new Promise<IteratorResult<T>>((resolve) => {
      this.waiters.push(resolve)
    })
  }
}

interface PendingPermission {
  readonly streamId: string
  readonly resolve: (response: RequestPermissionResponse) => void
}

interface LiveAcpSession {
  readonly streamId: string
  readonly providerId: AcpProviderId
  readonly cwd: string
  readonly child: ChildProcessWithoutNullStreams
  readonly connection: ClientConnection
  readonly agent: ClientContext
  readonly acpSessionId: SessionId
  readonly stderrLines: Array<string>
  readonly toolCalls: Map<string, { title: string; kind: string; status: string }>
  configOptions: Array<AcpConfigOptionDto>
  activeQueue: AsyncEventQueue<AgentEventDto> | null
  activeTurnAbort: AbortController | null
  disposed: boolean
}

interface ConfigSession {
  readonly providerId: AcpProviderId
  readonly child: ChildProcessWithoutNullStreams
  readonly connection: ClientConnection
  readonly agent: ClientContext
  readonly acpSessionId: SessionId
  configOptions: Array<AcpConfigOptionDto>
  disposed: boolean
}

function classifyConfigOptionKind(option: SessionConfigOption): AcpConfigOptionKind {
  if (option.category === 'model' || option.id.toLowerCase() === 'model') {
    return 'model'
  }
  const idLower = option.id.toLowerCase()
  const nameLower = option.name.toLowerCase()
  if (
    option.category === 'thought_level' ||
    idLower.includes('reasoning') ||
    idLower.includes('effort') ||
    idLower.includes('thinking') ||
    idLower.includes('thought') ||
    nameLower.includes('reasoning') ||
    nameLower.includes('effort') ||
    nameLower.includes('thinking') ||
    nameLower.includes('thought')
  ) {
    return 'thought_level'
  }
  if (
    option.category === 'speed' ||
    idLower.includes('fast') ||
    idLower.includes('speed') ||
    nameLower.includes('fast') ||
    nameLower.includes('speed')
  ) {
    return 'speed'
  }
  return 'other'
}

function isSelectGroup(
  entry: SessionConfigSelectOption | SessionConfigSelectGroup
): entry is SessionConfigSelectGroup {
  return 'options' in entry && Array.isArray(entry.options)
}

function flattenSelectOptions(
  entries: ReadonlyArray<SessionConfigSelectOption | SessionConfigSelectGroup>
): Array<AcpConfigSelectValueDto> {
  const flat: Array<AcpConfigSelectValueDto> = []
  for (const entry of entries) {
    if (isSelectGroup(entry)) {
      for (const child of entry.options) {
        flat.push({
          value: child.value,
          name: child.name,
          description: child.description ?? null
        })
      }
    } else {
      flat.push({
        value: entry.value,
        name: entry.name,
        description: entry.description ?? null
      })
    }
  }
  return flat
}

function normalizeConfigOptions(
  rawOptions: ReadonlyArray<SessionConfigOption> | null | undefined
): Array<AcpConfigOptionDto> {
  if (!rawOptions) {
    return []
  }
  const normalized: Array<AcpConfigOptionDto> = []
  for (const option of rawOptions) {
    const kind = classifyConfigOptionKind(option)
    if (option.type === 'select') {
      normalized.push({
        id: option.id,
        name: option.name,
        kind,
        currentValue: option.currentValue,
        options: flattenSelectOptions(option.options)
      })
    } else if (option.type === 'boolean') {
      normalized.push({
        id: option.id,
        name: option.name,
        kind,
        currentValue: String(option.currentValue),
        options: [
          { value: 'false', name: 'Off' },
          { value: 'true', name: 'On' }
        ]
      })
    }
  }
  return normalized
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
  private readonly selectedConfigValues = new Map<AcpProviderId, Map<string, string>>()
  private readonly pendingPermissions = new Map<string, PendingPermission>()

  constructor(store: AcpProviderStore) {
    this.store = store
  }

  async probeProvider(id: AcpProviderId): Promise<AcpProbeResultDto> {
    const spec = await this.store.resolveLaunchSpec(id)
    if (!spec) {
      return {
        ok: false,
        agentName: null,
        agentVersion: null,
        protocolVersion: null,
        error: 'Provider binary or ACP adapter was not found on PATH.'
      }
    }

    const { child, stream, stderrLines } = createSubprocessTransport(spec, tmpdir())
    let connection: ClientConnection | null = null

    try {
      const exitPromise = new Promise<never>((_resolve, reject) => {
        child.once('error', (err) => {
          reject(err)
        })
        child.once('exit', (code, signal) => {
          const stderr = stderrLines.join('').trim()
          const detail = stderr.length > 0 ? `: ${stderr}` : ''
          reject(
            new Error(
              `Process exited before handshake (code=${code ?? 'null'}, signal=${signal ?? 'null'})${detail}`
            )
          )
        })
      })
      void exitPromise.catch(() => {})

      let resolveAgent: ((agent: ClientContext) => void) | null = null
      const agentPromise = new Promise<ClientContext>((resolve) => {
        resolveAgent = resolve
      })

      const app = client({ name: 'spark-lance-probe' }).onConnect((conn) => {
        resolveAgent?.(conn.agent)
      })
      connection = app.connect(stream)

      const initPromise = (async () => {
        const agent = await agentPromise
        return agent.request(
          'initialize',
          {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {
              fs: { readTextFile: false, writeTextFile: false },
              terminal: false
            },
            clientInfo: { name: 'spark-lance', version: '1.0.0' }
          },
          { cancellationSignal: AbortSignal.timeout(PROBE_TIMEOUT_MS), stopWaitingOnCancel: true }
        )
      })()

      const response = await Promise.race([initPromise, exitPromise])
      return {
        ok: true,
        agentName: response.agentInfo?.name ?? spec.providerName,
        agentVersion: response.agentInfo?.version ?? null,
        protocolVersion: response.protocolVersion,
        error: null
      }
    } catch (error) {
      return {
        ok: false,
        agentName: null,
        agentVersion: null,
        protocolVersion: null,
        error: readErrorMessage(error, stderrLines.join(''))
      }
    } finally {
      connection?.close()
      terminateChild(child)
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

  respondPermission(requestId: string, optionId: string | null): boolean {
    const pending = this.pendingPermissions.get(requestId)
    if (!pending) {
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

  disposeAll(): void {
    for (const streamId of this.sessions.keys()) {
      this.dispose(streamId)
    }
    for (const providerId of this.configSessions.keys()) {
      this.disposeConfigSession(providerId)
    }
  }

  invalidateProviderConfig(providerId: AcpProviderId): void {
    this.disposeConfigSession(providerId)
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
          if (
            configRef &&
            ctx.params.sessionId === configRef.acpSessionId &&
            ctx.params.update.sessionUpdate === 'config_option_update'
          ) {
            configRef.configOptions = normalizeConfigOptions(ctx.params.update.configOptions)
          }
        })

      const connection = app.connect(stream)

      try {
        const agent = await agentPromise
        await agent.request(
          'initialize',
          {
            protocolVersion: PROTOCOL_VERSION,
            clientCapabilities: {
              fs: { readTextFile: false, writeTextFile: false },
              terminal: false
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

        let configOptions = normalizeConfigOptions(newSession.configOptions)
        configOptions = await this.applySavedConfigOptions(
          agent,
          newSession.sessionId,
          providerId,
          configOptions
        )

        const created: ConfigSession = {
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
      } finally {
        this.configInflight.delete(providerId)
      }
    })()

    this.configInflight.set(providerId, promise)
    return promise
  }

  private async applySavedConfigOptions(
    agent: ClientContext,
    acpSessionId: SessionId,
    providerId: AcpProviderId,
    initialOptions: Array<AcpConfigOptionDto>
  ): Promise<Array<AcpConfigOptionDto>> {
    const saved = this.selectedConfigValues.get(providerId)
    if (!saved || saved.size === 0) {
      return initialOptions
    }

    let currentOptions = initialOptions
    // Apply model first because changing model can alter available effort/speed options.
    const modelOption = currentOptions.find((opt) => opt.kind === 'model')
    if (modelOption) {
      const savedModel = saved.get(modelOption.id)
      if (
        savedModel !== undefined &&
        savedModel !== modelOption.currentValue &&
        modelOption.options.some((choice) => choice.value === savedModel)
      ) {
        try {
          const updated = await agent.request(
            'session/set_config_option',
            { sessionId: acpSessionId, configId: modelOption.id, value: savedModel },
            { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
          )
          currentOptions = normalizeConfigOptions(updated.configOptions)
        } catch {
          // Ignore invalid/stale saved model value.
        }
      }
    }

    for (const [configId, value] of saved) {
      const target = currentOptions.find((opt) => opt.id === configId)
      if (
        !target ||
        target.kind === 'model' ||
        target.currentValue === value ||
        !target.options.some((choice) => choice.value === value)
      ) {
        continue
      }
      try {
        const updated = await agent.request(
          'session/set_config_option',
          { sessionId: acpSessionId, configId, value },
          { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
        )
        currentOptions = normalizeConfigOptions(updated.configOptions)
      } catch {
        // Ignore stale option value.
      }
    }

    return currentOptions
  }

  async getProviderConfig(
    providerId: AcpProviderId,
    streamId?: string
  ): Promise<Array<AcpConfigOptionDto>> {
    if (streamId) {
      const live = this.sessions.get(streamId)
      if (
        live &&
        !live.disposed &&
        live.providerId === providerId &&
        live.configOptions.length > 0
      ) {
        return live.configOptions
      }
    }
    const configSession = await this.ensureConfigSession(providerId)
    return configSession?.configOptions ?? []
  }

  async setProviderConfigOption(input: {
    readonly id: AcpProviderId
    readonly configId: string
    readonly value: string
    readonly streamId?: string
  }): Promise<Array<AcpConfigOptionDto>> {
    let saved = this.selectedConfigValues.get(input.id)
    if (!saved) {
      saved = new Map<string, string>()
      this.selectedConfigValues.set(input.id, saved)
    }
    saved.set(input.configId, input.value)

    let latestOptions: Array<AcpConfigOptionDto> | null = null

    if (input.streamId) {
      const live = this.sessions.get(input.streamId)
      if (
        live &&
        !live.disposed &&
        live.providerId === input.id &&
        live.child.exitCode === null &&
        live.child.signalCode === null
      ) {
        const updated = await live.agent.request(
          'session/set_config_option',
          { sessionId: live.acpSessionId, configId: input.configId, value: input.value },
          { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
        )
        live.configOptions = normalizeConfigOptions(updated.configOptions)
        latestOptions = live.configOptions
      }
    }

    const configSession = await this.ensureConfigSession(input.id)
    if (configSession && !configSession.disposed) {
      const updated = await configSession.agent.request(
        'session/set_config_option',
        { sessionId: configSession.acpSessionId, configId: input.configId, value: input.value },
        { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
      )
      configSession.configOptions = normalizeConfigOptions(updated.configOptions)
      latestOptions ??= configSession.configOptions
    }

    return latestOptions ?? []
  }

  private handleSessionNotification(
    session: LiveAcpSession,
    notification: SessionNotification
  ): void {
    if (notification.sessionId !== session.acpSessionId) {
      return
    }
    const { update } = notification
    if (update.sessionUpdate === 'config_option_update') {
      session.configOptions = normalizeConfigOptions(update.configOptions)
      return
    }
    const queue = session.activeQueue
    if (!queue) {
      return
    }
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        if (update.content.type === 'text') {
          queue.push({ type: 'text', text: update.content.text })
        }
        break
      }
      case 'agent_thought_chunk': {
        if (update.content.type === 'text') {
          queue.push({ type: 'thought', text: update.content.text })
        }
        break
      }
      case 'tool_call': {
        const entry = {
          title: update.title,
          kind: update.kind ?? 'other',
          status: update.status ?? 'pending'
        }
        session.toolCalls.set(update.toolCallId, entry)
        queue.push({
          type: 'tool_call',
          toolCallId: update.toolCallId,
          title: entry.title,
          kind: entry.kind,
          status: entry.status
        })
        break
      }
      case 'tool_call_update': {
        const previous = session.toolCalls.get(update.toolCallId) ?? {
          title: 'Tool call',
          kind: 'other',
          status: 'in_progress'
        }
        const entry = {
          title: update.title ?? previous.title,
          kind: update.kind ?? previous.kind,
          status: update.status ?? previous.status
        }
        session.toolCalls.set(update.toolCallId, entry)
        queue.push({
          type: 'tool_call',
          toolCallId: update.toolCallId,
          title: entry.title,
          kind: entry.kind,
          status: entry.status
        })
        break
      }
      default:
        break
    }
  }

  private async createLiveSession(
    streamId: string,
    spec: AcpLaunchSpec,
    cwd: string
  ): Promise<LiveAcpSession> {
    const { child, stream, stderrLines } = createSubprocessTransport(spec, cwd)

    let liveSessionRef: LiveAcpSession | null = null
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
        }
      })
      .onRequest('session/request_permission', async (ctx): Promise<RequestPermissionResponse> => {
        const req: RequestPermissionRequest = ctx.params
        const session = liveSessionRef
        if (!session || !session.activeQueue || session.disposed) {
          return { outcome: { outcome: 'cancelled' } }
        }
        const requestId = randomUUID()
        const options = req.options.map((option) => ({
          optionId: option.optionId,
          name: option.name,
          kind: option.kind
        }))
        session.activeQueue.push({
          type: 'permission_request',
          requestId,
          title: req.toolCall.title ?? req.toolCall.name ?? 'Permission requested',
          kind: req.toolCall.kind ?? 'other',
          options
        })

        return new Promise<RequestPermissionResponse>((resolve) => {
          this.pendingPermissions.set(requestId, { streamId, resolve })
          ctx.signal.addEventListener(
            'abort',
            () => {
              if (this.pendingPermissions.delete(requestId)) {
                resolve({ outcome: { outcome: 'cancelled' } })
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
        liveSessionRef.activeQueue?.close()
      }
    })

    const agent = await agentPromise

    try {
      await agent.request(
        'initialize',
        {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
            terminal: false
          },
          clientInfo: { name: 'spark-lance', version: '1.0.0' }
        },
        { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
      )

      const newSession = await agent.request(
        'session/new',
        { cwd, mcpServers: [] },
        { cancellationSignal: AbortSignal.timeout(INIT_TIMEOUT_MS), stopWaitingOnCancel: true }
      )

      const configOptions = await this.applySavedConfigOptions(
        agent,
        newSession.sessionId,
        spec.providerId,
        normalizeConfigOptions(newSession.configOptions)
      )

      const session: LiveAcpSession = {
        streamId,
        providerId: spec.providerId,
        cwd,
        child,
        connection,
        agent,
        acpSessionId: newSession.sessionId,
        stderrLines,
        toolCalls: new Map(),
        configOptions,
        activeQueue: null,
        activeTurnAbort: null,
        disposed: false
      }
      liveSessionRef = session
      this.sessions.set(streamId, session)
      return session
    } catch (error) {
      connection.close()
      terminateChild(child)
      throw new Error(readErrorMessage(error, stderrLines.join('')), { cause: error })
    }
  }

  async *stream(
    input: {
      readonly streamId: string
      readonly prompt: string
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

    const existing = this.sessions.get(input.streamId)
    let session: LiveAcpSession
    if (
      existing &&
      !existing.disposed &&
      existing.providerId === spec.providerId &&
      existing.cwd === resolvedCwd &&
      existing.child.exitCode === null &&
      existing.child.signalCode === null
    ) {
      session = existing
    } else {
      if (existing) {
        this.dispose(input.streamId)
      }
      session = await this.createLiveSession(input.streamId, spec, resolvedCwd)
    }

    yield { type: 'status', phase: 'ready', stopReason: null }

    const queue = new AsyncEventQueue<AgentEventDto>()
    const turnAbort = new AbortController()
    session.activeQueue = queue
    session.activeTurnAbort = turnAbort

    const onCallerAbort = (): void => {
      turnAbort.abort()
      void this.cancel(input.streamId)
    }
    signal?.addEventListener('abort', onCallerAbort, { once: true })

    const promptPromise: Promise<
      | { readonly ok: true; readonly stopReason: string }
      | { readonly ok: false; readonly message: string }
    > = session.agent
      .request(
        'session/prompt',
        {
          sessionId: session.acpSessionId,
          prompt: [{ type: 'text', text: input.prompt }]
        },
        { cancellationSignal: turnAbort.signal, stopWaitingOnCancel: true }
      )
      .then(
        (response) => {
          queue.push({ type: 'status', phase: 'completed', stopReason: response.stopReason })
          return { ok: true as const, stopReason: response.stopReason }
        },
        (error: unknown) => ({
          ok: false as const,
          message: readErrorMessage(error, session.stderrLines.join(''))
        })
      )
      .finally(() => {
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
      if (session.activeQueue === queue) {
        session.activeQueue = null
      }
      if (session.activeTurnAbort === turnAbort) {
        session.activeTurnAbort = null
      }
    }
  }
}
