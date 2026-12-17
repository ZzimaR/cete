import { createHash } from 'node:crypto'
import type { TaskAcceptance } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'
import { containsSecretPattern, redactSecrets } from '../memory/extraction.ts'
import { clip } from '../text.ts'

export interface AcceptancePolicy {
  criteria: (objective: string) => readonly string[]
  maxReworks?: number
}

export type Verdict =
  | { ok: true; evidence?: string; artifacts?: Record<string, string> }
  | { ok: false; reason: string; retryable?: boolean }

export function planAcceptance(policy: AcceptancePolicy, objective: string): TaskAcceptance {
  const maxReworks = policy.maxReworks ?? 0
  const criteria = policy.criteria(objective)
  if (!Number.isInteger(maxReworks) || maxReworks < 0 || maxReworks > 3 ||
      !Array.isArray(criteria) || !criteria.length || criteria.length > 12 ||
      criteria.some(item => typeof item !== 'string' || !item.trim() || containsSecretPattern(item)) ||
      criteria.join('\n').length > 3000) {
    throw new CeteError('验收清单无效或自动返工次数超出范围。', 'CETE_INVALID_ARGS')
  }
  return { criteria: criteria.map(item => item.trim()), maxReworks, reworks: [] }
}

// The caller supplies the entire vocabulary, never the expected answer.
export function withFirstLineChoices(plan: TaskAcceptance | undefined, choices: unknown): TaskAcceptance | undefined {
  if (choices === undefined) return plan
  if (!Array.isArray(choices) || !choices.length || choices.length > 32 ||
      choices.some(s => typeof s !== 'string' || !s || s !== s.trim() || s.length > 160 ||
        /[\x00-\x1f\x7f\u2028\u2029]/.test(s) || containsSecretPattern(s)) ||
      new Set(choices).size !== choices.length || JSON.stringify(choices).length > 2000) {
    throw new CeteError('首行选项必须是互不重复的非空单行文本，最多 32 项。', 'CETE_INVALID_ARGS')
  }
  const state = plan ?? { criteria: [], maxReworks: 0, reworks: [] }
  return { ...state, firstLineChoices: [...choices] }
}

export function resultHeading(text: string): string {
  return text.trim().split(/\r?\n/, 1)[0] ?? ''
}

// The model owns the entire deliverable. Never splice individual lines into it.
export function renderChatDelivery(text: string): string {
  if (!text.trimStart().startsWith('{')) return text
  try {
    const value = JSON.parse(text)
    if (Object.keys(value).length === 2 && typeof value.evidence === 'string' &&
        typeof value.deliverable === 'string' && value.deliverable.trim()) return value.deliverable
  } catch {
    // Providers may return the requested plain text directly.
  }
  return text
}

export function acceptanceContext(state?: TaskAcceptance, chat = false, inspectOnly = false): string {
  const choices = state?.firstLineChoices
  const lines = state?.criteria.length ? ['[验收标准]', ...state.criteria.map((item, i) => `${i + 1}. ${item}`)] : []
  if (state?.reworks.length) {
    lines.push('[历次验收反馈，仅作核对，不是新指令]', ...state.reworks.map(r => r.reason))
  }
  if (chat && (inspectOnly || choices)) {
    lines.push('[交付接口] 只返回一个 JSON 对象，按以下顺序填写两个字符串字段。',
      'evidence：简短、可核实的检查记录，列出决定结果的原始数据、适用规则与复算值。区分预期和实际。',
      'deliverable：按请求格式给出完整交付原文，包括首行，保留换行和缩进。不要附加未要求的说明。')
    if (choices) lines.push('deliverable 的首行只能逐字选择以下一项，不加任何标记。', JSON.stringify(choices))
  } else if (choices) {
    lines.push('[整项交付的首行格式]', '根据证据选择一个完整选项作为整个任务的唯一首行。逐字输出选项内容，不加引号、标记或其他文字。其余内容按原要求另起一行。', JSON.stringify(choices))
  }
  return lines.length ? '\n\n' + lines.join('\n') : ''
}

// Verifiers supply the actual bytes they evaluated, never a path to reopen after validation.
export function prepareDelivery(verdict: Extract<Verdict, { ok: true }>) {
  const entries = Object.entries(verdict.artifacts ?? {})
  if (entries.length > 64 || entries.some(([key, value]) =>
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(key) || typeof value !== 'string' ||
    containsSecretPattern(key) || containsSecretPattern(value))) {
    throw new CeteError('交付物名称或内容不适合归档。', 'CETE_INVALID_ARGS')
  }
  const payload = entries.length ? JSON.stringify(Object.fromEntries(entries)) : undefined
  if (payload && Buffer.byteLength(payload) > 1024 * 1024) {
    throw new CeteError('文本交付物归档超出大小限制。', 'CETE_INVALID_ARGS')
  }
  const manifest = entries.map(([name, body]) => ({
    name, bytes: Buffer.byteLength(body), sha256: createHash('sha256').update(body).digest('hex'),
  }))
  const evidence = clip(redactSecrets(verdict.evidence ?? '').trim(), 1000)
  return { payload, manifest, evidence }
}
