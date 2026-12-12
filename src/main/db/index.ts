import { openDatabase } from './client'
import { createMessageRepo } from './messages'
import type { AgentSessionRepo, MessageRepo } from './messages'
import { createProjectRepo } from './projects'
import type { CreateProjectInput, ProjectRepo, UpdateProjectInput } from './projects'
import { createSessionRepo } from './sessions'
import type { SaveSessionInput, SessionRepo } from './sessions'

export type { CreateProjectInput, ProjectRepo, SaveSessionInput, SessionRepo, UpdateProjectInput }

export interface WorkspaceDb extends ProjectRepo, SessionRepo, MessageRepo, AgentSessionRepo {
  readonly close: () => void
}

export function createWorkspaceDb(dbPath: string): WorkspaceDb {
  const { sqlite, db } = openDatabase(dbPath)

  return {
    ...createMessageRepo(db),
    ...createProjectRepo(db),
    ...createSessionRepo(db),
    close(): void {
      sqlite.close()
    }
  }
}
