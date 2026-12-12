import type { AcpProviderId, AgentEventDto, AgentTurnDto } from './contract'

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
    text: '',
    thought: '',
    toolCalls: [],
    pendingPermission: null,
    stopReason: null,
    errorMessage: null
  }
}

export function applyAgentEvent(turn: AgentTurnDto, event: AgentEventDto): AgentTurnDto {
  switch (event.type) {
    case 'text':
      return { ...turn, text: turn.text + event.text }
    case 'thought':
      return { ...turn, thought: turn.thought + event.text }
    case 'tool_call': {
      const { toolCallId, title, kind, status } = event
      const toolCalls = [...turn.toolCalls]
      const index = toolCalls.findIndex((item) => item.toolCallId === toolCallId)
      toolCalls[index === -1 ? toolCalls.length : index] = { toolCallId, title, kind, status }
      return { ...turn, toolCalls }
    }
    case 'permission_request': {
      const { requestId, title, kind, options } = event
      return { ...turn, pendingPermission: { requestId, title, kind, options } }
    }
    case 'status':
      return { ...turn, statusPhase: event.phase, stopReason: event.stopReason ?? turn.stopReason }
    case 'error':
      return { ...turn, phase: 'error', errorMessage: event.message, pendingPermission: null }
  }
}

export function finishAgentTurn(turn: AgentTurnDto): AgentTurnDto {
  return {
    ...turn,
    phase: turn.phase === 'error' ? 'error' : 'done',
    statusPhase: 'completed',
    pendingPermission: null
  }
}
