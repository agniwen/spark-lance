import { randomUUID } from 'node:crypto'
import {
  CreateElicitationRequest,
  ElicitationPropertySchema,
  MultiSelectItems
} from '@agentclientprotocol/sdk'
import type {
  CreateElicitationResponse,
  ElicitationContentValue,
  ElicitationSchema,
  EnumOption,
  RequestPermissionRequest,
  RequestPermissionResponse
} from '@agentclientprotocol/sdk'
import type {
  AgentAnswerDto,
  AgentEventDto,
  AgentQuestionDto,
  AcpProviderId
} from '../../shared/contract'
import { validAnswers } from '../../shared/questions'

type Redact = (value: string) => string
type Field = {
  id: string
  question: AgentQuestionDto
  values: Array<string | boolean>
  noteId?: string
}
const other = 'None of the above'

function codexMeta(value: unknown) {
  const meta = value && typeof value === 'object' && 'codex' in value ? value.codex : null
  if (!meta || typeof meta !== 'object') {
    return {}
  }
  return {
    delivery: 'delivery' in meta ? meta.delivery : null,
    role: 'role' in meta ? meta.role : null,
    questionId: 'questionId' in meta ? meta.questionId : null,
    isSecret: 'isSecret' in meta && meta.isSecret === true
  }
}

function optionsFor(values: Array<string>): Array<EnumOption> {
  return values.map((value) => ({ const: value, title: value }))
}

// Keep protocol keys and option values in the main process. The UI only returns indices.
function fieldsFor(
  schema: ElicitationSchema,
  redact: Redact,
  provider: AcpProviderId
): Array<Field> | null {
  const properties = Object.entries(schema.properties ?? {})
  const notes = new Map<string, string>()
  for (const [id, property] of properties) {
    if (provider !== 'codex') {
      const suffix = provider === 'antigravity' ? '_other' : '_custom'
      const pattern = provider === 'claude' ? /^question_\d+$/ : /^q\d+$/
      const companionId = id + suffix
      const companion = schema.properties?.[companionId]
      if (
        (provider === 'claude' || provider === 'opencode' || provider === 'antigravity') &&
        (provider === 'opencode' || pattern.test(id)) &&
        companion &&
        ElicitationPropertySchema.isString(companion) &&
        !companion.oneOf &&
        !companion.enum &&
        !schema.required?.includes(companionId) &&
        ((ElicitationPropertySchema.isString(property) &&
          (property.oneOf?.length || property.enum?.length)) ||
          ElicitationPropertySchema.isArray(property))
      ) {
        notes.set(id, companionId)
      }
      continue
    }
    const meta = codexMeta(property._meta)
    if (
      meta.role === 'user_note' &&
      typeof meta.questionId === 'string' &&
      schema.properties?.[meta.questionId] &&
      property.type === 'string'
    ) {
      notes.set(meta.questionId, id)
    }
  }

  const fields: Array<Field> = []
  const companions = new Set(notes.values())
  if (
    provider === 'antigravity' &&
    properties.every(([id]) => companions.has(id) || /^q\d+$/.test(id))
  ) {
    properties.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
  }
  for (const [id, property] of properties) {
    if (companions.has(id)) {
      continue
    }

    let kind: AgentQuestionDto['kind']
    let min: number | null | undefined
    let max: number | null | undefined
    let options: Array<EnumOption> = []
    const noteId = notes.get(id)
    if (ElicitationPropertySchema.isString(property)) {
      options = property.oneOf ?? optionsFor(property.enum ?? [])
      if (noteId && provider === 'codex') {
        options = options.filter((option) => option.const !== other)
      }
      kind = options.length ? 'choice' : 'text'
      if (kind === 'text') {
        min = property.minLength
        max = property.maxLength
      }
    } else if (ElicitationPropertySchema.isBoolean(property)) {
      options = optionsFor(['Yes', 'No'])
      kind = 'choice'
    } else if (ElicitationPropertySchema.isArray(property)) {
      const { items } = property
      if (MultiSelectItems.isString(items)) {
        options = optionsFor(items.enum)
      } else if (MultiSelectItems.isTitled(items)) {
        options = items.anyOf
      } else {
        return null
      }
      kind = 'multi'
      min = property.minItems
      max = property.maxItems
    } else if (
      ElicitationPropertySchema.isNumber(property) ||
      ElicitationPropertySchema.isInteger(property)
    ) {
      kind = property.type
      min = property.minimum
      max = property.maximum
    } else {
      return null
    }
    const companion = noteId && schema.properties?.[noteId]
    const note = companion && ElicitationPropertySchema.isString(companion) ? companion : undefined
    fields.push({
      id,
      noteId,
      values: property.type === 'boolean' ? [true, false] : options.map((option) => option.const),
      question: {
        kind,
        title: redact(property.title || id),
        ...(property.description && { description: redact(property.description) }),
        options: options.map((option) => ({
          label: redact(option.title),
          ...(option.description && { description: redact(option.description) })
        })),
        required: schema.required?.includes(id) ?? false,
        allowNote: !!noteId && kind === 'choice' && (provider === 'codex' || provider === 'claude'),
        ...(noteId && kind === 'multi' && { customAnswer: 'append' as const }),
        ...(noteId &&
          kind === 'choice' &&
          (provider === 'opencode' || provider === 'antigravity') && {
            customAnswer: 'replace' as const
          }),
        ...(typeof note?.minLength === 'number' && { customMin: note.minLength }),
        ...(typeof note?.maxLength === 'number' && { customMax: note.maxLength }),
        secret: codexMeta(property._meta).isSecret === true,
        ...(typeof min === 'number' && { min }),
        ...(typeof max === 'number' && { max })
      }
    })
  }
  return fields
}

