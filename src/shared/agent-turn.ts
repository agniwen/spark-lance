import type { AcpProviderId, AgentEventDto, AgentPartDto, AgentTurnDto } from './contract'

export function isAcpProviderId(value: unknown): value is AcpProviderId {
  return (
    value === 'grok' ||
    value === 'codex' ||
    value === 'pi' ||
    value === 'claude' ||
    value === 'opencode' ||
    value === 'antigravity'
  )
}

export const PRIMARY_PANEL_ID = 'primary'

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
  return parts.map((part) => {
    if (part.type === 'permission_request') {
      return { type: 'permission_result', requestId: part.requestId, outcome: 'Cancelled' }
    }
    if (part.type === 'question_request') {
      return {
        type: 'question_result',
        requestId: part.requestId,
        outcome: 'cancelled',
        ...(!part.questions.length && { message: part.message }),
        answers: part.questions.map(({ title }) => ({ title, answer: '' }))
      }
    }
    return part
  })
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
    case 'question_request': {
      // Codex also sends a plain-text copy for clients without form support.
      const last = parts.at(-1)
      if (event.async && last?.type === 'text') {
        const fallback = event.questions
          .flatMap(({ title, options }) => [title, ...options.map(({ label }) => '- ' + label)])
          .join('\n')
        if (last.text.trim().replaceAll(/\n\s*\n/g, '\n') === fallback) {
          return { ...turn, parts: parts.with(-1, event) }
        }
      }
      break
    }
    case 'steer':
    case 'resource':
    case 'permission_request':
      break
    case 'question_result':
    case 'permission_result': {
      const requestType =
        event.type === 'question_result' ? 'question_request' : 'permission_request'
      const index = parts.findIndex(
        (p) => p.type === requestType && p.requestId === event.requestId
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
