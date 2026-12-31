import { localConsent, statementView } from './coda-source.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'
import { forget, projectField } from './atlas-decision.ts'
import { codaEnabled } from './coda.ts'
import { correctedQuotes } from './atlas-reader.ts'
import type { CeteMemoryService } from './service.ts'

// Explicit storage and calendar operations keep the existing editable record
// lifecycle. Other statements are indexed as references, never copied into
// permanent notes or promoted to standing instructions.
const command = /^(?:请)?(?:记住|记一下|(?:明天|后天|今天)?提醒我|更正[：:，, ]|纠正[：:，, ]|(?:please )?(?:remember|remind me|correction(?=:))\b)/iu

export function writeLocal(db: CeteMemoryService, bot: string, session: string | undefined,
  message: MessageRecord, projectId: string | undefined, history: () => MessageRecord[], local: boolean) {
  const text = message.text.trim()
  if (!localConsent(message, bot, Date.now())) return 0
  const target = forget.exec(text)?.[1]?.trim()
  if (!target) {
    const view = statementView(message)
    if (!view) return 0
    const structured = text.split(/(?<=[。；;\n])/u).filter(c => c.trim()).every(c => projectField(c)?.value)
    if (command.test(text) && /如果|假如|举例|转述|也许|可能|\b(?:said|maybe|if|unless|might|imagine|suppose)\b/iu.test(text)) return 0
    if (view === text && (command.test(text) || structured)) {
      return db.agreements.record('bot', bot, message.id, text, false, undefined, undefined, undefined, 'fact', session, projectId)
    }
    return local && codaEnabled() ? db.coda.remember(bot, session ?? '', projectId, message) : 0
  }
  if (target.length < 2) return 0
  const key = projectField(target)
  const normalize = (s: string) => s.trim().replace(/^(?:请)?(?:记住|remember)\s*[:：,，]?\s*/iu, '').replace(/[。.!！；;]+$/u, '').toLowerCase()
  const needle = normalize(target)
  if (needle.length < 2) return 0
  const scope = session ?? ''
  const pointers = local ? db.coda.pointers(bot, scope, projectId) : undefined
  const protectedIds = db.sources.protectedIds(bot, scope)
  const matches = db.sources.records(bot, Date.now(), scope, { id: projectId }).flatMap(record => {
    if (record.projectId !== projectId || !db.agreements.has(record.id) && !db.history(record.id).length) return []
    const clauses = record.content.split(/(?<=[。；;!\n！])/u)
    const parts = clauses.filter(c => normalize(c) === needle || key && !key.value && projectField(c)?.key === key.key)
    if (!parts.length && !normalize(record.content).includes(needle)) return []
    return [{ record, clauses, parts }]
  })
  // Re-read only authorized sources. A single exact withdrawal leaves an ID
  // tombstone. Ambiguous changes use the same review UI as saved records.
  const referenced = pointers?.size ? history().flatMap(m => {
    const p = pointers.get(m.id)
    if (!p || protectedIds.has(m.id) || !localConsent(m, bot, Date.now()) ||
        !db.coda.resolve(p, bot, scope, projectId, m)) return []
    const content = statementView(m).trim()
    return normalize(content).includes(needle) ? [{ m, content }] : []
  }) : []
  if (!matches.length && referenced.length === 1 && normalize(referenced[0]!.content) === needle) {
    db.coda.forget(bot, scope, referenced[0]!.m.id)
    return 1
  }
  for (const { m, content } of referenced) {
    const record = db.create({ scope: 'bot', scopeId: bot, dmOnly: true, projectId, sourceConversationId: bot,
      sourceMessageId: m.id, sourceSessionId: session, type: 'fact', content })
    matches.push({ record, clauses: [content], parts: [] })
  }
  if (matches.length === 1 && matches[0]!.parts.length === 1) {
    const { record, clauses, parts } = matches[0]!
    const retired = correctedQuotes(db, [record]).get(record.id)?.spans ?? []
    let offset = 0
    const rest = clauses.filter(c => {
      const start = offset
      offset += c.length
      return !parts.includes(c) && !retired.some(([a, b]) => a < offset && b > start)
    }).join('').trim()
    db.update(record.id, { expectedUpdatedAtMs: record.updatedAtMs, ...(rest ? { content: rest, tags: [] } : { status: 'archived' }) })
    return 1
  }
  for (const { record } of matches) {
    db.create({ scope: 'bot', scopeId: bot, dmOnly: true, projectId, sourceConversationId: bot,
      sourceMessageId: message.id, sourceSessionId: session, type: record.type, content: record.content,
      targetMemoryId: record.id, previousContent: record.content, status: 'pending', suggestedAction: 'archive' })
  }
  return matches.length
}
