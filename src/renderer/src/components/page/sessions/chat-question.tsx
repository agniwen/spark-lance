import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useAtomValue } from 'jotai'
import { ChevronDownIcon, ChevronRightIcon } from '@renderer/components/icons'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { composerSurfaceClassName } from '@renderer/components/ui/composer'
import { Input } from '@renderer/components/ui/input'
import { Kbd } from '@renderer/components/ui/kbd'
import { Radio, RadioGroup } from '@renderer/components/ui/radio-group'
import { Textarea } from '@renderer/components/ui/textarea'
import { respondAgentQuestion } from '@renderer/lib/agent-stream'
import type { AgentQuestionRequest } from '@renderer/lib/agent-stream'
import { matchesShortcut } from '@renderer/lib/shortcuts'
import { cn } from '@renderer/lib/utils'
import { shortcutsAtom } from '@renderer/state/workspace/shortcut-atoms'
import type { AgentAnswerDto, AgentPartDto, AgentQuestionDto } from '../../../../../shared/contract'
import { validAnswers } from '../../../../../shared/questions'

type Result = Extract<AgentPartDto, { type: 'question_result' }>
type Answer = AgentAnswerDto & { writing?: boolean }
type Draft = { step: number; folded: boolean; answers: Array<Answer> }

// Drafts follow live requests across panel switches and expire with their request.
const drafts = new WeakMap<AgentQuestionRequest, Draft>()

function emptyAnswer(): Answer {
  return { choices: [], text: '' }
}

function Question({
  question,
  answer,
  onChange,
  disabled
}: {
  question: AgentQuestionDto
  answer: Answer
  onChange: (answer: Answer) => void
  disabled: boolean
}) {
  const id = useId()
  const { choices, text, writing } = answer
  const { title, description, kind, options, allowNote } = question
  const numeric = kind === 'number' || kind === 'integer'
  const custom = writing && !choices.length
  const input = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (
      writing &&
      (document.activeElement === document.body ||
        input.current?.closest('form')?.contains(document.activeElement))
    ) {
      input.current?.querySelector<HTMLElement>('input,textarea')?.focus()
    }
  }, [writing, custom])
  const rows = (
    allowNote || question.customAnswer ? [...options, { label: 'Other' }] : options
  ).map((option, index) => (
    <label key={index} className="session-question-option">
      {kind === 'multi' ? (
        <Checkbox
          className="mt-0.5"
          disabled={disabled}
          checked={index === options.length ? !!writing : choices.includes(index)}
          onCheckedChange={(checked) =>
            index === options.length
              ? onChange({ ...answer, writing: checked === true, text: '' })
              : onChange({
                  ...answer,
                  choices: checked ? [...choices, index] : choices.filter((n) => n !== index)
                })
          }
        />
      ) : (
        <Radio className="mt-0.5" value={String(index)} />
      )}
      <span className="min-w-0 flex-1">
        {option.label}
        {option.description ? (
          <span className="block text-xs text-muted-foreground">{option.description}</span>
        ) : null}
      </span>
      {index < 9 ? (
        <Kbd aria-hidden="true" className="bg-transparent font-normal">
          {index + 1}
        </Kbd>
      ) : null}
    </label>
  ))
  const inputProps = {
    disabled,
    'aria-label': question.customAnswer
      ? 'Your own answer'
      : allowNote
        ? custom
          ? 'Your own answer'
          : 'Additional note'
        : title,
    placeholder: choices.length && allowNote ? 'Add a note…' : 'Your answer…',
    autoComplete: 'off',
    'aria-required': question.required && !choices.length,
    value: text,
    onValueChange: (value: string) => onChange({ ...answer, text: value })
  }
  return (
    <div className="grid min-w-0 gap-2">
      <div data-selectable>
        <p id={id} className="font-medium">
          {title}
        </p>
        {description && description !== title ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {kind === 'choice' ? (
        <RadioGroup
          aria-labelledby={id}
          aria-required={question.required}
          className="-mx-2 gap-1"
          disabled={disabled}
          value={String(custom ? options.length : (choices[0] ?? ''))}
          onValueChange={(value) => {
            const index = Number(value)
            if (index === options.length) {
              onChange({ choices: [], text: '', writing: true })
            } else {
              onChange({ ...(custom ? emptyAnswer() : answer), choices: [index] })
            }
          }}
        >
          {rows}
        </RadioGroup>
      ) : kind === 'multi' ? (
        <div role="group" aria-labelledby={id} className="-mx-2 grid gap-1">
          {rows}
        </div>
      ) : null}
      {!options.length || writing ? (
        <div ref={input}>
          {question.secret || numeric ? (
            <Input
              {...inputProps}
              type={question.secret ? 'password' : 'number'}
              min={question.min}
              max={question.max}
              step={kind === 'number' ? 'any' : undefined}
            />
          ) : (
            <Textarea
              {...inputProps}
              rows={1}
              className="block rounded-xl [&_textarea]:block [&_textarea]:max-h-28 [&_textarea]:min-h-10 [&_textarea]:resize-none"
            />
          )}
        </div>
      ) : null}
    </div>
  )
}

