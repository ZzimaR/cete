import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { errorMessage } from '../../api/http.ts'
import type { HistorySearchHit, MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'

type SearchResult = HistorySearchHit & { sessionTitle?: string }

export function HistorySearch({ bots, onSelect, initialQuery = '', onQueryChange }: {
  bots: PublicBotRecord[]
  onSelect: (botId: string, sessionId?: string) => void
  initialQuery?: string
  onQueryChange?: (value: string) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [hits, setHits] = useState<SearchResult[] | null>(null)
  const [preview, setPreview] = useState<{ hit: SearchResult; messages: MessageRecord[] } | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const search = async () => {
    const text = query.trim()
    const results: SearchResult[] = []
    const queue = [...bots]
    const worker = async () => {
      while (active.current && queue.length) {
        const target = queue.shift()!
        const sessions = await ceteApi.listSessions(target.id)
        for (const session of sessions) {
          if (!active.current) return
          if (session.messageCount === 0) continue
          const matches = await ceteApi.searchHistory(text, target.id, session.id)
          results.push(...matches.map(hit => ({ ...hit, sessionTitle: session.title || t("原有会话") })))
          results.sort((a, b) => b.timestampMs - a.timestampMs || b.seq - a.seq)
          if (results.length > 50) results.length = 50
        }
      }
    }
    await Promise.all(Array.from({ length: 3 }, worker))
    if (active.current) setHits(results)
  }
  const run = async (action: () => Promise<void>) => {
    setPending(true)
    setError('')
    try { await action() } catch (err) { setError(errorMessage(err)) }
    finally { setPending(false) }
  }
  return (
    <>
      <form className="cete_workspace_actions" onSubmit={event => {
        event.preventDefault()
        setPreview(null)
        if (!pending && query.trim()) void run(search)
      }}>
        <input autoFocus className="cete_input" aria-label={t("搜索消息正文")} maxLength={200} value={query}
          onChange={event => { setQuery(event.target.value); onQueryChange?.(event.target.value) }} placeholder={t("搜索消息正文")} />
        <button className="cete_btn" disabled={pending || !query.trim()}>{t("搜索")}</button>
      </form>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {preview ? (
        <div className="cete_cfg_card">
          <div className="cete_cfg_head">
            <strong>{preview.hit.botName} · {preview.hit.sessionTitle} · {t("消息上下文")}</strong>
            <button className="cete_btn" onClick={() => onSelect(preview.hit.botId, preview.hit.sessionId)}>{t("打开会话")}</button>
          </div>
          {preview.messages.map(item => (
            <p className="cete_history_excerpt" key={item.id}>
              <strong>{item.senderName ?? (item.role === 'user' ? t("用户") : preview.hit.botName)}</strong> · {item.text}
            </p>
          ))}
        </div>
      ) : null}
      {hits?.length === 0 ? <p className="cete_hint">{t("没有匹配消息。")}</p> : null}
      {hits?.map(hit => (
        <button type="button" key={[hit.botId, hit.sessionId, hit.messageId].join(':')} className="cete_workspace_result" disabled={pending} onClick={() => void run(async () => {
          const result = await ceteApi.getMessages(hit.botId, 4, hit.seq + 1, undefined, undefined, hit.sessionId)
          setPreview({ hit, messages: result.messages })
        })}>
          <strong>{hit.botName} · {hit.sessionTitle}</strong><span>{hit.snippet}</span>
        </button>
      ))}
    </>
  )
}
