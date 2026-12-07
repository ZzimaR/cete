import React, { useEffect, useRef, useState } from 'react'
import type { ToolStep } from '../shared/types.ts'
import { Icon } from './icons.tsx'

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 秒'
  if (ms < 100) return '<0.1 秒'
  const s = ms / 1000
  if (s < 10) return `${s.toFixed(1)} 秒`
  if (s < 60) return `${Math.round(s)} 秒`
  const m = Math.floor(s / 60)
  return `${m} 分 ${Math.round(s - m * 60)} 秒`
}

/** Re-renders every `intervalMs` while `active` so live timers tick. */
export function useTicker(active: boolean, intervalMs = 100): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [active, intervalMs])
  return now
}

/**
 * Collapsible reasoning block.
 * - live: shimmering "深度思考中" label + ticking timer, body auto-scrolls with a top fade.
 * - done: "已深度思考（12 秒）", collapsed by default.
 */
export function ThinkingBlock({ text, live, startedAt, thinkingMs }: {
  text: string
  live: boolean
  startedAt?: number
  thinkingMs?: number
}) {
  const [open, setOpen] = useState(live)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const now = useTicker(live)
  const prevLive = useRef(live)

  useEffect(() => {
    // Auto-collapse once the answer starts streaming.
    if (prevLive.current && !live) setOpen(false)
    prevLive.current = live
  }, [live])

  useEffect(() => {
    if (live && open && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [text, live, open])

  const elapsed = live && startedAt ? now - startedAt : (thinkingMs ?? 0)
  return (
    <div className="cete_think" data-live={live} data-open={open}>
      <button type="button" className="cete_think_head" onClick={() => setOpen(v => !v)}>
        <Icon name="brain" size={14} />
        {live ? (
          <span className="cete_shimmer">深度思考中</span>
        ) : (
          <span>{elapsed > 0 ? `已深度思考（${formatDuration(elapsed)}）` : '思考过程'}</span>
        )}
        {live && elapsed > 0 ? <span className="cete_think_timer">{formatDuration(elapsed)}</span> : null}
        <Icon name="chevronDown" size={14} className="cete_think_chev" />
      </button>
      {open ? (
        <div ref={bodyRef} className="cete_think_body" data-live={live}>
          {text}
        </div>
      ) : null}
    </div>
  )
}

function prettyToolName(name: string): string {
  return name.replace(/^mcp__/, '').replace(/__/g, ' · ')
}

const ARG_SUMMARY_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'description', 'name', 'id'] as const

function parseArgs(raw: string): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

function summarizeArgs(raw: string): string {
  const obj = parseArgs(raw)
  if (!obj) return raw
  for (const key of ARG_SUMMARY_KEYS) {
    const v = obj[key]
    if (typeof v === 'string' && v.trim()) return v.replace(/\s+/g, ' ').trim()
  }
  const keys = Object.keys(obj)
  return keys.length === 0 ? '' : raw
}

function prettyArgs(raw: string): string {
  const obj = parseArgs(raw)
  return obj ? JSON.stringify(obj, null, 2) : raw
}

export function ToolSteps({ steps, live }: { steps: ToolStep[]; live: boolean }) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const now = useTicker(live && steps.some(s => s.status === 'running'), 250)
  if (steps.length === 0) return null
  return (
    <div className="cete_steps">
      {steps.map((step, i) => {
        const isOpen = expanded === step.callId
        const dur = (step.endedAtMs ?? now) - step.startedAtMs
        const isDm = step.name === 'cete_dm'
        const dmArgs = isDm ? parseArgs(step.argsPreview) : undefined
        const dmTarget = typeof dmArgs?.bot === 'string' ? dmArgs.bot.trim() : ''
        const dmMsg = typeof dmArgs?.message === 'string' ? dmArgs.message.trim() : ''

        if (isDm) {
          return (
            <div key={`${step.callId}-${i}`} className="cete_step cete_dm_step" data-status={step.status}>
              <button type="button" className="cete_step_head" onClick={() => setExpanded(isOpen ? null : step.callId)}>
                <span className="cete_dm_icon">
                  {step.status === 'running' ? <span className="cete_spinner" /> : <Icon name="mail" size={12} strokeWidth={2} />}
                </span>
                <span className="cete_dm_title">私信 → {dmTarget || '队友'}</span>
                <span className="cete_step_args" title={dmMsg}>{dmMsg || summarizeArgs(step.argsPreview)}</span>
                <span className="cete_step_dur">{formatDuration(dur)}</span>
              </button>
              {isOpen ? (
                <div className="cete_step_body cete_dm_body">
                  <div className="cete_step_label">发出私信</div>
                  <div className="cete_dm_quote">{dmMsg || prettyArgs(step.argsPreview)}</div>
                  {step.resultPreview !== undefined ? (
                    <>
                      <div className="cete_step_label">{dmTarget || '队友'} 回复</div>
                      <div className="cete_dm_reply">{step.resultPreview.replace(/^\[私信回复\s*·\s*[^\]]+\]:\s*/u, '') || '(空)'}</div>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          )
        }

        return (
          <div key={`${step.callId}-${i}`} className="cete_step" data-status={step.status}>
            <button type="button" className="cete_step_head" onClick={() => setExpanded(isOpen ? null : step.callId)}>
              <span className="cete_step_icon">
                {step.status === 'running' ? <span className="cete_spinner" /> : step.status === 'error' ? <Icon name="x" size={12} strokeWidth={2.4} /> : <Icon name="check" size={12} strokeWidth={2.4} />}
              </span>
              <span className="cete_step_name">{prettyToolName(step.name)}</span>
              <span className="cete_step_args" title={step.argsPreview}>{summarizeArgs(step.argsPreview)}</span>
              <span className="cete_step_dur">{formatDuration(dur)}</span>
            </button>
            {isOpen ? (
              <div className="cete_step_body">
                <div className="cete_step_label">参数</div>
                <pre>{prettyArgs(step.argsPreview) || '(无)'}</pre>
                {step.resultPreview !== undefined ? (
                  <>
                    <div className="cete_step_label">结果</div>
                    <pre>{step.resultPreview || '(空)'}</pre>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/** Animated "diving" placeholder shown before the first token arrives. */
export function DivingIndicator({ label }: { label: string }) {
  return (
    <div className="cete_diving">
      <span className="cete_bubbles"><i /><i /><i /></span>
      <span className="cete_shimmer">{label}</span>
    </div>
  )
}

type Feedback = 'up' | 'down' | undefined

function readFeedback(id: string): Feedback {
  try {
    const v = localStorage.getItem(`cete:fb:${id}`)
    return v === 'up' || v === 'down' ? v : undefined
  } catch {
    return undefined
  }
}

function copyViaSelection(text: string): boolean {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch {}
  ta.remove()
  return ok
}

// navigator.clipboard is missing on non-secure origins (e.g. DSH opened via a LAN IP).
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {}
  }
  return copyViaSelection(text)
}

export function MessageActions({ messageId, text, meta }: { messageId: string; text: string; meta?: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const [fb, setFb] = useState<Feedback>(() => readFeedback(messageId))
  const vote = (v: 'up' | 'down') => {
    const next = fb === v ? undefined : v
    setFb(next)
    try {
      if (next) localStorage.setItem(`cete:fb:${messageId}`, next)
      else localStorage.removeItem(`cete:fb:${messageId}`)
    } catch {}
  }
  return (
    <div className="cete_msg_actions">
      <button
        type="button"
        className="cete_icon_btn"
        title="复制"
        onClick={() => {
          void copyText(text).then((ok) => {
            if (!ok) return
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          })
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} size={15} />
      </button>
      <button type="button" className="cete_icon_btn" data-active={fb === 'up'} title="有帮助" onClick={() => vote('up')}>
        <Icon name="thumbUp" size={15} />
      </button>
      <button type="button" className="cete_icon_btn" data-active={fb === 'down'} title="没帮助" onClick={() => vote('down')}>
        <Icon name="thumbDown" size={15} />
      </button>
      {meta ? <span className="cete_msg_meta">{meta}</span> : null}
    </div>
  )
}