function encodeAnswers(
  fields: Array<Field>,
  answers: Array<AgentAnswerDto>,
  redact: Redact,
  provider: AcpProviderId
) {
  const entries: Array<[string, ElicitationContentValue]> = []
  const summary: Array<{ title: string; answer: string }> = []
  const replies: Array<string> = []
  for (const [i, { id, question, values, noteId }] of fields.entries()) {
    const { choices, text } = answers[i]
    if (!choices.length && !text.trim()) {
      continue
    }
    if (noteId && text.trim()) {
      entries.push([noteId, text])
    }
    if (question.kind === 'multi') {
      if (choices.length || question.required) {
        entries.push([id, choices.map((n) => String(values[n]))])
      }
    } else if (question.kind === 'choice') {
      if (choices.length) {
        entries.push([id, values[choices[0]]])
      } else if (provider === 'codex') {
        entries.push([id, other])
      }
    } else {
      entries.push([id, question.kind === 'text' ? text : Number(text)])
    }
    const labels = choices.map((n) => question.options[n].label)
    if (!question.secret) {
      const answer = [...labels, text.trim()].filter(Boolean).join('\n\n')
      replies.push('> ' + question.title.replaceAll('\n', '\n> ') + '\n\n' + answer)
    }
    if (text.trim()) {
      labels.push(redact(text))
    }
    summary.push({ title: question.title, answer: question.secret ? '••••••' : labels.join(' · ') })
  }
  return { content: Object.fromEntries(entries), summary, reply: replies.join('\n\n') }
}

interface Pending {
  async: boolean
  finish: (answers: Array<AgentAnswerDto> | null | 'cancel') => boolean
}

export class TurnQuestions {
  private readonly pending = new Map<string, Pending>()
  private idle?: (reply: string) => void

  constructor(
    private readonly sessionId: string,
    private readonly emit: (event: AgentEventDto) => void,
    private readonly redact: Redact = (text) => text,
    private readonly provider: AcpProviderId = 'codex'
  ) {}

