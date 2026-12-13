import { asyncIteratorObject, oc } from '@orpc/contract'
import { type } from 'arktype'
import {
  acpProviderIdSchema,
  providerAccent,
  providerEnvName,
  providerModelPreference,
  preferencesSchema,
  settingsSnapshotSchema
} from './settings'
export { acpProviderIdSchema } from './settings'

const agentState = type("'connected' | 'disconnected'")

export const acpProviderAvailabilitySchema = type("'ready' | 'needs_bridge' | 'missing'")
const providerEnvironment = type({
  name: providerEnvName,
  secret: 'boolean',
  value: 'string | null'
})
const providerAuthMethod = type({
  id: 'string',
  name: 'string',
  description: 'string | null',
  kind: "'agent' | 'terminal'"
})
const providerAuthStatus = type("'signed_in' | 'sign_in_required' | 'not_required' | 'unknown'")

const acpProviderOptionSchema = type({
  id: acpProviderIdSchema,
  name: 'string'
})

export const acpProviderStatusSchema = type({
  id: acpProviderIdSchema,
  name: 'string',
  presetName: 'string',
  displayName: 'string',
  accent: providerAccent,
  description: 'string',
  transportNote: 'string',
  availability: acpProviderAvailabilitySchema,
  detectedBinaryPath: 'string | null',
  detectedVersion: 'string | null',
  adapterBinaryPath: 'string | null',
  canClearBridge: 'boolean',
  canInstallBridge: 'boolean',
  canUpdateBridge: 'boolean',
  resolvedCommand: 'string | null',
  resolvedArgs: 'string[]',
  enabled: 'boolean',
  isDefault: 'boolean',
  customCommand: 'string',
  customArgs: 'string[]',
  environment: providerEnvironment.array(),
  models: providerModelPreference.array()
})

export const acpProbeResultSchema = type({
  ok: 'boolean',
  agentName: 'string | null',
  agentVersion: 'string | null',
  protocolVersion: 'number | null',
  error: 'string | null'
})

export const acpConfigSelectValueSchema = type({
  value: 'string',
  name: 'string',
  'description?': 'string | null'
})

export const acpConfigOptionKindSchema = type(
  "'model' | 'thought_level' | 'speed' | 'mode' | 'other'"
)

export const acpConfigOptionSchema = type({
  id: 'string',
  name: 'string',
  kind: acpConfigOptionKindSchema,
  currentValue: 'string',
  options: acpConfigSelectValueSchema.array()
})

export const acpPermissionOptionSchema = type({
  optionId: 'string',
  name: 'string',
  kind: 'string'
})

const toolDiffSchema = type({ path: 'string', oldText: 'string | null', newText: 'string' })
const questionSchema = type({
  title: 'string',
  'description?': 'string',
  kind: "'choice' | 'multi' | 'text' | 'number' | 'integer'",
  options: type({ label: 'string', 'description?': 'string' }).array(),
  required: 'boolean',
  'allowNote?': 'boolean',
  'customAnswer?': "'replace' | 'append'",
  'customMin?': 'number',
  'customMax?': 'number',
  'secret?': 'boolean',
  'min?': 'number',
  'max?': 'number'
})
const answerSchema = type({ choices: 'number[]', text: 'string' })
const agentPartSchema = type({ type: "'text'", text: 'string', 'messageId?': 'string' })
  .or({ type: "'steer'", text: 'string' })
  .or({ type: "'thought'", text: 'string', 'messageId?': 'string' })
  .or({
    type: "'tool_call'",
    toolCallId: 'string',
    title: 'string',
    kind: 'string',
    status: 'string',
    'command?': 'string',
    'locations?': 'string[]',
    'output?': 'string',
    'exitCode?': 'number',
    'diffs?': toolDiffSchema.array(),
    'omitted?': 'boolean'
  })
  .or({
    type: "'permission_request'",
    requestId: 'string',
    toolCallId: 'string',
    title: 'string',
    kind: 'string',
    'command?': 'string',
    'locations?': 'string[]',
    'source?': 'string',
    'cwd?': 'string',
    'reason?': 'string',
    'diffs?': toolDiffSchema.array(),
    'omitted?': 'boolean',
    options: acpPermissionOptionSchema.array()
  })
  .or({ type: "'permission_result'", requestId: 'string', outcome: 'string' })
  .or({
    type: "'question_request'",
    requestId: 'string',
    message: 'string',
    async: 'boolean',
    questions: questionSchema.array()
  })
  .or({
    type: "'question_result'",
    requestId: 'string',
    outcome: "'answered' | 'skipped' | 'declined' | 'cancelled'",
    'message?': 'string',
    answers: type({ title: 'string', answer: 'string' }).array()
  })
  .or({ type: "'resource'", label: 'string' })
  .or({ type: "'plan'", entries: type({ content: 'string', status: 'string' }).array() })

