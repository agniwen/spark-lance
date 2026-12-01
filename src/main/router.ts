import { implement } from '@orpc/server'
import { contract } from '../shared/contract'

const procedures = implement(contract)

export const router = procedures.router({
  session: {
    status: procedures.session.status.handler(() => ({ agent: 'disconnected' as const }))
  },
  agent: {
    stream: procedures.agent.stream.handler(
      // oxlint-disable-next-line eslint/require-yield -- the host rejects the stream until an agent is connected
      async function* ({ errors }) {
        throw errors.AGENT_NOT_CONNECTED()
      }
    )
  }
})
