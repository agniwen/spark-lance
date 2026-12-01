import { createORPCClient } from '@orpc/client'
import { RPCLink } from '@orpc/client/message-port'
import type { ContractRouterClient } from '@orpc/contract'
import { createTanstackQueryUtils } from '@orpc/tanstack-query'
import type { contract } from '../../../shared/contract'
import { traceRpc } from '../../../shared/rpc-log'

const { port1: clientPort, port2: serverPort } = new MessageChannel()

window.postMessage('start-orpc-client', '*', [serverPort])

const link = new RPCLink({
  port: clientPort,
  interceptors: [(options) => traceRpc('client', options.path, options.input, () => options.next())]
})

clientPort.start()

export const client: ContractRouterClient<typeof contract> = createORPCClient(link)

export const orpc = createTanstackQueryUtils(client)