export const agentEventSchema = agentPartSchema
  .or({
    type: "'status'",
    phase: "'connecting' | 'ready' | 'completed'",
    stopReason: 'string | null'
  })
  .or({ type: "'error'", message: 'string' })

export const agentTurnSchema = type({
  id: 'string',
  prompt: 'string',
  providerId: acpProviderIdSchema.or('null'),
  phase: "'streaming' | 'done' | 'error'",
  statusPhase: "'connecting' | 'ready' | 'completed'",
  parts: agentPartSchema.array(),
  stopReason: 'string | null',
  errorMessage: 'string | null'
})

export const legacyReplySchema = type({
  text: 'string',
  thought: 'string',
  toolCalls: type({
    toolCallId: 'string',
    title: 'string',
    kind: 'string',
    status: 'string'
  }).array()
})

const agentHistoryEventSchema = agentEventSchema.or({
  type: "'history'",
  turns: agentTurnSchema.array()
})

const prompt = type('string.trim').to('string >= 1')
const nonEmpty = type('string.trim').to('string >= 1')

const unreadReply = type({ sessionId: nonEmpty, panelId: nonEmpty, turnId: nonEmpty })
export const unreadEventSchema = type({ type: "'snapshot'", replies: unreadReply.array() }).or({
  type: "'change'",
  sessionId: 'string',
  panelId: 'string',
  turnId: 'string | null'
})

// Statically analyzable ArkType schemas so @ark/aot can precompile main-process validators.
// 保持 ArkType schema 可被静态分析，以便 @ark/aot 在主进程预编译校验器。
export const envModeSchema = type("'local' | 'worktree'")
export const gitDiffStatusSchema = type(
  "'modified' | 'added' | 'deleted' | 'renamed' | 'untracked'"
)

export const projectSchema = type({
  id: 'string',
  name: 'string',
  roots: 'string[]',
  defaultEnvMode: envModeSchema,
  position: 'number',
  createdAtMs: 'number',
  updatedAtMs: 'number',
  archivedAtMs: 'number | null'
})

const worktreeEntry = type({ repoRoot: 'string', worktreePath: 'string' })
export const sessionSchema = type({
  id: 'string',
  projectId: 'string | null',
  title: 'string',
  envMode: envModeSchema,
  envLocked: 'boolean',
  cwd: 'string | null',
  worktreePath: 'string | null',
  'worktrees?': worktreeEntry.array().or('null'),
  branch: 'string | null',
  layoutJson: 'string',
  activePanelId: 'string',
  createdAtMs: 'number',
  updatedAtMs: 'number',
  archivedAtMs: 'number | null'
})

export const gitRepoInfoSchema = type({
  rootPath: 'string',
  isGitRepo: 'boolean',
  currentBranch: 'string | null',
  branches: 'string[]'
})

export const gitDiffFileSchema = type({
  path: 'string',
  status: gitDiffStatusSchema,
  additions: 'number',
  deletions: 'number',
  patch: 'string'
})

export const gitRepoDiffSchema = type({
  rootPath: 'string',
  repoName: 'string',
  isGitRepo: 'boolean',
  branch: 'string | null',
  files: gitDiffFileSchema.array()
})

export const worktreeInspectSchema = type({
  path: 'string',
  exists: 'boolean',
  dirty: 'boolean',
  unmergedCommits: 'number'
})

export const terminalEnsureInputSchema = type({
  id: nonEmpty,
  'cwd?': 'string | null',
  cols: 'number.integer >= 1',
  rows: 'number.integer >= 1'
})

export const terminalSessionInfoSchema = type({
  id: 'string',
  pid: 'number',
  cwd: 'string',
  shell: 'string'
})

export const terminalEventSchema = type({
  type: "'data'",
  data: 'string'
}).or({
  type: "'exit'",
  exitCode: 'number'
})

