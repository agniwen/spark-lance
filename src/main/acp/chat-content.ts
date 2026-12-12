import type { ToolCallUpdate } from '@agentclientprotocol/sdk'
import type { AgentPartDto } from '../../shared/contract'

type Tool = Extract<AgentPartDto, { type: 'tool_call' }>
const maxOutput = 48_000
const maxDiff = 128_000

function field(value: unknown, key: string): string | number | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const item: unknown = Object.getOwnPropertyDescriptor(value, key)?.value
  return typeof item === 'string' || typeof item === 'number' ? item : undefined
}

export function toolTarget(tool: ToolCallUpdate, redact: (value: string) => string) {
  const target: Pick<Tool, 'command' | 'locations'> = {}
  const command = field(tool.rawInput, 'command') ?? field(tool.rawInput, 'cmd')
  if (typeof command === 'string') {
    target.command = redact(command)
  }
  if (tool.locations) {
    target.locations = tool.locations.map(
      (loc) => redact(loc.path) + (typeof loc.line === 'number' ? ':' + loc.line : '')
    )
  }
  return target
}

export function permissionDetails(tool: ToolCallUpdate, redact: (value: string) => string) {
  const { command, locations, diffs, omitted, output } = toolDetails(tool, redact)
  const explanation =
    field(tool.rawInput, 'reason') ??
    field(tool.rawInput, 'justification') ??
    field(tool.rawInput, 'message')
  const reason = typeof explanation === 'string' ? redact(explanation).slice(0, maxOutput) : output
  const directory = field(tool.rawInput, 'cwd') ?? field(tool.rawInput, 'working_directory')
  return {
    ...(command && { command }),
    ...(locations && { locations }),
    ...(diffs && { diffs }),
    ...(omitted && { omitted }),
    ...(reason && { reason }),
    ...(typeof directory === 'string' && directory && { cwd: redact(directory) })
  }
}

// Keep display data only. A status-only update must not erase earlier content.
export function toolDetails(tool: ToolCallUpdate, redact: (value: string) => string) {
  const diffs: NonNullable<Tool['diffs']> = []
  let remaining = maxDiff
  let omitted = false
  let output = ''
  function append(value: unknown) {
    if (typeof value !== 'string' || !value) {
      return
    }
    if (output.length === maxOutput) {
      omitted = true
      return
    }
    // A secret can span the truncation boundary.
    const text = redact(value)
    if (output && !output.endsWith('\n')) {
      output += '\n'
    }
    if (output.length + text.length > maxOutput) {
      omitted = true
    }
    output += text.slice(0, maxOutput - output.length)
  }
  for (const item of tool.content ?? []) {
    if (item.type === 'diff') {
      const size = (item.oldText?.length ?? 0) + item.newText.length
      if (size > remaining || diffs.length >= 32) {
        omitted = true
        continue
      }
      remaining -= size
      diffs.push({
        path: redact(item.path),
        oldText: typeof item.oldText === 'string' ? redact(item.oldText) : null,
        newText: redact(item.newText)
      })
    } else if (item.type === 'content' && item.content.type === 'text') {
      append(item.content.text)
    } else {
      omitted = true
    }
  }
  const raw = tool.rawOutput
  if (!output) {
    append(typeof raw === 'string' ? raw : field(raw, 'output'))
    if (!output) {
      append(field(raw, 'stdout'))
      append(field(raw, 'stderr'))
    }
  }
  const exitCode = field(raw, 'exit_code') ?? field(raw, 'exitCode')
  const details: Pick<Tool, 'diffs' | 'omitted' | 'output' | 'exitCode' | 'command' | 'locations'> =
    toolTarget(tool, redact)
  if (tool.content) {
    details.diffs = diffs
  }
  if (tool.content || omitted) {
    details.omitted = omitted
  }
  if (tool.content || output) {
    details.output = output
  }
  if (typeof exitCode === 'number') {
    details.exitCode = exitCode
  }
  return details
}
