import { client } from './orpc'

export type AgentStreamSnapshot =
  | { readonly phase: 'idle' }
  | { readonly phase: 'streaming'; readonly text: string }
  | { readonly phase: 'done'; readonly text: string }
  | { readonly phase: 'error'; readonly message: string }

function readErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message
  }
  return 'Agent stream failed'
}

const listeners = new Set<() => void>()
const idleSnapshot: AgentStreamSnapshot = { phase: 'idle' }
let snapshot: AgentStreamSnapshot = idleSnapshot
let runId = 0

function publish(next: AgentStreamSnapshot): void {
  snapshot = next
  for (const listener of listeners) {
    listener()
  }
}

function publishIfCurrent(id: number, next: AgentStreamSnapshot): boolean {
  if (id !== runId) {
    return false
  }
  publish(next)
  return id === runId
}

async function closeStream(stream: AsyncIterator<{ readonly text: string }>): Promise<void> {
  await stream.return?.()
}

export function subscribeAgentStream(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getAgentStreamSnapshot(): AgentStreamSnapshot {
  return snapshot
}

export async function startAgentStream(prompt: string): Promise<void> {
  const id = ++runId
  publish({ phase: 'streaming', text: '' })

  try {
    const stream = await client.agent.stream({ prompt })
    if (id !== runId) {
      await closeStream(stream)
      return
    }

    let text = ''
    for await (const event of stream) {
      text += event.text
      if (!publishIfCurrent(id, { phase: 'streaming', text })) {
        return
      }
    }

    publishIfCurrent(id, { phase: 'done', text })
  } catch (error) {
    publishIfCurrent(id, {
      phase: 'error',
      message: readErrorMessage(error)
    })
  }
}
