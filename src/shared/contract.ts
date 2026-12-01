import { asyncIteratorObject, oc } from '@orpc/contract'
import { enum as zEnum, minLength, object, string, trim } from 'zod/mini'

const agentState = zEnum(['connected', 'disconnected'])

const tokenEvent = object({
  text: string()
})

export const contract = {
  session: {
    status: oc.output(object({ agent: agentState }))
  },
  agent: {
    stream: oc
      .input(object({ prompt: string().check(trim(), minLength(1)) }))
      .output(asyncIteratorObject(tokenEvent))
      .errors({
        AGENT_NOT_CONNECTED: { message: 'No agent connected' }
      })
  }
}
