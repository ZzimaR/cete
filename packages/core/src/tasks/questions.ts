import { CeteError } from '../errors.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'

function field(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
      value.includes('\0') || containsSecretPattern(value)) {
    throw new CeteError('问题或答复为空、过长或含疑似密钥，请检查后再提交。', 'CETE_INVALID_ARGS')
  }
  return value.trim()
}

export function parseQuestion(input: Record<string, unknown>) {
  const question = field(input.question, 800)
  const choices = input.options === undefined ? [] : input.options
  if (!Array.isArray(choices) || choices.length > 6) {
    throw new CeteError('最多提供六个选项。', 'CETE_INVALID_ARGS')
  }
  const options = choices.map(value => field(value, 160))
  if (new Set(options).size !== options.length) throw new CeteError('选项不能重复。', 'CETE_INVALID_ARGS')
  return { question, options }
}

export function parseAnswer(value: unknown) {
  return field(value, 2000)
}
