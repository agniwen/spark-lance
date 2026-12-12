import type { AcpProviderId, AgentEventDto, AgentPartDto, AgentTurnDto } from './contract'

export function panelStreamId(sessionId: string, panelId: string): string {
  return `session-${sessionId}:${panelId}`
}

export function parsePanelStreamId(streamId: string) {
  const match = /^session-([^:]+):(.+)$/.exec(streamId)
  if (!match) {
    throw new Error('Invalid chat panel')
  }
  return { sessionId: match[1], panelId: match[2] }
}

export function createAgentTurn(
  id: string,
  prompt: string,
  providerId: AcpProviderId | null
): AgentTurnDto {
  return {
    id,
    prompt,
    providerId,
    phase: 'streaming',
    statusPhase: 'connecting',
    parts: [],
    stopReason: null,
    errorMessage: null
  }
}

function closeRequests(parts: Array<AgentPartDto>): Array<AgentPartDto> {
  return parts.map((part) =>
    part.type === 'permission_request'
      ? { type: 'permission_result', requestId: part.requestId, outcome: 'Cancelled' }
      : part
  )
}

export function applyAgentEvent(turn: AgentTurnDto, event: AgentEventDto): AgentTurnDto {
  const { parts } = turn
  switch (event.type) {
    case 'text':
    case 'thought': {
      if (!event.text) {
        return turn
      }
      const last = parts.at(-1)
      if (last?.type === event.type && last.messageId === event.messageId) {
        return { ...turn, parts: parts.with(-1, { ...last, text: last.text + event.text }) }
      }
      break
    }
    case 'tool_call': {
      const index = parts.findIndex(
        (p) => p.type === 'tool_call' && p.toolCallId === event.toolCallId
      )
      const previous = parts[index]
      if (previous?.type === 'tool_call') {
        return { ...turn, parts: parts.with(index, { ...previous, ...event }) }
      }
      break
    }
    case 'plan': {
      const index = parts.findIndex((p) => p.type === 'plan')
      if (index !== -1) {
        return { ...turn, parts: parts.with(index, event) }
      }
      break
    }
    case 'resource':
    case 'permission_request':
      break
    case 'permission_result': {
      const index = parts.findIndex(
        (p) => p.type === 'permission_request' && p.requestId === event.requestId
      )
      return index === -1 ? turn : { ...turn, parts: parts.with(index, event) }
    }
    case 'status':
      return { ...turn, statusPhase: event.phase, stopReason: event.stopReason ?? turn.stopReason }
    case 'error':
      return { ...turn, phase: 'error', errorMessage: event.message, parts: closeRequests(parts) }
  }
  return { ...turn, parts: [...parts, event] }
}

export function finishAgentTurn(turn: AgentTurnDto): AgentTurnDto {
  return {
    ...turn,
    phase: turn.phase === 'error' ? 'error' : 'done',
    statusPhase: 'completed',
    parts: closeRequests(turn.parts)
  }
}
