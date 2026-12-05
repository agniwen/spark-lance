import { asyncIteratorObject, oc } from '@orpc/contract'
import { type } from 'arktype'

const agentState = type("'connected' | 'disconnected'")

const tokenEvent = type({
  text: 'string'
})

const prompt = type('string.trim').to('string >= 1')
const nonEmpty = type('string.trim').to('string >= 1')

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

export const sessionSchema = type({
  id: 'string',
  projectId: 'string | null',
  title: 'string',
  envMode: envModeSchema,
  envLocked: 'boolean',
  cwd: 'string | null',
  worktreePath: 'string | null',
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
    status: oc.output(type({ agent: agentState })),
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
          branch: 'string | null',
          layoutJson: 'string',
          activePanelId: nonEmpty
        })
      )
      .output(sessionSchema),
    archive: oc.input(type({ id: nonEmpty })).output(sessionSchema),
    unarchive: oc.input(type({ id: nonEmpty })).output(sessionSchema),
    delete: oc.input(type({ id: nonEmpty })).output(type({ deleted: 'boolean' }))
  },
  git: {
    repoInfo: oc.input(type({ roots: 'string[]' })).output(gitRepoInfoSchema.array()),
    diff: oc.input(type({ roots: 'string[]' })).output(gitRepoDiffSchema.array())
  },
  worktree: {
    create: oc
      .input(
        type({
          sessionId: nonEmpty,
          repoRoot: nonEmpty,
          baseBranch: nonEmpty,
          slug: nonEmpty
        })
      )
      .output(type({ worktreePath: 'string', branch: 'string' })),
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
  agent: {
    stream: oc
      .input(type({ prompt }))
      .output(asyncIteratorObject(tokenEvent))
      .errors({
        AGENT_NOT_CONNECTED: { message: 'No agent connected' }
      })
  }
}
