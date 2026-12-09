import type { MessageRecord, SkillInput } from '../../shared/types.ts'
import { CeteError } from '../errors.ts'
import { redactSecrets } from '../memory/extraction.ts'

export interface SkillDraft {
  name: string
  description: string
  triggers: string[]
  tags: string[]
  instructions: string
  inputs: SkillInput[]
  outputFormat: string
  validation: string[]
}

export const SKILL_DRAFT_SYSTEM_PROMPT = [
  'You are extracting a reusable Skill (standard operating procedure) from a conversation excerpt.',
  'Respond in the same language as the conversation. Output ONLY a valid JSON object matching this schema:',
  '{',
  '  "name": string (short skill name, <= 40 chars),',
  '  "description": string (1-sentence summary of when to use this skill, <= 160 chars),',
  '  "triggers": string[] (3-6 short trigger phrases or keywords users might say),',
  '  "tags": string[] (2-5 short tags),',
  '  "inputs": [{ "name": string, "description": string, "required": boolean }],',
  '  "instructions": string (clear numbered step-by-step reusable instructions in Markdown),',
  '  "outputFormat": string (expected output structure or template),',
  '  "validation": string[] (2-5 concrete quality checks)',
  '}',
  'CRITICAL PRIVACY & GENERALIZATION RULES:',
  '- Abstract concrete customer names, local file paths, credentials, tokens, dates, and one-off data into generic input parameters.',
  '- Never include secrets, API keys, passwords, or private personal identifiers in the generated skill.',
].join('\n')

export function buildSkillDraftPrompt(messages: MessageRecord[], hint?: string): string {
  const excerpt = messages
    .slice(-12)
    .map(m => {
      const who = m.role === 'user' ? 'User' : (m.senderName || 'Bot')
      const safe = redactSecrets(m.text)
      const clipped = safe.length > 1500 ? `${safe.slice(0, 1500)}…` : safe
      return `[${who}]: ${clipped}`
    })
    .join('\n\n')
  const hintBlock = hint?.trim() ? `\n\n用户补充要求：${hint.trim()}` : ''
  // Final unified local redaction pass across the ENTIRE prompt
  return redactSecrets(`请将以下对话中验证有效的工作方法沉淀为一个可复用技能：\n\n${excerpt}${hintBlock}`)
}

export function parseSkillDraft(rawText: string): SkillDraft {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>
  } catch {
    throw new CeteError('模型未返回可用的技能草稿 JSON，请重试或手动填写。', 'CETE_RUN_FAILED')
  }
  const name = redactSecrets(String(parsed.name ?? '').trim()).slice(0, 80)
  const instructions = redactSecrets(String(parsed.instructions ?? '').trim()).slice(0, 20_000)
  if (!name || !instructions) {
    throw new CeteError('模型返回的技能草稿缺少名称或执行步骤。', 'CETE_RUN_FAILED')
  }
  const description = redactSecrets(String(parsed.description ?? '').trim()).slice(0, 200)
  const toList = (val: unknown, max = 12, maxLen = 120): string[] =>
    Array.isArray(val)
      ? [...new Set(val.map(x => redactSecrets(String(x ?? '').trim()).slice(0, maxLen)).filter(Boolean))].slice(0, max)
      : []
  const inputs: SkillInput[] = Array.isArray(parsed.inputs)
    ? parsed.inputs
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map(x => ({
        name: redactSecrets(String(x.name ?? '').trim()).slice(0, 80),
        ...(String(x.description ?? '').trim() ? { description: redactSecrets(String(x.description).trim()).slice(0, 200) } : {}),
        ...(x.required ? { required: true } : {}),
      }))
      .filter(x => Boolean(x.name))
      .slice(0, 12)
    : []
  const outputFormat = redactSecrets(String(parsed.outputFormat ?? '').trim()).slice(0, 4000)

  return {
    name,
    description,
    triggers: toList(parsed.triggers, 12, 80),
    tags: toList(parsed.tags, 8, 40),
    instructions,
    inputs,
    outputFormat,
    validation: toList(parsed.validation, 10, 200),
  }
}
