import { asyncIteratorObject, oc } from '@orpc/contract'
import { type } from 'arktype'

const agentState = type("'connected' | 'disconnected'")

const tokenEvent = type({
  text: 'string'
})

const prompt = type('string.trim').to('string >= 1')

export const contract = {
  session: {
    status: oc.output(type({ agent: agentState }))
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
