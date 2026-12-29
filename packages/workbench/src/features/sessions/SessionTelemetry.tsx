import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { generationRate, summarizeUsage } from '@cete/contracts/sessions/telemetry.ts'
import { countTokens } from '@cete/contracts/token-count.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import type { Conversation } from '../conversation/useRunStream.ts'

type Props = Pick<Conversation, 'messages' | 'earlierUsage' | 'compaction' | 'composerText'> & {
  /** Summarize older messages. Missing when there is nothing to summarize. */
  onCompact?: () => void
  compacting: boolean
  onUsage: () => void
}
const numberFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const number = (n: number) => numberFormat.format(n)
const percentage = (value: number) => value > 0 && value < .001 ? '<0.1%' : number(value * 100) + '%'
const compact = (value: number) => value >= 1e6 ? number(value / 1e6) + 'M' : value >= 1e3 ? number(value / 1e3) + 'k' : number(value)

function ContextRing({ fraction }: { fraction?: number }) {
  return <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="8" cy="8" r="6" opacity=".3" />
    {fraction !== undefined
      ? <circle cx="8" cy="8" r="6" pathLength="1" strokeDasharray={Math.min(1, fraction) + ' 1'} transform="rotate(-90 8 8)" />
      : <circle cx="8" cy="8" r="2" stroke="none" fill="currentColor" />}
  </svg>
}

/** Model input concerns the last call only. Session totals include earlier pages. */
export function SessionTelemetry({ messages, earlierUsage, compaction, composerText, onCompact, compacting, onUsage }: Props) {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const totals = useMemo(() => summarizeUsage(messages, earlierUsage), [messages, earlierUsage])
  const latest = useMemo(() => messages.findLast(message => message.role === 'bot' && message.status === 'done'), [messages])
  const draft = useMemo(() => countTokens(composerText), [composerText])
  const usage = latest?.usage
  const estimate = usage?.promptEstimate
  const setup = estimate?.system ?? 0
  const recall = estimate ? estimate.memory + estimate.skills : 0
  const input = usage?.contextTokens
  const context = input ?? (estimate ? setup + recall + estimate.conversation : undefined)
  // Only the total is reported. Whatever the known parts leave over is the conversation, so the rows add up.
  const parts = estimate && context !== undefined ? [
    [t("对话与工具结果"), Math.max(0, context - setup - recall)],
    [t("系统与智能体设定"), Math.min(setup, context)],
    [t("记忆与技能"), Math.min(recall, Math.max(0, context - setup))],
  ] as const : []
  const windowSize = usage?.contextWindow
  const fraction = context !== undefined && windowSize ? context / windowSize : undefined
  const hits = totals.cacheInput > 0 ? percentage(totals.cached / totals.cacheInput) : undefined
  const rate = generationRate(usage)
  const total = totals.inputReported || totals.outputReported ? totals.input + totals.output : undefined
  const verdict = fraction === undefined ? t("最近一次模型输入")
    : fraction >= .8 ? t("接近上限") : fraction >= .5 ? t("占用较高") : t("空间充足")
  const measured = context !== undefined ? (input === undefined ? '≈ ' : '') + (fraction === undefined ? compact(context) : percentage(fraction)) : ''
  const timer = useRef<number | undefined>(undefined)
  const cancel = () => window.clearTimeout(timer.current)
  useEffect(() => cancel, [])
  const close = () => { cancel(); setOpen(false); setPinned(false) }
  const leave = () => {
    cancel()
    if (!pinned && !host.current?.querySelector('.cete_meter_card:focus-within')) timer.current = window.setTimeout(close, 200)
  }
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (host.current?.contains(document.activeElement)) trigger.current?.focus()
      close()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return <div className="cete_telemetry">
    <div ref={host} className="cete_context" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
      <button type="button" ref={trigger} aria-expanded={open} aria-controls={open ? id : undefined}
        className="cete_meter" aria-label={t("上下文与用量")}
        onPointerEnter={event => {
          cancel()
          if (!open && event.pointerType === 'mouse') timer.current = window.setTimeout(() => setOpen(true), 340)
        }}
        onPointerLeave={leave}
        onClick={() => { cancel(); if (pinned) close(); else { setOpen(true); setPinned(true) } }}>
        <span data-pressure={fraction !== undefined && fraction >= .8}>
          <ContextRing fraction={fraction} />{t("上下文")}{measured ? ' ' + measured : ''}
        </span>
      </button>
      {open && <div onPointerEnter={cancel} onPointerLeave={leave} id={id} role="region" aria-label={t("上下文与用量")} tabIndex={0} className="cete_meter_card">
        {context === undefined ? <p>{t("模型回复后，这里会显示用了多少上下文。")}</p> : <>
          <header data-pressure={fraction !== undefined && fraction >= .8}>
            <strong>{verdict}</strong>
            <span>{fraction === undefined ? measured : t("已用 {percent}", { percent: percentage(fraction) })}</span>
          </header>
          {windowSize && <div className="cete_meter_bar" aria-hidden="true">{(parts.length ? parts : [['', context] as const]).map(([label, value], i) =>
            value > 0 && <i key={label} data-band={i} style={{ width: Math.min(100, 100 * value / windowSize) + '%' }} />)}</div>}
          {parts.length > 0 && <ul>
            {parts.map(([label, value], i) => <li key={label}><i data-band={i} />{label}<b>{compact(value)}</b></li>)}
            {windowSize && <li><i />{t("剩余")}<b>{compact(Math.max(0, windowSize - context))}</b></li>}
          </ul>}
        </>}
        {compaction && <p>{t("较早的 {count} 条消息已整理成摘要。", { count: number(compaction.summarizedCount) })}</p>}
        {(onCompact || compacting) && <button type="button" className="cete_btn" disabled={compacting} title={t("把较早的消息整理成摘要，近期消息保持原样。")}
          onClick={() => { close(); onCompact?.() }}>{compacting ? t("正在整理…") : t("整理较早的内容")}</button>}
        {total !== undefined && <footer>
          <span>{t("本会话共 {count} tokens", { count: compact(total) })}</span>
          <button type="button" className="cete_text_action" onClick={() => { close(); onUsage() }}>{t("用量明细")}<Icon name="chevronRight" size={12} /></button>
        </footer>}
      </div>}
    </div>
    {draft > 0 && <span className="cete_meter_draft">{t("草稿约 {count} tokens", { count: compact(draft) })}</span>}
    <span className="cete_meter_space" />
    {total !== undefined && <span><Icon name="layers" size={12} />{compact(total)} tokens</span>}
    {hits && <span className="cete_meter_cache">{t("缓存 {percent}", { percent: hits })}</span>}
    {rate !== undefined && <span>≈ {number(rate)} t/s</span>}
  </div>
}
