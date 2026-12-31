import { useLayoutEffect, useRef } from 'react'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { legacySessionId } from '@cete/contracts/sessions/catalog.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { Conversation } from '../conversation/useRunStream.ts'
import type { WorkSession, WorkSessions } from './useWorkSessions.ts'

type SavedDraft = {
  key: string
  text: string
  current?: boolean
  title?: string
  createdAtMs?: number
  clean?: boolean
  readOnly?: boolean
  projectSource?: string
  folderId?: string
  confirmedId?: string
}
const temporary = /^draft:\d{1,10}(?:-\d{1,10}){3}$/
const named = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const storageKey = (bot: PublicBotRecord) => 'cete.drafts.v1:' + bot.id + ':' + bot.createdAtMs

// Never persist attachments, credentials, local paths, or a partially typed credential.
function safe(text: string) {
  return text.length <= 32_768 && !containsSecretPattern(text) &&
    !/(?:\b(?:sk-|gh[pousr]_|AKIA|AIza|Bearer\s)|(?:secret|password|passwd|token|api[_-]?key|密钥|密码)["']?\s*[:=：]|-----BEGIN|:\/\/[^/\s]+@|data:[^;]+;base64,)/i.test(text) &&
    !/(?:[a-z]:[\\/]|\\\\|file:\/|(?:^|[\s"'(])(?:~|\.\.?)?\/[^\s/])/i.test(text)
}

function read(bot: PublicBotRecord): SavedDraft[] {
  try {
    const entries = JSON.parse(localStorage.getItem(storageKey(bot)) ?? '[]')
    if (!Array.isArray(entries)) return []
    return entries.filter(row => row && typeof row.key === 'string' &&
      (temporary.test(row.key) || named.test(row.key) || row.key === legacySessionId(bot.id)) &&
      typeof row.text === 'string' && row.text.trim() && safe(row.text) &&
      (row.title === undefined || (typeof row.title === 'string' && row.title.length <= 160 && safe(row.title))) &&
      (row.folderId === undefined || row.folderId === '' || (typeof row.folderId === 'string' && named.test(row.folderId))) &&
      (row.projectSource === undefined || (typeof row.projectSource === 'string' && named.test(row.projectSource))) &&
      (row.confirmedId === undefined || (typeof row.confirmedId === 'string' && named.test(row.confirmedId))))
  } catch { return [] }
}

// Drafts stay in the app's own profile. A target that was deleted and made again starts with a new key.
export function usePersistedDrafts(
  bots: PublicBotRecord[], sessions: WorkSessions,
  conversation: Pick<Conversation, 'draftTexts' | 'setTextForId' | 'attachmentsById'>,
) {
  const loaded = useRef(new Set<string>())
  const owners = useRef(new Map<string, string>())
  const previous = useRef(new Map<string, string>())
  const { draftTexts, setTextForId, attachmentsById } = conversation
  const { drafts, selections, catalog, restoreDrafts } = sessions
  useLayoutEffect(() => {
    if (!bots.length) return
    try {
      const restored: WorkSession[] = []
      const selected = new Map<string, string>()
      const byTarget = new Map<string, SavedDraft[]>()
      for (const bot of bots) {
        owners.current.set(legacySessionId(bot.id), bot.id)
        const key = storageKey(bot)
        if (loaded.current.has(key)) continue
        loaded.current.add(key)
        for (const row of read(bot)) {
          owners.current.set(row.key, bot.id)
          setTextForId(row.key, row.text)
          if (!temporary.test(row.key)) continue
          if (row.current === true) selected.set(bot.id, row.key)
          const at = Number.isSafeInteger(row.createdAtMs) ? row.createdAtMs! : Date.now()
          restored.push({
            id: row.key, targetId: bot.id, title: row.title ?? '', draft: true, legacy: false,
            ...(row.readOnly === true && { permission: 'read-only' as const }),
            contextMode: row.clean === true ? 'clean' : 'standard', confirmedId: row.confirmedId, projectSource: row.projectSource, folderId: row.folderId,
            createdAtMs: at, updatedAtMs: at, messageCount: 0,
          })
        }
      }
      if (restored.length) restoreDrafts(restored, selected)
      const provisional = new Map(drafts.map(row => [row.id, row]))
      for (const [target, rows] of catalog) for (const row of rows) owners.current.set(row.id, target)
      for (const [key, text] of draftTexts) {
        const draft = provisional.get(key)
        if (temporary.test(key) && !draft) continue
        const target = draft?.targetId ?? owners.current.get(key)
        if (!target || !text.trim() || !safe(text) || attachmentsById.get(key)?.length) continue
        if (draft && !safe(draft.title)) continue
        const entries = byTarget.get(target) ?? []
        entries.push(draft ? {
          key, text, title: draft.title, createdAtMs: draft.createdAtMs, clean: draft.contextMode === 'clean',
          readOnly: draft.permission === 'read-only' || undefined,
          current: selections.get(target) === key, confirmedId: draft.confirmedId, projectSource: draft.projectSource, folderId: draft.folderId,
        } : { key, text })
        byTarget.set(target, entries)
      }
      for (const bot of bots) {
        const key = storageKey(bot)
        const value = JSON.stringify(byTarget.get(bot.id) ?? [])
        if (value === (previous.current.get(key) ?? '[]')) continue
        if (value === '[]') localStorage.removeItem(key)
        else localStorage.setItem(key, value)
        previous.current.set(key, value)
      }
    } catch { /* Storage disabled/full. Keep the in-memory draft. */ }
  }, [bots, drafts, selections, catalog, restoreDrafts, draftTexts, attachmentsById, setTextForId])
}