function focusAnswer(form: HTMLFormElement) {
  const editor = form.querySelector<HTMLElement>(
    'textarea, input[type="number"], input[type="password"]'
  )
  const selected = form.querySelector<HTMLElement>('[aria-checked="true"]')
  const first = form.querySelector<HTMLElement>('[role="radio"], [role="checkbox"]')
  const target = editor ?? selected ?? first ?? form.querySelector('button')
  target?.focus({ preventScroll: !editor && !selected })
}

function restoreComposerFocus(composer: Element) {
  requestAnimationFrame(() => {
    if (!composer.isConnected || document.activeElement !== document.body) {
      return
    }
    const next = composer.querySelector<HTMLFormElement>('.session-question')
    if (next) {
      focusAnswer(next)
    } else {
      composer
        .querySelector<HTMLElement>('[data-slot="composer-input"]')
        ?.focus({ preventScroll: true })
    }
  })
}

export function QuestionComposer({
  request,
  streamId
}: {
  request: AgentQuestionRequest
  streamId: string
}) {
  const { questions, message } = request
  const [draft, setDraft] = useState<Draft>(
    () =>
      drafts.get(request) ?? {
        step: 0,
        folded: false,
        answers: questions.map(emptyAnswer)
      }
  )
  const { step, folded, answers } = draft
  const question = questions[step]
  const answer = answers[step]
  const [state, setState] = useState<'ready' | 'sending' | 'failed'>('ready')
  const busy = state === 'sending'
  const keys = useAtomValue(shortcutsAtom)
  const formRef = useRef<HTMLFormElement>(null)
  const last = step === questions.length - 1
  const canAdvance =
    !question ||
    (validAnswers([question], [answer]) &&
      !(question.customAnswer === 'append' && answer.writing && !answer.text.trim()))
  const showMessage =
    !questions.length || (!request.async && message !== 'Codex needs your input to continue.')
  useLayoutEffect(() => {
    drafts.set(request, draft)
  }, [request, draft])
  useLayoutEffect(() => {
    const form = formRef.current
    const composer = form?.closest('.session-composer')
    if (!form || !composer) {
      return
    }
    if (
      composer.contains(document.activeElement) &&
      (!request.async || form.contains(document.activeElement))
    ) {
      focusAnswer(form)
    }
    return () => {
      if (form.contains(document.activeElement)) {
        restoreComposerFocus(composer)
      }
    }
  }, [folded, request])

  const change = (next: Answer) => setDraft({ ...draft, answers: answers.with(step, next) })
  const send = async (response: Array<AgentAnswerDto> | null) => {
    if (busy) {
      return
    }
    setState('sending')
    try {
      const resolved = await respondAgentQuestion(streamId, request.requestId, response)
      if (!resolved) {
        setState('failed')
      }
    } catch {
      setState('failed')
    }
  }
  const go = (index: number, next = answers) => {
    if (formRef.current) {
      formRef.current.scrollTop = 0
    }
    setDraft({ step: index, answers: next, folded: false })
    requestAnimationFrame(() => {
      if (formRef.current) {
        focusAnswer(formRef.current)
      }
    })
  }
  const advance = (skip = false) => {
    if (busy || (skip ? question?.required : !canAdvance)) {
      return
    }
    const next = skip ? answers.with(step, emptyAnswer()) : answers
    if (question && !last) {
      go(step + 1, next)
      return
    }
    const values = next.map(({ choices, text }) => ({ choices, text }))
    if (validAnswers(questions, values)) {
      void send(values)
    } else if (skip) {
      void send(null)
    }
  }
  const fold = () => {
    const composer = formRef.current?.closest('.session-composer')
    setDraft({ ...draft, folded: true })
    if (composer) {
      restoreComposerFocus(composer)
    }
  }
  const handleKeys = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || busy) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      fold()
      return
    }
    const target = document.activeElement
    const field = target?.matches('input,textarea')
    if (!field && !event.altKey && !event.metaKey && !event.ctrlKey && /^[1-9]$/.test(event.key)) {
      const row = event.currentTarget.querySelectorAll<HTMLElement>('.session-question-option')[
        Number(event.key) - 1
      ]
      if (row && !event.repeat) {
        event.preventDefault()
        row.querySelector<HTMLElement>('[role="radio"], [role="checkbox"]')?.focus()
        row.click()
      }
      return
    }
    if (field || target?.closest('[role="radio"], [role="checkbox"]')) {
      if (matchesShortcut(event.nativeEvent, keys.submitMessage)) {
        event.preventDefault()
        if (!event.repeat) {
          advance()
        }
      } else if (event.key === 'Enter' && !target?.matches('textarea')) {
        event.preventDefault()
      }
    }
  }
  const dot = (
    <span aria-hidden="true" className="workspace-session-dot" data-status="awaiting_input" />
  )
  if (folded) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="session-question-resume min-w-0 justify-start text-xs"
        onClick={() => go(step)}
      >
        {dot}
        <span className="min-w-0 flex-1 truncate text-left">{question?.title || message}</span>
        <span className="text-muted-foreground">Resume</span>
        <ChevronDownIcon className="size-3.5 rotate-180" />
      </Button>
    )
  }
  return (
    <form
      ref={formRef}
      aria-label="Agent questions"
      className={cn(
        composerSurfaceClassName,
        'session-question gap-2 text-sm leading-5 [overflow-wrap:anywhere]'
      )}
      data-blocking={!request.async || undefined}
      onKeyDownCapture={handleKeys}
      onSubmit={(event) => {
        event.preventDefault()
        advance()
      }}
    >
      <div className="flex shrink-0 items-center gap-2 px-2 text-xs text-muted-foreground">
        {dot}
        <span className="truncate">
          {request.async ? 'Optional question' : 'Waiting for input'}
        </span>
        {questions.length > 1 ? (
          <span className="shrink-0 tabular-nums">
            {step + 1} / {questions.length}
          </span>
        ) : null}
        {question && !request.async ? (
          <span className="hidden @sm:inline">· {question.required ? 'Required' : 'Optional'}</span>
        ) : null}
        <Button
          className="-mr-1 ml-auto gap-1"
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={fold}
        >
          Later <ChevronDownIcon className="size-3.5" />
        </Button>
      </div>
      <div className="session-question-body" key={step} aria-live="polite">
        {showMessage && message ? (
          <p data-selectable className="whitespace-pre-wrap">
            {message}
          </p>
        ) : null}
        {question ? (
          <Question question={question} answer={answer} onChange={change} disabled={busy} />
        ) : null}
        {state === 'failed' ? (
          <p role="alert" className="text-xs text-destructive-foreground">
            Could not send your answer. Try again.
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {step > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => go(step - 1)}
          >
            <ChevronRightIcon className="size-3.5 rotate-180" />
            Back
          </Button>
        ) : null}
        {question?.allowNote && answer.choices.length && !answer.writing ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-muted-foreground"
            disabled={busy}
            onClick={() => change({ ...answer, writing: true })}
          >
            Add note
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {!question || !question.required ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-full text-muted-foreground"
              disabled={busy}
              onClick={() => (question ? advance(true) : void send(null))}
            >
              {question ? 'Skip' : 'Decline'}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            className="rounded-full px-4 before:rounded-full"
            disabled={!canAdvance || busy}
          >
            {!question ? 'Confirm' : last ? 'Submit' : 'Next'}
          </Button>
        </div>
      </div>
    </form>
  )
}

export function QuestionResult({ result }: { result: Result }) {
  return (
    <div
      data-chat-row={result.requestId}
      className="grid gap-2 border-l-2 pl-3 text-sm [overflow-wrap:anywhere]"
    >
      {result.message ? <p>{result.message}</p> : null}
      {result.answers.map(({ title, answer }, i) => (
        <div key={i}>
          <p className="text-muted-foreground">{title}</p>
          {answer ? <p className="whitespace-pre-wrap">{answer}</p> : null}
        </div>
      ))}
      {result.outcome !== 'answered' || !result.answers.length ? (
        <p className="text-xs text-muted-foreground">
          {
            {
              skipped: 'Skipped',
              declined: 'Declined',
              cancelled: 'Cancelled',
              answered: 'Confirmed'
            }[result.outcome]
          }
        </p>
      ) : null}
    </div>
  )
}
