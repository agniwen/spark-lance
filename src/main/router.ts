import { implement, ORPCError } from '@orpc/server'
import { parsePanelStreamId } from '../shared/agent-turn'
import { contract } from '../shared/contract'
import type { AgentConversations } from './acp/conversations'
import type { AcpManager } from './acp/manager'
import type { AcpProviderStore } from './acp/providers'
import type { WorkspaceDb } from './db'
import {
  createManagedWorkspace,
  getGitDiff,
  discoverRepositories,
  inspectManagedWorktree,
  removeManagedWorktree
} from './git'
import type { SettingsStore } from './settings/store'
import type { TerminalManager } from './pty'

const procedures = implement(contract)

export interface RouterDeps {
  readonly playAlignment: () => void
  readonly settings: SettingsStore
  readonly openSettings: (folder: boolean) => Promise<void>
  readonly db: WorkspaceDb
  readonly terminals: TerminalManager
  readonly acpProviders: AcpProviderStore
  readonly acp: AcpManager
  readonly conversations: AgentConversations
  readonly pickDirectories: () => Promise<Array<string>>
}

export function createRouter(deps: RouterDeps) {
  return procedures.router({
    feedback: {
      alignment: procedures.feedback.alignment.handler(() => {
        deps.playAlignment()
        return undefined
      })
    },
    settings: {
      initialize: procedures.settings.initialize.handler(({ input }) =>
        deps.settings.initialize(input)
      ),
      changes: procedures.settings.changes.handler(({ signal }) => deps.settings.changes(signal)),
      update: procedures.settings.update.handler(({ input }) => {
        try {
          return deps.settings.update(input.revision, input.patch)
        } catch (error) {
          throw new ORPCError('BAD_REQUEST', {
            message: error instanceof Error ? error.message : 'Could not save settings.'
          })
        }
      }),
      action: procedures.settings.action.handler(async ({ input }) => {
        try {
          if (input.action === 'open' || input.action === 'folder') {
            await deps.openSettings(input.action === 'folder')
            return deps.settings.snapshot()
          }
          return deps.settings.action(input.revision, input.action)
        } catch (error) {
          throw new ORPCError('BAD_REQUEST', {
            message: error instanceof Error ? error.message : 'Could not update settings.'
          })
        }
      })
    },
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
      status: procedures.session.status.handler(async () => {
        const catalog = await deps.acpProviders.listCatalog()
        const active = catalog.providers.find(
          (provider) => provider.id === catalog.defaultProviderId
        )
        return {
          agent: active ? ('connected' as const) : ('disconnected' as const),
          activeProviderId: active?.id ?? null,
          activeProviderName: active?.name ?? null
        }
      }),
      list: procedures.session.list.handler(({ input }) =>
        deps.db.listSessions(input.includeArchived ?? false)
      ),
      save: procedures.session.save.handler(({ input }) => deps.db.saveSession(input)),
      titleChanges: procedures.session.titleChanges.handler(({ signal }) =>
        deps.db.titleChanges(signal)
      ),
      unreadChanges: procedures.session.unreadChanges.handler(({ signal }) =>
        deps.db.unreadChanges(signal)
      ),
      markRead: procedures.session.markRead.handler(({ input }) =>
        deps.db.clearUnread(input.sessionId, input.panelId, input.turnId)
      ),
      rename: procedures.session.rename.handler(({ input }) => {
        const title = input.title.replaceAll(/\s+/g, ' ').trim()
        deps.db.renameSession(input.id, title)
        return deps.acp.syncSessionTitle(input.id)
      }),
      archive: procedures.session.archive.handler(({ input }) => {
        deps.conversations.disposeAll(input.id)
        deps.acp.disposeSession(input.id)
        deps.db.clearUnread(input.id)
        return deps.db.archiveSession(input.id)
      }),
      unarchive: procedures.session.unarchive.handler(({ input }) =>
        deps.db.unarchiveSession(input.id)
      ),
      delete: procedures.session.delete.handler(({ input }) => {
        deps.conversations.disposeAll(input.id)
        deps.acp.disposeSession(input.id)
        deps.db.clearUnread(input.id)
        return { deleted: deps.db.deleteSession(input.id) }
      })
    },
    git: {
      repoInfo: procedures.git.repoInfo.handler(({ input }) =>
        Promise.all(input.roots.map((root) => discoverRepositories(root)))
      ),
      diff: procedures.git.diff.handler(({ input }) =>
        Promise.all(input.roots.map((root) => getGitDiff(root)))
      )
    },
    worktree: {
      create: procedures.worktree.create.handler(({ input }) => createManagedWorkspace(input)),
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
    provider: {
      list: procedures.provider.list.handler(async () => {
        const { providerVersion } = deps.settings.snapshot()
        const catalog = await deps.acpProviders.listCatalog()
        return {
          defaultProviderId: catalog.defaultProviderId,
          providerVersion,
          providers: [...catalog.providers],
          availableProviders: [...catalog.availableProviders]
        }
      }),
      add: procedures.provider.add.handler(async ({ input }) => {
        try {
          deps.settings.assertWritable()
          await deps.acpProviders.addProvider(input.id)
          return { error: null }
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
      }),
      remove: procedures.provider.remove.handler(({ input }) => {
        try {
          deps.settings.assertWritable()
          if (input.clearBridge && deps.acpProviders.canClearBridge(input.id)) {
            deps.acp.prepareBridgeRemoval(input.id)
          }
          deps.acpProviders.removeProvider(input.id, input.clearBridge)
          return { ok: true }
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) }
        }
      }),
      installBridge: procedures.provider.installBridge.handler(async ({ input }) => {
        try {
          await deps.acpProviders.installBridge(input.id)
          deps.acp.invalidateProviderConfig(input.id)
          return { error: null }
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
      }),
      setDefault: procedures.provider.setDefault.handler(({ input }) => ({
        defaultProviderId: deps.acpProviders.setDefaultProvider(input.id)
      })),
      updateConfig: procedures.provider.updateConfig.handler(async ({ input }) => {
        try {
          deps.settings.assertProviderVersion(input.providerVersion)
          return await deps.acpProviders.updateProviderConfig(input)
        } catch (error) {
          throw new ORPCError('BAD_REQUEST', {
            message: error instanceof Error ? error.message : 'Could not update provider.'
          })
        }
      }),
      probe: procedures.provider.probe.handler(({ input }) => deps.acp.probeProvider(input.id)),
      getAuth: procedures.provider.getAuth.handler(({ input, signal }) =>
        deps.acp.getProviderAuth(input.id, signal)
      ),
      authenticate: procedures.provider.authenticate.handler(({ input, signal }) =>
        deps.acp.authenticateProvider(input.id, input.methodId, deps.terminals, signal)
      ),
      getConfig: procedures.provider.getConfig.handler(async ({ input }) => ({
        options: await deps.acp.getProviderConfig(input.id, input.streamId)
      })),
      setConfigOption: procedures.provider.setConfigOption.handler(async ({ input }) => {
        try {
          return { options: await deps.acp.setProviderConfigOption(input) }
        } catch (error) {
          throw new ORPCError('BAD_REQUEST', {
            message:
              error instanceof Error ? error.message : 'Could not change this session setting.'
          })
        }
      })
    },
    agent: {
      history: procedures.agent.history.handler(({ input, signal }) =>
        deps.conversations.history(input.streamId, signal)
      ),
      stream: procedures.agent.stream.handler(({ input, signal }) =>
        deps.conversations.send(input, signal)
      ),
      steer: procedures.agent.steer.handler(({ input }) => deps.acp.steer(input)),
      cancel: procedures.agent.cancel.handler(async ({ input }) => ({
        cancelled: await deps.acp.cancel(input.streamId)
      })),
      respondQuestion: procedures.agent.respondQuestion.handler(({ input }) => ({
        resolved: deps.acp.respondQuestion(input.streamId, input.requestId, input.answers)
      })),
      respondPermission: procedures.agent.respondPermission.handler(({ input }) => {
        const resolved = deps.acp.respondPermission(input.requestId, input.optionId)
        return { resolved }
      }),
      dispose: procedures.agent.dispose.handler(({ input }) => {
        deps.conversations.dispose(input.streamId)
        if (input.streamId.startsWith('session-')) {
          const { sessionId, panelId } = parsePanelStreamId(input.streamId)
          deps.db.clearUnread(sessionId, panelId)
        }
        return { disposed: deps.acp.dispose(input.streamId) }
      })
    }
  })
}