  // Some native choice prompts travel on the permission channel. Only consume
  // known shapes, and always reply on that channel with the original option ID.
  permissionChoice(
    req: RequestPermissionRequest,
    signal: AbortSignal
  ): Promise<RequestPermissionResponse> | undefined {
    const { toolCall, options } = req
    const input = toolCall.rawInput
    const pi =
      this.provider === 'pi' &&
      toolCall.toolCallId.startsWith('pi-ui-') &&
      input &&
      typeof input === 'object' &&
      'method' in input &&
      input.method === 'select'
    const agy = this.provider === 'antigravity' && toolCall.toolCallId.startsWith('interaction_')
    if (
      !(pi || agy) ||
      options.length === 0 ||
      options.some((option) => !option.optionId.trim()) ||
      new Set(options.map((option) => option.optionId)).size !== options.length
    ) {
      return
    }
    const message =
      input && typeof input === 'object' && 'message' in input && typeof input.message === 'string'
        ? input.message
        : ''
    return this.ask(
      {
        mode: 'form',
        sessionId: req.sessionId,
        message,
        requestedSchema: {
          type: 'object',
          required: ['choice'],
          properties: {
            choice: {
              type: 'string',
              title: toolCall.title || 'Choose an option',
              oneOf: options.map(({ optionId, name }) => ({
                const: optionId,
                title: name || optionId
              }))
            }
          }
        }
      },
      signal
    ).then((result): RequestPermissionResponse => {
      const id =
        result.action === 'accept' &&
        result.content &&
        typeof result.content === 'object' &&
        'choice' in result.content &&
        result.content.choice
      return typeof id === 'string'
        ? { outcome: { outcome: 'selected', optionId: id } }
        : { outcome: { outcome: 'cancelled' } }
    })
  }

  async ask(
    req: CreateElicitationRequest,
    signal: AbortSignal
  ): Promise<CreateElicitationResponse> {
    if (
      signal.aborted ||
      !CreateElicitationRequest.isForm(req) ||
      ('sessionId' in req && req.sessionId !== this.sessionId)
    ) {
      return { action: 'cancel' }
    }
    const fields = fieldsFor(req.requestedSchema, this.redact, this.provider)
    if (!fields) {
      return { action: 'cancel' }
    }

    const requestId = randomUUID()
    const questions = fields.map(({ question }) => question)
    const async =
      this.provider === 'codex' &&
      codexMeta(req._meta).delivery === 'async' &&
      questions.length > 0 &&
      questions.every((question) => !question.required && !question.secret)
    const message = this.redact(req.message)
    return new Promise((resolve) => {
      const abort = () => finish('cancel')
      const finish: Pending['finish'] = (answers) => {
        if (Array.isArray(answers) && !validAnswers(questions, answers)) {
          return false
        }
        if (!this.pending.delete(requestId)) {
          return false
        }
        signal.removeEventListener('abort', abort)
        const result = Array.isArray(answers)
          ? encodeAnswers(fields, answers, this.redact, this.provider)
          : null
        const outcome = result
          ? 'answered'
          : answers === 'cancel'
            ? 'cancelled'
            : async
              ? 'skipped'
              : 'declined'
        this.emit({
          type: 'question_result',
          requestId,
          outcome,
          answers: result?.summary ?? questions.map(({ title }) => ({ title, answer: '' })),
          ...(!questions.length && { message })
        })

        // Codex ACP v1 can start an untracked turn for a late answer. Once the original
        // prompt ended, let the manager own that continuation and its completion instead.
        if (this.idle && async && result) {
          // An empty optional form produces no steering event. A cancel would inject
          // a second "cancelled" message into the newly started prompt.
          resolve({ action: 'accept', content: {} })
          this.idle(result.reply)
          this.idle = undefined
        } else {
          resolve(
            result
              ? { action: 'accept', content: result.content }
              : { action: answers === null ? 'decline' : 'cancel' }
          )
          if (this.idle && !this.pending.size) {
            this.idle('')
            this.idle = undefined
          }
        }
        return true
      }
      this.pending.set(requestId, { async, finish })
      signal.addEventListener('abort', abort, { once: true })
      this.emit({ type: 'question_request', requestId, message, async, questions })
    })
  }

  respond(id: string, answers: Array<AgentAnswerDto> | null): boolean {
    return this.pending.get(id)?.finish(answers) ?? false
  }

  waitForReply(): Promise<string> | undefined {
    if (![...this.pending.values()].some((request) => request.async)) {
      return
    }
    return new Promise((resolve) => {
      this.idle = resolve
    })
  }

  cancelAll(): void {
    for (const request of this.pending.values()) {
      request.finish('cancel')
    }
  }
}
