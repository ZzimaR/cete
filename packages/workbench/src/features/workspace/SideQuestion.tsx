import { useEffect, useRef, useState } from 'react'
import type { MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import type { WorkSession } from '../sessions/useWorkSessions.ts'

/** The branch is durable, but its stream belongs to this panel only. */
export function SideQuestion({ row, latest, bot, refresh }: {
  row?: WorkSession; latest?: MessageRecord; bot: PublicBotRecord; refresh: (id: string) => Promise<void>
}) {
  const [lines, setLines] = useState<string[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const branch = useRef('')
  const pending = useRef<AbortController | null>(null)
  const run = useRef('')
  const stop = () => {
    pending.current?.abort()
    if (run.current) void ceteApi.cancelRun(run.current).catch(() => {})
  }
  useEffect(() => stop, [])
  if (!latest || !row || row.draft) return <Notice>{t("发送第一条消息后就能从这里追问。")}</Notice>
  async function send() {
    if (!row || !latest || busy || !text.trim()) return
    const controller = pending.current = new AbortController()
    const question = text.trim()
    setBusy(true)
    setProblem('')
    try {
      if (!branch.current) {
        const created = await ceteApi.changeSession({ action: 'branch', botId: bot.id, sessionId: row.id,
          messageId: latest.id, permission: 'read-only', title: t("追问 · {text}", { text: question.replace(/\s+/g, ' ').slice(0, 100) }) })
        if (created.permission !== 'read-only') throw Error(t("无法建立只读分支"))
        branch.current = created.id
      }
      controller.signal.throwIfAborted()
      setLines(prev => [...prev, question, ''])
      setText('')
      let output = ''
      await ceteApi.sendStream({ botId: bot.id, sessionId: branch.current, text: question }, event => {
        if (event.type === 'run-start') run.current = event.runId
        if (event.type === 'text-delta') {
          output += event.delta
          setLines(prev => [...prev.slice(0, -1), output])
        }
        if (event.type === 'bot-done' && !output) setLines(prev => [...prev.slice(0, -1), event.message.text])
        if (event.type === 'run-error' || event.type === 'bot-error') setProblem(event.error)
      }, controller.signal)
    } catch (err) {
      if (!controller.signal.aborted) setProblem(String(err))
    } finally {
      run.current = ''
      setBusy(false)
      void refresh(bot.id)
    }
  }
  return <section className="cete_side_question">
    <small>{t("在独立的只读分支里继续，主会话保持不变。")}</small>
    {lines.map((line, index) => <p key={index} data-question={index % 2 === 0}>{line}</p>)}
    {problem && <Notice tone="error">{problem}</Notice>}
    <textarea className="cete_input" aria-label={t("追问")} placeholder={t("就这段对话提问…")} value={text} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }} />
    <button type="button" className="cete_btn cete_btn_primary" disabled={!busy && !text.trim()}
      onClick={busy ? stop : () => void send()}>{busy ? t("停止") : t("发送")}</button>
  </section>
}
