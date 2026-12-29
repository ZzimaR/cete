import { useEffect, useRef } from 'react'
import type { MessageRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { failureText } from '../attention/failure.ts'
import { ReplyProcess } from '../conversation/ReplyProcess.tsx'
import type { WorkSession } from '../sessions/useWorkSessions.ts'
import type { SideQuestions } from './useSideQuestion.ts'

export function SideQuestion({ row, latest, bot, side, workspace }: {
  row?: WorkSession; latest?: MessageRecord; bot: PublicBotRecord; side: SideQuestions; workspace?: WorkspaceLinks
}) {
  const { turns, text, branch } = side.thread
  const last = useRef<HTMLElement>(null)
  // Show the newest question first, also when the panel opens again.
  useEffect(() => { last.current?.scrollIntoView({ block: 'start' }) }, [turns.length])
  if (!latest || !row || row.draft) return <Notice>{t("发送第一条消息后就能从这里追问。")}</Notice>
  const busy = Boolean(turns.at(-1)?.live)
  const send = () => { if (!busy && text.trim()) void side.ask(row, latest, bot) }
  return <section className="cete_side_question">
    <small>{t("在独立的只读分支里继续，主会话保持不变。")}</small>
    {turns.map((turn, index) => <article key={turn.startedAt} ref={index === turns.length - 1 ? last : undefined}>
      <p>{turn.question}</p>
      <ReplyProcess reasoning={turn.reasoning} thinkingMs={turn.thinkingMs} steps={turn.steps} durationMs={turn.durationMs}
        live={turn.live ? turn : undefined} open={false} workspace={workspace} />
      {turn.text && <SafeMarkdown workspace={workspace} text={turn.text} />}
      {turn.stopped && <Notice>{t("你停止了这条回复。")}</Notice>}
      {turn.problem && <Notice tone="error">{failureText(turn.problem)}</Notice>}
    </article>)}
    <form onSubmit={event => { event.preventDefault(); send() }}>
      {branch && branch.from !== latest.id && !busy && <small>{t("主会话有了新消息，下一个问题会从那里开始。之前的追问在会话列表里。")}</small>}
      <textarea className="cete_input" aria-label={t("追问")} placeholder={t("就这段对话提问…")} value={text} onChange={e => side.setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      {busy ? <button key="stop" type="button" className="cete_btn" onClick={side.stop}>{t("停止")}</button>
        : <button key="send" type="submit" className="cete_btn cete_btn_primary" disabled={!text.trim()}>{t("发送")}</button>}
    </form>
  </section>
}
