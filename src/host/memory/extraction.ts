import type {
  MemoryRecord,
  MemoryScope,
  MemorySuggestionAction,
  MemoryType,
  MessageRecord,
} from '../../shared/types.ts'

export interface ExtractedMemorySuggestion {
  action: MemorySuggestionAction
  scope: MemoryScope
  type: MemoryType
  content: string
  targetMemoryId?: string
  previousContent?: string
  importance: number
  tags?: string[]
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{30,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i,
  /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9._/+=-]{10,}/i,
]

const TRIVIAL_CHAT_RE = /^(?:好(?:的|哒|嘞)?|行|ok|okay|yes|no|嗯+|谢谢|感谢|明白|了解|收到|继续|再试试|你好|嗨|hi|hello|thanks?|thx)[。！!?.？\s]*$/i

const DURABLE_SIGNAL_RE = /(?:以后|记住|默认|不要|别再|必须|始终|总是|偏好|习惯|喜欢|规范|约定|要求|决定|改用|切换|迁移|放弃|不再使用|统一用|优先|技术栈|架构|背景|原则|结论|always|never|prefer|remember|default|decided|migrated|switch(?:ed)? to|stop using|from now on|convention|constraint)/i

export function containsSecretPattern(text: string): boolean {
  if (!text) return false
  return SECRET_PATTERNS.some(re => re.test(text))
}

/**
 * Deterministically redact potential API keys, tokens, passwords, and private keys
 * locally BEFORE sending text to any background model.
 */
