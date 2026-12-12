import type { AgentPartDto } from '../../../../../shared/contract'

type Tool = Extract<AgentPartDto, { type: 'tool_call' }>

function isExploration(part: AgentPartDto): part is Tool {
  return (
    part.type === 'tool_call' &&
    part.status === 'completed' &&
    !part.exitCode &&
    (part.kind === 'read' || part.kind === 'search')
  )
}

export function timeline(parts: Array<AgentPartDto>) {
  const rows: Array<{ index: number; part: AgentPartDto; group?: Array<Tool> }> = []
  for (const [index, part] of parts.entries()) {
    const previous = rows.at(-1)
    if (previous && isExploration(part) && isExploration(previous.part)) {
      previous.group ??= [previous.part]
      previous.group.push(part)
    } else {
      rows.push({ index, part })
    }
  }
  return rows
}

export function summarizeTools(group: Array<Tool>) {
  const reads = group.filter((tool) => tool.kind === 'read').length
  const searches = group.length - reads
  return [
    reads ? `${reads} file read${reads === 1 ? '' : 's'}` : '',
    searches ? `${searches} search${searches === 1 ? '' : 'es'}` : ''
  ]
    .filter(Boolean)
    .join(' · ')
}
