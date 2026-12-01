import { expect, mock, test } from 'bun:test'

interface Token {
  readonly text: string
}

const queued: Array<() => AsyncGenerator<Token>> = []

mock.module('./orpc', () => ({
  client: {
    agent: {
      stream: () => {
        const open = queued.shift()
        if (!open) {
          throw new Error('missing stream')
        }
        return open()
      }
    }
  }
}))

const { getAgentStreamSnapshot, startAgentStream } = await import('./agent-stream')

function tokens(text: string, delayMs: number): AsyncGenerator<Token> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { text }
  })()
}

function failing(delayMs: number): AsyncGenerator<Token> {
  return (async function* () {
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs)
    })
    yield { text: 'stale' }
    throw new Error('late failure')
  })()
}

test.serial('a slower earlier run cannot overwrite a later run', async () => {
  queued.push(
    () => tokens('first', 40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot()).toEqual({ phase: 'done', text: 'second' })
})

test.serial('a late failure cannot overwrite a newer result', async () => {
  queued.push(
    () => failing(40),
    () => tokens('second', 5)
  )

  await Promise.all([startAgentStream('one'), startAgentStream('two')])

  expect(getAgentStreamSnapshot()).toEqual({ phase: 'done', text: 'second' })
})