export type AcpProviderId = typeof acpProviderIdSchema.infer
export type AcpProviderAvailability = typeof acpProviderAvailabilitySchema.infer
export type AcpProviderStatusDto = typeof acpProviderStatusSchema.infer
export type AcpProviderAccent = typeof providerAccent.infer
export type AcpProviderEnvironment = typeof providerEnvironment.infer
export type AcpProviderModelPreference = typeof providerModelPreference.infer
export type AcpProviderAuthMethod = typeof providerAuthMethod.infer
export type AcpProviderAuthStatus = typeof providerAuthStatus.infer
export type AcpProbeResultDto = typeof acpProbeResultSchema.infer
export type AcpConfigOptionKind = typeof acpConfigOptionKindSchema.infer
export type AcpConfigSelectValueDto = typeof acpConfigSelectValueSchema.infer
export type AcpConfigOptionDto = typeof acpConfigOptionSchema.infer
export type AcpPermissionOptionDto = typeof acpPermissionOptionSchema.infer
export type AgentQuestionDto = typeof questionSchema.infer
export type AgentAnswerDto = typeof answerSchema.infer
export type AgentEventDto = typeof agentEventSchema.infer
export type AgentPartDto = typeof agentPartSchema.infer
export type AgentTurnDto = typeof agentTurnSchema.infer
export type AgentHistoryEventDto = typeof agentHistoryEventSchema.infer
export type UnreadEventDto = typeof unreadEventSchema.infer
export type EnvMode = typeof envModeSchema.infer
export type ProjectDto = typeof projectSchema.infer
export type SessionDto = typeof sessionSchema.infer
export type GitRepoInfoDto = typeof gitRepoInfoSchema.infer
export type GitDiffStatus = typeof gitDiffStatusSchema.infer
export type GitDiffFileDto = typeof gitDiffFileSchema.infer
export type GitRepoDiffDto = typeof gitRepoDiffSchema.infer
export type WorktreeInspectDto = typeof worktreeInspectSchema.infer
export type TerminalSessionInfoDto = typeof terminalSessionInfoSchema.infer
export type TerminalEventDto = typeof terminalEventSchema.infer

