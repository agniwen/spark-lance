import { expect, test } from 'bun:test'
import { applyAgentEvent, createAgentTurn, finishAgentTurn } from '../../shared/agent-turn'
import type { AgentEventDto } from '../../shared/contract'
import { toolDetails, permissionDetails } from './chat-content'

const clean = (s: string) => s.replaceAll('secret', '***')
const tool = {
  type: 'tool_call',
  toolCallId: 'a',
  kind: 'execute',
  title: 'Check',
  status: 'in_progress'
} as const
function collect(...events: Array<AgentEventDto>) {
  return events.reduce(applyAgentEvent, createAgentTurn('turn', 'Test', 'codex'))
}

test('late updates keep parallel tools in place and do not split the current message', () => {
  const turn = collect(
    { type: 'text', text: 'intro' },
    { ...tool, output: 'A' },
    { ...tool, toolCallId: 'b' },
    { type: 'text', messageId: '1', text: 'hel' },
    { ...tool, toolCallId: 'b', status: 'completed' },
    { ...tool, status: 'completed' },
    { type: 'text', messageId: '1', text: 'lo' },
    { type: 'text', messageId: '2', text: 'world' }
  )
  expect(turn.parts).toEqual([
    { type: 'text', text: 'intro' },
    { ...tool, status: 'completed', output: 'A' },
    { ...tool, toolCallId: 'b', status: 'completed' },
    { type: 'text', messageId: '1', text: 'hello' },
    { type: 'text', messageId: '2', text: 'world' }
  ])
})

test('plan replacements and simultaneous approvals survive independent decisions', () => {
  const request = {
    type: 'permission_request',
    requestId: 'r1',
    toolCallId: 'a',
    title: 'run',
    kind: 'execute',
    options: []
  } as const
  const plan = { type: 'plan' as const, entries: [{ content: 'Test', status: 'completed' }] }
  const decision = { type: 'permission_result' as const, requestId: 'r2', outcome: 'Reject' }
  const live = collect(
    { type: 'plan', entries: [] },
    { ...request, options: [] },
    { ...request, options: [], requestId: 'r2' },
    decision,
    plan
  )
  expect(live.parts).toEqual([plan, request, decision])
  expect(finishAgentTurn(live).parts).toEqual([
    plan,
    { type: 'permission_result', requestId: 'r1', outcome: 'Cancelled' },
    decision
  ])
  expect(live.parts[1]).toEqual(request)
})

test('tool updates redact secrets and replace explicit content without retaining raw payloads', () => {
  const result = toolDetails(
    {
      toolCallId: 'a',
      rawInput: { command: 'run secret', other: 'ignored' },
      rawOutput: { exit_code: 1, stdout: 'duplicate' },
      locations: [{ path: 'src/main.ts', line: 4 }],
      content: [
        { type: 'content', content: { type: 'text', text: 'error: secret' } },
        { type: 'diff', path: 'src/main.ts', oldText: 'secret', newText: 'ok' }
      ]
    },
    clean
  )
  expect(result).toEqual({
    command: 'run ***',
    exitCode: 1,
    output: 'error: ***',
    locations: ['src/main.ts:4'],
    omitted: false,
    diffs: [{ path: 'src/main.ts', oldText: '***', newText: 'ok' }]
  })
  const replaced = collect(
    { ...tool, ...result },
    { ...tool, ...toolDetails({ toolCallId: 'a', content: [], locations: [] }, clean) }
  )
  expect(replaced.parts).toEqual([
    {
      ...tool,
      command: 'run ***',
      exitCode: 1,
      output: '',
      locations: [],
      diffs: [],
      omitted: false
    }
  ])
  const large = toolDetails({ toolCallId: 'a', rawOutput: 'x'.repeat(100_000) }, clean)
  expect(large.output?.length).toEqual(48_000)
  expect(large.omitted).toEqual(true)
  const cropped = toolDetails({ toolCallId: 'a', rawOutput: 'x'.repeat(47_998) + 'secret' }, clean)
  expect(cropped.output?.slice(-2)).toEqual('**')
})

test('keeps stderr with empty or partial stdout when there is no structured output', () => {
  const raw = { output: '', stderr: 'error: secret', exitCode: 2 }
  const read = (stdout: string) =>
    toolDetails({ toolCallId: 'a', rawOutput: { ...raw, stdout } }, clean)
  expect(read('')).toEqual({ output: 'error: ***', exitCode: 2 })
  expect(read('started\n').output).toEqual('started\nerror: ***')
})

test('approvals only expose redacted request targets, reasons and proposed changes', () => {
  const details = permissionDetails(
    {
      toolCallId: 'preview',
      rawInput: {
        cwd: '/secret',
        command: 'read secret',
        reason: 'because secret',
        extra: 'private'
      },
      content: [{ type: 'diff', path: 'secret.txt', oldText: null, newText: 'secret' }]
    },
    clean
  )
  expect(details).toEqual({
    cwd: '/***',
    command: 'read ***',
    reason: 'because ***',
    diffs: [{ path: '***.txt', oldText: null, newText: '***' }]
  })
})