export function redactSecrets(text: string): string {
  if (!text) return ''
  let out = text
  out = out.replace(/-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END\s+[A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
  out = out.replace(/-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]')
  out = out.replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[REDACTED_TOKEN]')
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_KEY]')
  out = out.replace(/\bAIza[0-9A-Za-z_-]{30,}\b/g, '[REDACTED_KEY]')
  out = out.replace(/\bBearer\s+[A-Za-z0-9._-]{20,}\b/gi, 'Bearer [REDACTED_TOKEN]')
  out = out.replace(/((?:api[_-]?key|secret|password|passwd|access[_-]?token)\s*[:=]\s*['"]?)[A-Za-z0-9._/+=-]{10,}/gi, '$1[REDACTED]')
  return out
}

/**
 * Local heuristic pre-filter to avoid firing background LLM calls on trivial chatter.
 */
export function shouldAttemptMemoryExtraction(userText: string, replies: MessageRecord[]): boolean {
  const cleanUser = String(userText ?? '').trim()
  if (!cleanUser || cleanUser.length < 8) return false
  if (TRIVIAL_CHAT_RE.test(cleanUser)) return false
  if (containsSecretPattern(cleanUser)) return false
  if (DURABLE_SIGNAL_RE.test(cleanUser)) return true

  // Multi-speaker room discussions that produced substantial consensus may contain project decisions
  const totalReplyChars = replies.reduce((sum, r) => sum + (r.status === 'done' ? r.text.length : 0), 0)
  if (replies.length >= 2 && totalReplyChars >= 240 && cleanUser.length >= 20) return true

  return false
}

export const MEMORY_EXTRACTION_SYSTEM_PROMPT = [
  'You are a careful memory curator for a multi-agent workspace.',
  'Inspect the latest conversation exchange and the list of existing active memories.',
  'Extract AT MOST 2 durable, high-value memory updates (stable user preferences, explicit decisions, constraints, or project facts).',
  'Output ONLY a JSON object: { "suggestions": [ ... ] }.',
  'Each item in "suggestions" must follow this schema:',
  '{',
  '  "action": "ADD" | "UPDATE" | "MERGE" | "ARCHIVE",',
  '  "scope": "user" | "bot" | "room",',
  '  "type": "preference" | "fact" | "decision" | "constraint" | "summary",',
  '  "content": string (concise, self-contained statement <= 200 chars in the conversation language),',
  '  "targetMemoryId": string (REQUIRED for UPDATE / MERGE / ARCHIVE; must match an existing memory id from the list),',
  '  "importance": integer 1..5,',
  '  "tags": string[] (0-4 short tags)',
  '}',
  'STRICT RULES:',
  '- Return { "suggestions": [] } if nothing is clearly durable and worth remembering.',
  '- Use UPDATE when a new decision/preference contradicts or replaces an existing memory (e.g., migrated from Vue to React).',
  '- Use MERGE when new information refines an existing memory.',
  '- Use ARCHIVE when an existing memory is explicitly declared obsolete.',
  '- NEVER extract passwords, API keys, tokens, secrets, or transient one-off task details.',
  '- Use scope "user" ONLY for global user preferences across all bots; use "room" for project-channel facts/decisions; use "bot" for role-specific working preferences.',
].join('\n')

export function buildMemoryExtractionPrompt(options: {
  isRoom: boolean
  allowBotScope?: boolean
  conversationName: string
  userText: string
  replies: MessageRecord[]
  existingMemories: MemoryRecord[]
}): string {
  const existingBlock = options.existingMemories.length === 0
    ? '(无已有记忆)'
    : options.existingMemories
      .slice(0, 30)
      .map(m => `- [${m.id}] (${m.scope}/${m.type}) ${m.content}`)
      .join('\n')

  const replyExcerpt = options.replies
    .filter(r => r.status === 'done' && r.text.trim())
    .slice(0, 6)
    .map(r => `[${r.senderName || 'Bot'}]: ${r.text.slice(0, 800)}`)
    .join('\n\n')

  const roomScopes = options.allowBotScope === false ? 'user, room' : 'user, room, bot'
  const prompt = [
    `会话类型：${options.isRoom ? `项目频道「${options.conversationName}」（可用作用域: ${roomScopes}）` : `单聊「${options.conversationName}」（可用作用域: user, bot）`}`,
    '',
    '## 已有相关记忆',
    existingBlock,
    '',
    '## 本轮用户输入',
    options.userText.slice(0, 1500),
    '',
    '## 本轮智能体回复摘要',
    replyExcerpt || '(无)',
  ].join('\n')

  // Final unified local redaction pass across the ENTIRE prompt (existing memories, names, user text, replies)
  return redactSecrets(prompt)
}

export function parseExtractionSuggestions(
  rawText: string,
  existingById: Map<string, MemoryRecord>,
  allowedScopes: Set<MemoryScope>,
): ExtractedMemorySuggestion[] {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    return []
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
      ? (parsed as { suggestions: unknown[] }).suggestions
      : [])

  const out: ExtractedMemorySuggestion[] = []
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const rawAction = String(rec.action ?? 'ADD').trim().toUpperCase()
    if (rawAction === 'IGNORE') continue
    const action: MemorySuggestionAction | null =
      rawAction === 'ADD' ? 'add'
        : rawAction === 'UPDATE' ? 'update'
          : rawAction === 'MERGE' ? 'merge'
            : rawAction === 'ARCHIVE' ? 'archive'
              : null
    if (!action) continue

    const content = String(rec.content ?? '').trim().slice(0, 400)
    if (!content && action !== 'archive') continue
    if (containsSecretPattern(content)) continue

    let targetMemoryId: string | undefined
    let previousContent: string | undefined
    let scope = String(rec.scope ?? '').trim() as MemoryScope

    if (action === 'update' || action === 'merge' || action === 'archive') {
      const tid = String(rec.targetMemoryId ?? '').trim()
      const target = tid ? existingById.get(tid) : undefined
      if (!target) {
        if (action === 'archive') continue
        // Fallback to ADD if target memory does not exist
        targetMemoryId = undefined
      } else {
        targetMemoryId = target.id
        previousContent = target.content
        scope = target.scope
      }
    }

    if (!allowedScopes.has(scope)) {
      scope = allowedScopes.has('room') ? 'room' : allowedScopes.has('bot') ? 'bot' : 'user'
    }

    const rawType = String(rec.type ?? 'fact').trim()
    const type: MemoryType =
      rawType === 'preference' || rawType === 'fact' || rawType === 'decision' || rawType === 'constraint' || rawType === 'summary'
        ? rawType
        : 'fact'

    const rawImp = Number(rec.importance)
    const importance = Number.isFinite(rawImp) ? Math.min(Math.max(Math.round(rawImp), 1), 5) : 3
    const tags = Array.isArray(rec.tags)
      ? [...new Set(rec.tags.map(t => String(t ?? '').trim().slice(0, 40)).filter(Boolean))].slice(0, 4)
      : undefined

    out.push({
      action: targetMemoryId ? action : 'add',
      scope,
      type,
      content: content || (previousContent ? `归档过时记忆：${previousContent}` : ''),
      ...(targetMemoryId ? { targetMemoryId } : {}),
      ...(previousContent ? { previousContent } : {}),
      importance,
      ...(tags && tags.length > 0 ? { tags } : {}),
    })
    if (out.length >= 2) break
  }
  return out
}