export const contract = {
  feedback: {
    alignment: oc.output(type('undefined'))
  },
  settings: {
    initialize: oc.input(preferencesSchema).output(settingsSnapshotSchema),
    changes: oc.output(asyncIteratorObject(settingsSnapshotSchema)),
    update: oc
      .input(type({ revision: 'number', patch: preferencesSchema }))
      .output(settingsSnapshotSchema),
    action: oc
      .input(
        type({
          revision: 'number',
          action: "'open' | 'folder' | 'restore' | 'reset' | 'approve' | 'reload'"
        })
      )
      .output(settingsSnapshotSchema)
  },
  project: {
    list: oc.output(projectSchema.array()),
    pickDirectories: oc.output(type({ paths: 'string[]' })),
    create: oc
      .input(
        type({
          name: nonEmpty,
          roots: type('string[]').atLeastLength(1),
          'defaultEnvMode?': envModeSchema
        })
      )
      .output(projectSchema),
    update: oc
      .input(
        type({
          id: nonEmpty,
          'name?': nonEmpty,
          'roots?': type('string[]').atLeastLength(1),
          'defaultEnvMode?': envModeSchema
        })
      )
      .output(projectSchema),
    delete: oc.input(type({ id: nonEmpty })).output(type({ deleted: 'boolean' }))
  },
  session: {
    status: oc.output(
      type({
        agent: agentState,
        activeProviderId: acpProviderIdSchema.or('null'),
        activeProviderName: 'string | null'
      })
    ),
    list: oc.input(type({ 'includeArchived?': 'boolean' })).output(sessionSchema.array()),
    save: oc
      .input(
        type({
          id: nonEmpty,
          projectId: 'string | null',
          title: nonEmpty,
          envMode: envModeSchema,
          envLocked: 'boolean',
          cwd: 'string | null',
          worktreePath: 'string | null',
          'worktrees?': worktreeEntry.array().or('null'),
          branch: 'string | null',
          layoutJson: 'string',
          activePanelId: nonEmpty
        })
      )
      .output(sessionSchema),
    titleChanges: oc.output(asyncIteratorObject(type('string'))),
    unreadChanges: oc.output(asyncIteratorObject(unreadEventSchema)),
    markRead: oc.input(unreadReply).output(type('boolean')),
    rename: oc
      .input(type({ id: nonEmpty, title: nonEmpty }))
      .output(type("'synced' | 'deferred' | 'unsupported' | 'failed'")),
    archive: oc.input(type({ id: nonEmpty })).output(sessionSchema),
    unarchive: oc.input(type({ id: nonEmpty })).output(sessionSchema),
    delete: oc.input(type({ id: nonEmpty })).output(type({ deleted: 'boolean' }))
  },
  git: {
    repoInfo: oc.input(type({ roots: 'string[]' })).output(gitRepoInfoSchema.array().array()),
    diff: oc.input(type({ roots: 'string[]' })).output(gitRepoDiffSchema.array())
  },
  worktree: {
    create: oc
      .input(
        type({
          sessionId: nonEmpty,
          projectRoot: 'string | null',
          repositories: type({ repoRoot: nonEmpty, baseBranch: nonEmpty }).array().atLeastLength(1),
          slug: nonEmpty
        })
      )
      .output(type({ worktreePath: 'string', branch: 'string', worktrees: worktreeEntry.array() })),
    inspect: oc.input(type({ worktreePath: nonEmpty })).output(worktreeInspectSchema),
    remove: oc
      .input(type({ repoRoot: nonEmpty, worktreePath: nonEmpty, force: 'boolean' }))
      .output(type({ removed: 'boolean' }))
  },
  terminal: {
    ensure: oc.input(terminalEnsureInputSchema).output(terminalSessionInfoSchema),
    write: oc.input(type({ id: nonEmpty, data: 'string' })).output(type({ ok: 'boolean' })),
    resize: oc
      .input(
        type({
          id: nonEmpty,
          cols: 'number.integer >= 1',
          rows: 'number.integer >= 1'
        })
      )
      .output(type({ ok: 'boolean' })),
    kill: oc.input(type({ id: nonEmpty })).output(type({ killed: 'boolean' })),
    stream: oc.input(type({ id: nonEmpty })).output(asyncIteratorObject(terminalEventSchema))
  },
  provider: {
    list: oc.output(
      type({
        providerVersion: 'number',
        defaultProviderId: acpProviderIdSchema.or('null'),
        providers: acpProviderStatusSchema.array(),
        availableProviders: acpProviderOptionSchema.array()
      })
    ),
    add: oc.input(type({ id: acpProviderIdSchema })).output(type({ error: 'string | null' })),
    remove: oc
      .input(type({ id: acpProviderIdSchema, 'clearBridge?': 'boolean' }))
      .output(type({ ok: 'boolean', 'error?': 'string' })),
    installBridge: oc
      .input(type({ id: acpProviderIdSchema }))
      .output(type({ error: 'string | null' })),
    setDefault: oc
      .input(type({ id: acpProviderIdSchema }))
      .output(type({ defaultProviderId: acpProviderIdSchema.or('null') })),
    updateConfig: oc
      .input(
        type({
          id: acpProviderIdSchema,
          providerVersion: 'number',
          'enabled?': 'boolean',
          'customCommand?': 'string',
          'customArgs?': 'string[]',
          'displayName?': 'string <= 64',
          'accent?': providerAccent,
          'environment?': providerEnvironment.array(),
          'models?': providerModelPreference.array()
        })
      )
      .output(acpProviderStatusSchema),
    probe: oc.input(type({ id: acpProviderIdSchema })).output(acpProbeResultSchema),
    getAuth: oc.input(type({ id: acpProviderIdSchema })).output(
      type({
        methods: providerAuthMethod.array(),
        status: providerAuthStatus,
        'error?': 'string'
      })
    ),
    authenticate: oc
      .input(type({ id: acpProviderIdSchema, methodId: nonEmpty }))
      .output(type({ 'terminalId?': nonEmpty, 'error?': 'string' })),
    getConfig: oc
      .input(type({ id: acpProviderIdSchema, 'streamId?': nonEmpty }))
      .output(type({ options: acpConfigOptionSchema.array() })),
    setConfigOption: oc
      .input(
        type({
          id: acpProviderIdSchema,
          configId: nonEmpty,
          value: 'string',
          'streamId?': nonEmpty
        })
      )
      .output(type({ options: acpConfigOptionSchema.array() }))
  },
  agent: {
    history: oc
      .input(type({ streamId: nonEmpty }))
      .output(asyncIteratorObject(agentHistoryEventSchema)),
    stream: oc
      .input(
        type({
          streamId: nonEmpty,
          'turnId?': 'string.uuid',
          prompt,
          'cwd?': 'string | null',
          'providerId?': acpProviderIdSchema
        })
      )
      .output(asyncIteratorObject(agentEventSchema))
      .errors({
        AGENT_NOT_CONNECTED: { message: 'No agent connected' }
      }),
    steer: oc
      .input(type({ streamId: nonEmpty, turnId: 'string.uuid', prompt }))
      .output(type("'injected' | 'unsupported' | 'idle' | 'failed'")),
    cancel: oc.input(type({ streamId: nonEmpty })).output(type({ cancelled: 'boolean' })),
    respondPermission: oc
      .input(type({ requestId: nonEmpty, optionId: 'string | null' }))
      .output(type({ resolved: 'boolean' })),
    respondQuestion: oc
      .input(
        type({ streamId: nonEmpty, requestId: nonEmpty, answers: answerSchema.array().or('null') })
      )
      .output(type({ resolved: 'boolean' })),
    dispose: oc.input(type({ streamId: nonEmpty })).output(type({ disposed: 'boolean' }))
  }
}
