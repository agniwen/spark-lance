import { implement } from '@orpc/server'
import { contract } from '../shared/contract'
import type { WorkspaceDb } from './db'
import {
  createManagedWorktree,
  getGitDiff,
  getGitRepoInfo,
  inspectManagedWorktree,
  removeManagedWorktree
} from './git'
import type { TerminalManager } from './pty'

const procedures = implement(contract)

export interface RouterDeps {
  readonly db: WorkspaceDb
  readonly terminals: TerminalManager
  readonly pickDirectories: () => Promise<Array<string>>
}

export function createRouter(deps: RouterDeps) {
  return procedures.router({
    project: {
      list: procedures.project.list.handler(() => deps.db.listProjects()),
      pickDirectories: procedures.project.pickDirectories.handler(async () => ({
        paths: await deps.pickDirectories()
      })),
      create: procedures.project.create.handler(({ input }) => deps.db.createProject(input)),
      update: procedures.project.update.handler(({ input }) => deps.db.updateProject(input)),
      delete: procedures.project.delete.handler(({ input }) => ({
        deleted: deps.db.deleteProject(input.id)
      }))
    },
    session: {
      status: procedures.session.status.handler(() => ({ agent: 'disconnected' as const })),
      list: procedures.session.list.handler(({ input }) =>
        deps.db.listSessions(input.includeArchived ?? false)
      ),
      save: procedures.session.save.handler(({ input }) => deps.db.saveSession(input)),
      archive: procedures.session.archive.handler(({ input }) => deps.db.archiveSession(input.id)),
      unarchive: procedures.session.unarchive.handler(({ input }) =>
        deps.db.unarchiveSession(input.id)
      ),
      delete: procedures.session.delete.handler(({ input }) => ({
        deleted: deps.db.deleteSession(input.id)
      }))
    },
    git: {
      repoInfo: procedures.git.repoInfo.handler(({ input }) =>
        Promise.all(input.roots.map((root) => getGitRepoInfo(root)))
      ),
      diff: procedures.git.diff.handler(({ input }) =>
        Promise.all(input.roots.map((root) => getGitDiff(root)))
      )
    },
    worktree: {
      create: procedures.worktree.create.handler(({ input }) => createManagedWorktree(input)),
      inspect: procedures.worktree.inspect.handler(({ input }) =>
        inspectManagedWorktree(input.worktreePath)
      ),
      remove: procedures.worktree.remove.handler(async ({ input }) => ({
        removed: await removeManagedWorktree(input.repoRoot, input.worktreePath, input.force)
      }))
    },
    terminal: {
      ensure: procedures.terminal.ensure.handler(({ input }) => deps.terminals.ensure(input)),
      write: procedures.terminal.write.handler(({ input }) =>
        deps.terminals.write(input.id, input.data)
      ),
      resize: procedures.terminal.resize.handler(({ input }) =>
        deps.terminals.resize(input.id, input.cols, input.rows)
      ),
      kill: procedures.terminal.kill.handler(({ input }) => deps.terminals.kill(input.id)),
      stream: procedures.terminal.stream.handler(async function* ({ input, signal }) {
        yield* deps.terminals.subscribe(input.id, signal)
      })
    },
    agent: {
      stream: procedures.agent.stream.handler(
        // oxlint-disable-next-line eslint/require-yield -- the host rejects the stream until an agent is connected / 未接入 Agent 前由宿主直接拒绝流请求
        async function* ({ errors }) {
          throw errors.AGENT_NOT_CONNECTED()
        }
      )
    }
  })
}
