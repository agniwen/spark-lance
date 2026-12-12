import type { AgentAnswerDto, AgentQuestionDto } from './contract'

export function validAnswers(
  questions: Array<AgentQuestionDto>,
  answers: Array<AgentAnswerDto>
): boolean {
  if (answers.length !== questions.length) {
    return false
  }
  let answered = false
  for (const [i, question] of questions.entries()) {
    const { choices, text } = answers[i]
    if (!choices.length && !text.trim()) {
      if (question.required) {
        return false
      }
      continue
    }
    answered = true
    const { kind, min, max, options } = question
    if (
      choices.some((n) => !Number.isInteger(n) || n < 0 || n >= options.length) ||
      new Set(choices).size !== choices.length
    ) {
      return false
    }
    if (kind === 'choice' || kind === 'multi') {
      if (
        text.trim() &&
        ((!question.allowNote && !question.customAnswer) ||
          (question.customAnswer === 'replace' && choices.length > 0) ||
          (question.customMin !== undefined && Array.from(text).length < question.customMin) ||
          (question.customMax !== undefined && Array.from(text).length > question.customMax))
      ) {
        return false
      }
      if (kind === 'choice' && choices.length > 1) {
        return false
      }
    }
    const value =
      kind === 'multi' || kind === 'choice'
        ? choices.length
        : kind === 'text'
          ? Array.from(text).length
          : Number(text)
    if (
      !Number.isFinite(value) ||
      (kind === 'integer' && !Number.isInteger(value)) ||
      (min !== undefined && value < min) ||
      (max !== undefined && value > max)
    ) {
      return false
    }
  }
  return answered || !questions.length
}
