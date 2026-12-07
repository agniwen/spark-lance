import { randomUUID } from 'node:crypto'
import { asc, eq, isNull, sql } from 'drizzle-orm'
import type { EnvMode, ProjectDto } from '../../shared/contract'
import type { DrizzleDb, DrizzleExecutor } from './client'
import { projectRoots, projects } from './schema'

export interface CreateProjectInput {
  readonly name: string
  readonly roots: ReadonlyArray<string>
  readonly defaultEnvMode?: EnvMode
}

export interface UpdateProjectInput {
  readonly id: string
  readonly name?: string
  readonly roots?: ReadonlyArray<string>
  readonly defaultEnvMode?: EnvMode
}

export interface ProjectRepo {
  readonly listProjects: () => Array<ProjectDto>
  readonly createProject: (input: CreateProjectInput) => ProjectDto
  readonly updateProject: (input: UpdateProjectInput) => ProjectDto
  readonly deleteProject: (id: string) => boolean
}

function readProjectRoots(
  projectIds: ReadonlyArray<string>,
  executor: DrizzleExecutor
): Map<string, Array<string>> {
  const map = new Map<string, Array<string>>()
  if (projectIds.length === 0) {
    return map
  }
  const rows = executor
    .select({ projectId: projectRoots.projectId, path: projectRoots.path })
    .from(projectRoots)
    .orderBy(asc(projectRoots.position))
    .all()
  for (const row of rows) {
    const existing = map.get(row.projectId)
    if (existing) {
      existing.push(row.path)
    } else {
      map.set(row.projectId, [row.path])
    }
  }
  return map
}

function getProjectOrThrow(id: string, executor: DrizzleExecutor): ProjectDto {
  const row = executor.select().from(projects).where(eq(projects.id, id)).get()
  if (!row) {
    throw new Error(`Project not found: ${id}`)
  }
  const roots = executor
    .select({ path: projectRoots.path })
    .from(projectRoots)
    .where(eq(projectRoots.projectId, id))
    .orderBy(asc(projectRoots.position))
    .all()
    .map((entry) => entry.path)
  return { ...row, roots }
}

export function createProjectRepo(db: DrizzleDb): ProjectRepo {
  return {
    listProjects(): Array<ProjectDto> {
      const rows = db
        .select()
        .from(projects)
        .where(isNull(projects.archivedAtMs))
        .orderBy(asc(projects.position), asc(projects.createdAtMs))
        .all()
      const rootsByProject = readProjectRoots(
        rows.map((row) => row.id),
        db
      )
      return rows.map((row) => ({ ...row, roots: rootsByProject.get(row.id) ?? [] }))
    },

    createProject(input: CreateProjectInput): ProjectDto {
      const id = randomUUID()
      const now = Date.now()
      const defaultEnvMode: EnvMode =
        input.roots.length > 1 ? 'local' : (input.defaultEnvMode ?? 'local')

      return db.transaction((tx) => {
        const maxPosRow = tx
          .select({ maxPos: sql<number>`coalesce(max(${projects.position}), -1)` })
          .from(projects)
          .get()
        const position = (maxPosRow?.maxPos ?? -1) + 1

        tx.insert(projects)
          .values({
            id,
            name: input.name,
            defaultEnvMode,
            position,
            createdAtMs: now,
            updatedAtMs: now
          })
          .run()

        if (input.roots.length > 0) {
          tx.insert(projectRoots)
            .values(
              input.roots.map((rootPath, index) => ({
                projectId: id,
                position: index,
                path: rootPath
              }))
            )
            .run()
        }

        return getProjectOrThrow(id, tx)
      })
    },

    updateProject(input: UpdateProjectInput): ProjectDto {
      const existing = getProjectOrThrow(input.id, db)
      const now = Date.now()
      const nextRoots = input.roots ?? existing.roots
      // Multi-root projects always run in local mode. / 多根目录 Project 始终以 local 模式运行。
      const nextDefaultEnvMode: EnvMode =
        nextRoots.length > 1 ? 'local' : (input.defaultEnvMode ?? existing.defaultEnvMode)

      return db.transaction((tx) => {
        tx.update(projects)
          .set({
            name: input.name ?? existing.name,
            defaultEnvMode: nextDefaultEnvMode,
            updatedAtMs: now
          })
          .where(eq(projects.id, input.id))
          .run()

        if (input.roots) {
          tx.delete(projectRoots).where(eq(projectRoots.projectId, input.id)).run()
          if (input.roots.length > 0) {
            tx.insert(projectRoots)
              .values(
                input.roots.map((rootPath, index) => ({
                  projectId: input.id,
                  position: index,
                  path: rootPath
                }))
              )
              .run()
          }
        }

        return getProjectOrThrow(input.id, tx)
      })
    },

    deleteProject(id: string): boolean {
      const result = db.delete(projects).where(eq(projects.id, id)).run()
      return result.changes > 0
    }
  }
}
