import { defaultProject } from '@cete/contracts/projects.ts'
import { quotesOf } from '@cete/contracts/quote.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { localConsent, statementView } from './source.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'
import { confidential, forget, projectField, restrictHistory } from './decision.ts'
import { isOneOff } from '../learning/extraction.ts'
import { codaEnabled } from './request.ts'
import { correctedQuotes } from './reader.ts'
import type { CeteMemoryService } from '../service.ts'

// Explicit storage and calendar operations keep the existing editable record
// lifecycle. Other statements are indexed as references, never copied into
// permanent notes or promoted to standing instructions.
const command = /^(?:请)?(?:记住|记一下|(?:明天|后天|今天)?提醒我|更正[：:，, ]|纠正[：:，, ]|(?:please )?(?:remember|remind me|correction(?=:))\b)/iu
const tentativeCommand = /如果|假如|举例|转述|也许|可能|\b(?:said|maybe|if|unless|might|imagine|suppose)\b/iu
const roomRemember = /^(?:@\S+\s+)*(?:请)?(?:记住|记一下|(?:please )?remember\b)[：:，,\s]+(.+)$/iu
const roomForget = /^(?:@\S+\s+)*(?:请)?(?:忘记|忘掉|撤回|别再记住|删除记忆|(?:please )?(?:forget|withdraw)\b)[：:,， ]*(.+?)[。.!！]*$/iu

export function writeLocal(db: CeteMemoryService, bot: string, session: string | undefined,
  message: MessageRecord, projectId: string | undefined, history: () => MessageRecord[], local: boolean) {
  const text = message.text.trim()
  if (!localConsent(message, bot, Date.now())) return 0
  const target = forget.exec(text)?.[1]?.trim()
  if (!target) {
    const view = statementView(message)
    if (!view) return 0
    const structured = text.split(/(?<=[。；;\n])/u).filter(c => c.trim()).every(c => projectField(c)?.value)
    if (command.test(text) && tentativeCommand.test(text)) return 0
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

/**
 * Lightweight zero-model local write for rooms:
 * - Never indexes ordinary room discussion (avoids polluting shared consensus).
 * - Responds only to explicit "Remember ..." and "Forget ..." commands,
 *   always creating pending suggestions for user confirmation.
 */
export function writeLocalRoom(
  db: CeteMemoryService,
  roomId: string,
  session: string | undefined,
  message: MessageRecord,
  projectId: string | undefined,
): number {
  const text = message.text.trim()
  if (!text || text.length > 800 || message.status !== 'done' || message.role !== 'user' ||
      message.dmFromBotId || message.handoffObjective || message.reviewTaskId ||
      message.attachments?.length || quotesOf(message).length ||
      containsSecretPattern(text) || confidential.test(text) || restrictHistory(text) || isOneOff(text)) {
    return 0
  }

  const normalize = (s: string) => s.trim()
    .replace(/^(?:@\S+\s+)*(?:请)?(?:记住|记一下|remember)\s*[:：,，]?\s*/iu, '')
    .replace(/[。.!！；;]+$/u, '')
    .toLowerCase()

  const forgetTarget = roomForget.exec(text)?.[1]?.trim()
  if (forgetTarget) {
    const needle = normalize(forgetTarget)
    if (needle.length < 2) return 0
    const active = db.list({ scope: 'room', scopeId: roomId, availability: 'current', limit: 200 })
      .filter(r => !r.projectId || r.projectId === projectId)
    const held = db.pendingChangeIds(active)
    const matches = active.filter(r => !held.has(r.id) && normalize(r.content).includes(needle)).slice(0, 4)
    for (const record of matches) {
      db.create({
        scope: 'room', scopeId: roomId, projectId: record.projectId, type: record.type,
        content: record.content, targetMemoryId: record.id, previousContent: record.content,
        status: 'pending', suggestedAction: 'archive',
        sourceConversationId: roomId, sourceMessageId: message.id, sourceSessionId: session,
      })
    }
    return matches.length
  }

  const body = roomRemember.exec(text)?.[1]?.trim()
  if (!body || body.length < 2 || tentativeCommand.test(text) ||
      /[?？]$/u.test(body) || /[“”「」"]|^\s*\x60\x60\x60/u.test(body)) {
    return 0
  }
  const project = defaultProject({ scope: 'room', dmOnly: false, type: 'decision' }, projectId)
  const match = db.matchPendingOrActive('room', roomId, body, undefined, false, project)
  if (match === 'same') return 0
  db.create({
    scope: 'room', scopeId: roomId, projectId: project, type: 'decision', content: body,
    status: 'pending', suggestedAction: 'add',
    ...(typeof match === 'object' ? { targetMemoryId: match.id, previousContent: match.content } : {}),
    sourceConversationId: roomId, sourceMessageId: message.id, sourceSessionId: session,
  })
  return 1
}
