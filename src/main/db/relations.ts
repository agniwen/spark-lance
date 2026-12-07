import { defineRelations } from 'drizzle-orm'
import { projectRoots, projects, sessionMessages, sessions } from './schema'

export const relations = defineRelations(
  { projectRoots, projects, sessionMessages, sessions },
  (r) => ({
    projects: {
      roots: r.many.projectRoots({
        from: r.projects.id,
        to: r.projectRoots.projectId
      }),
      sessions: r.many.sessions({
        from: r.projects.id,
        to: r.sessions.projectId
      })
    },
    projectRoots: {
      project: r.one.projects({
        from: r.projectRoots.projectId,
        to: r.projects.id
      })
    },
    sessions: {
      project: r.one.projects({
        from: r.sessions.projectId,
        to: r.projects.id
      }),
      messages: r.many.sessionMessages({
        from: r.sessions.id,
        to: r.sessionMessages.sessionId
      })
    },
    sessionMessages: {
      session: r.one.sessions({
        from: r.sessionMessages.sessionId,
        to: r.sessions.id
      })
    }
  })
)
