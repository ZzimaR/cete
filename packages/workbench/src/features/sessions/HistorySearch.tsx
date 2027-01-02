import { Notice } from '../../components/ui/Notice.tsx'
import { displayBotName, displayError, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ceteApi } from '../../api/index.ts'
import type { HistorySearchHit, MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'

type SearchResult = HistorySearchHit & { sessionTitle?: string }

function highlightMatch(text: string, needle: string): ReactNode {
  const trimmed = needle.trim()
  if (!trimmed) return text
  const lower = text.toLocaleLowerCase()
  const target = trimmed.toLocaleLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let idx = lower.indexOf(target, start)
  while (idx >= 0) {
    if (idx > start) parts.push(text.slice(start, idx))
    parts.push(<mark key={idx} className="cete_search_mark">{text.slice(idx, idx + trimmed.length)}</mark>)
    start = idx + trimmed.length
    idx = lower.indexOf(target, start)
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts.length ? parts : text
}

export function HistorySearch({ bots, onSelect, initialQuery = '', onQueryChange }: {
  bots: PublicBotRecord[]
  onSelect: (botId: string, sessionId?: string, messageId?: string) => void
  initialQuery?: string
  onQueryChange?: (value: string) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [searchedQuery, setSearchedQuery] = useState('')
  const [hits, setHits] = useState<SearchResult[] | null>(null)
  const [preview, setPreview] = useState<{ hit: SearchResult; messages: MessageRecord[] } | null>(null)
  const [pending, setPending] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const botName = (id: string, name: string) => displayBotName(id, name, bots.find(bot => bot.id === id))
  const runId = useRef(0)
  useEffect(() => () => { runId.current++ }, [])
  const search = async (id: number) => {
    const text = query.trim()
    setSearchedQuery(text)
    const results: SearchResult[] = []
    const queue = [...bots]
    let done = 0
    setProgress({ done: 0, total: bots.length })
    const worker = async () => {
      while (runId.current === id && queue.length) {
        const target = queue.shift()!
        const sessions = await ceteApi.listSessions(target.id)
        for (const session of sessions) {
          if (runId.current !== id) return
          if (session.messageCount === 0) continue
          const matches = await ceteApi.searchHistory(text, target.id, session.id)
          results.push(...matches.map(hit => ({ ...hit, sessionTitle: session.title })))
          results.sort((a, b) => b.timestampMs - a.timestampMs || b.seq - a.seq)
          if (results.length > 50) results.length = 50
        }
        done++
        if (runId.current === id) setProgress({ done, total: bots.length })
      }
    }
    await Promise.all(Array.from({ length: 3 }, worker))
    if (runId.current === id) setHits(results)
  }
  const run = async (action: (id: number) => Promise<void>) => {
    const id = ++runId.current
    setPending(true)
    setError('')
    try { await action(id) } catch (err) {
      if (runId.current === id) setError(displayError(err))
    } finally {
      if (runId.current === id) {
        setPending(false)
        setProgress(null)
      }
    }
  }
  return (
    <>
      <form className="cete_workspace_actions" onSubmit={event => {
        event.preventDefault()
        setPreview(null)
        if (query.trim()) void run(search)
      }}>
        <input autoFocus className="cete_input" aria-label={t("Search message text")} maxLength={200} value={query}
          onChange={event => { setQuery(event.target.value); onQueryChange?.(event.target.value) }} placeholder={t("Search message text")} />
        <button className="cete_btn cete_btn_primary" disabled={!query.trim()}>{pending ? t("Searching…") : t("Search")}</button>
      </form>
      {progress && pending && <p className="cete_hint" role="status">{t("Searched {done} / {total}", progress)}</p>}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {preview ? (
        <div className="cete_cfg_card">
          <div className="cete_cfg_head">
            <strong>{botName(preview.hit.botId, preview.hit.botName)} · {preview.hit.sessionTitle || t("Original session")} · {t("Message context")}</strong>
            <button className="cete_btn cete_btn_sm cete_btn_primary" onClick={() => onSelect(preview.hit.botId, preview.hit.sessionId, preview.hit.messageId)}>{t("Open session")}</button>
          </div>
          {preview.messages.map(item => (
            <p className="cete_history_excerpt" key={item.id}>
              <strong>{item.role === 'user' ? item.senderName ?? t("User") :
                botName(item.senderId ?? preview.hit.botId, item.senderName ?? preview.hit.botName)}</strong> · {highlightMatch(item.text, searchedQuery)}
            </p>
          ))}
        </div>
      ) : null}
      {hits?.length === 0 ? <p className="cete_hint">{t("No matching messages.")}</p> : null}
      {hits?.map(hit => (
        <button type="button" key={[hit.botId, hit.sessionId, hit.messageId].join(':')} className="cete_workspace_result" disabled={pending} onClick={() => void run(async id => {
          const result = await ceteApi.getMessages(hit.botId, 4, hit.seq + 1, undefined, undefined, hit.sessionId)
          if (runId.current === id) setPreview({ hit, messages: result.messages })
        })}>
          <strong>{botName(hit.botId, hit.botName)} · {hit.sessionTitle || t("Original session")}</strong><span>{highlightMatch(hit.snippet, searchedQuery)}</span>
        </button>
      ))}
    </>
  )
}
