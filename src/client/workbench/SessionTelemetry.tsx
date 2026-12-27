import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { generationRate, summarizeUsage } from '../../shared/sessions/telemetry.ts'
import { estimateTokens } from '../../shared/token-estimate.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import type { Conversation } from './display.tsx'

type Props = Pick<Conversation, 'messages' | 'earlierUsage' | 'compaction' | 'composerText' | 'sending'>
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
export function SessionTelemetry({ messages, earlierUsage, compaction, composerText, sending }: Props) {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const id = useId()
  const host = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const totals = useMemo(() => summarizeUsage(messages, earlierUsage), [messages, earlierUsage])
  const latest = useMemo(() => messages.findLast(message => message.role === 'bot' && message.status === 'done'), [messages])
  const draft = useMemo(() => estimateTokens(composerText), [composerText])
  const usage = latest?.usage
  const estimate = usage?.promptEstimate
  const parts = estimate ? [
    [t("系统与智能体设定"), estimate.system],
    [t("记忆与备忘"), estimate.memory],
    [t("技能与目录"), estimate.skills],
    [t("对话与任务"), estimate.conversation],
  ] as const : []
  const estimated = parts.reduce((sum, [, value]) => sum + value, 0)
  const input = usage?.contextTokens
  const context = input ?? (estimated || undefined)
  const windowSize = usage?.contextWindow
  const fraction = context !== undefined && windowSize ? context / windowSize : undefined
  const hits = totals.cacheInput > 0 ? percentage(totals.cached / totals.cacheInput) : undefined
  const rate = generationRate(usage)
  const total = totals.inputReported || totals.outputReported ? totals.input + totals.output : undefined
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
        <strong>{t("上下文与用量")}{latest?.senderName && <small>{latest.senderName}</small>}</strong>
        {!latest && <p>{t("输入文本后显示草稿估算，模型回复后显示实际用量。")}</p>}
        {draft > 0 && <div><span>{t("当前草稿")}</span><b>{t("约 {count} tokens", { count: number(draft) })}</b></div>}
        {context !== undefined && <>
          <div><span>{input === undefined ? t("首次输入估算") : t("最近一次模型输入")}</span>
            <b>{number(context)}{windowSize ? ' / ' + number(windowSize) : ''}</b></div>
          {fraction !== undefined && <div className="cete_meter_line" aria-hidden="true">
            <i style={{ width: Math.min(100, 100 * fraction) + '%' }} />
          </div>}
        </>}
        {!!estimated && <>
          <h4>{t("初始文本构成（估算）")}</h4>
          <div className="cete_meter_bands" aria-hidden="true">{parts.map(([label, value], i) => value > 0 &&
            <i key={label} data-band={i} style={{ flex: value }} />)}</div>
          <div className="cete_meter_parts">{parts.map(([label, value], i) => <div key={label}>
            <span><i data-band={i} />{label}</span><b>{number(value)}</b>
          </div>)}</div>
          <p>{t("未计入图片、宿主附加指令和后续工具调用。")}</p>
        </>}
        {compaction && <p>{t("已压缩 {count} 条消息", { count: number(compaction.summarizedCount) })}</p>}
        {!!totals.replies && <>
          <h4>{t("会话累计")} {total !== undefined && <b>{number(total)} tokens</b>}</h4>
          <div><span>{t("已上报输入")}</span><b>{totals.inputReported ? number(totals.input) : t("未上报")}</b></div>
          <div><span>{t("已上报输出")}</span><b>{totals.outputReported ? number(totals.output) : t("未上报")}</b></div>
          <div><span>{t("缓存命中")}</span><b>{hits ? number(totals.cached) + ' · ' + hits : t("未上报")}</b></div>
          <p>{t("统计会话中保留的回复，按模型上报值计算。")}{totals.unreported > 0 && ' ' + t("部分回复未上报完整用量。")}
            {hits && ' ' + t("缓存命中率仅统计上报缓存的调用。")}</p>
        </>}
        {rate !== undefined && <>
          <div><span>{t("生成速度")}</span><b>≈ {number(rate)} t/s</b></div>
          <p>{t("流速按最近回复中首尾输出片段之间的时间估算，含推理，不含工具等待。")}</p>
        </>}
      </div>}
    </div>
    {sending && <span className="cete_meter_live" aria-label={t("等待模型回复")}><i /><i /><i /></span>}
    {draft > 0 && <span className="cete_meter_draft">{t("草稿约 {count} tokens", { count: compact(draft) })}</span>}
    <span className="cete_meter_space" />
    {total !== undefined && <span><Icon name="layers" size={12} />{compact(total)} tokens</span>}
    {hits && <span className="cete_meter_cache">{t("缓存 {percent}", { percent: hits })}</span>}
    {rate !== undefined && <span>≈ {number(rate)} t/s</span>}
  </div>
}
