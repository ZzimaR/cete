import { JudgmentNote, ReportMisuse } from './memory/JudgmentFeedback.tsx'
import { MemoryUseHint } from './memory/MemoryUseHint.tsx'
import { localize, t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { ContextTrace, ToolStep } from '../shared/types.ts'
import { Icon } from './icons.tsx'
import { BotInlineChip, SafeMarkdown, useBotMention } from './markdown.tsx'

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t("0 秒")
  if (ms < 100) return t("<0.1 秒")
  const s = ms / 1000
  if (s < 10) return t("{seconds} 秒", { seconds: s.toFixed(1) })
  if (s < 60) return t("{seconds} 秒", { seconds: Math.round(s) })
  const m = Math.floor(s / 60)
  return t("{minutes} 分 {seconds} 秒", { minutes: m, seconds: Math.round(s - m * 60) })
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
 * - live: shimmering thinking label + ticking timer, body auto-scrolls with a top fade.
 * - done: completed thinking label with elapsed duration, collapsed by default.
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
    if (prevLive.current !== live) setOpen(live)
    prevLive.current = live
  }, [live])

  useEffect(() => {
    if (live && open && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [text, live, open])

  const elapsed = (thinkingMs ?? 0) + (live && startedAt ? Math.max(0, now - startedAt) : 0)
  return (
    <div className="cete_think" data-live={live} data-open={open}>
      <button type="button" className="cete_think_head" onClick={() => setOpen(v => !v)}>
        <Icon name="brain" size={14} />
        {live ? (
          <span className="cete_shimmer">{t("深度思考中")}</span>
        ) : (
          <span>{elapsed > 0 ? t("已深度思考（{duration}）", { duration: formatDuration(elapsed) }) : t("思考过程")}</span>
        )}
        {live && elapsed > 0 ? <span className="cete_think_timer">{formatDuration(elapsed)}</span> : null}
        <Icon name="chevronDown" size={14} className="cete_think_chev" />
      </button>
      <div className="cete_collapse" data-open={open}>
        <div className="cete_collapse_inner">
          <div ref={bodyRef} className="cete_think_body" data-live={live}>
            {text}
          </div>
        </div>
      </div>
    </div>
  )
}

const TOOL_DISPLAY_NAMES: Record<string, string> = localize({
  cete_dm: "协作私信",
  cete_handoff: "移交发言",
  cete_delegate_async: "派发后台任务",
  cete_task_status: "查询任务状态",
})

function prettyToolName(name: string): string {
  return t(TOOL_DISPLAY_NAMES[name] ?? name.replace(/^mcp__/, '').replace(/__/g, ' · '))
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

export function summarizeArgs(raw: string): string {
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

export function ToolSteps({ steps, live, defaultExpanded = true, senderId, senderName }: {
  steps: ToolStep[]
  live: boolean
  defaultExpanded?: boolean
  senderId?: string
  senderName?: string
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(defaultExpanded)
  const listRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const prevOpenRef = useRef(listOpen)
  const mention = useBotMention()
  const runningCount = steps.filter(s => s.status === 'running').length
  const errorCount = steps.filter(s => s.status === 'error').length
  const now = useTicker(live && runningCount > 0, 250)

  useEffect(() => {
    setListOpen(defaultExpanded)
  }, [defaultExpanded])

  useEffect(() => {
    const justOpened = !prevOpenRef.current && listOpen
    prevOpenRef.current = listOpen
    if (justOpened) stickToBottomRef.current = true
    if (live && listOpen && listRef.current && (justOpened || stickToBottomRef.current)) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [live, listOpen, steps.length])

  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
  }

  if (steps.length === 0) return null

  const collapsible = live && steps.length > 1
  const collapsed = collapsible && !listOpen
  const visibleSteps = collapsed
    ? (() => {
        const active = steps.filter(s => s.status === 'running')
        if (active.length > 0) return active.slice(-2)
        return [steps[steps.length - 1]!]
      })()
    : steps

  return (
    <div className="cete_steps" data-collapsed={collapsed ? 'true' : undefined}>
      {collapsible ? (
        <button
          type="button"
          className="cete_steps_toggle"
          aria-expanded={listOpen}
          onClick={() => setListOpen(v => !v)}
        >
          <Icon name={listOpen ? 'chevronDown' : 'chevronRight'} size={13} />
          <span className="cete_steps_toggle_label">
            {runningCount > 0
              ? t("正在执行 · {count} 次工具调用", { count: steps.length })
              : t("已执行 {count} 次工具调用", { count: steps.length })}
          </span>
          {errorCount > 0 ? <span className="cete_steps_err">{t("{count} 项失败", { count: errorCount })}</span> : null}
          <span className="cete_steps_toggle_hint">{listOpen ? t("收起") : t("展开全部")}</span>
        </button>
      ) : null}
      <div
        ref={listRef}
        className={live && listOpen && steps.length > 1 ? 'cete_steps_scroll' : undefined}
        onScroll={live && listOpen && steps.length > 1 ? handleListScroll : undefined}
      >
      {visibleSteps.map((step, i) => {
        const isOpen = expanded === step.callId
        const dur = (step.endedAtMs ?? now) - step.startedAtMs
        const isDm = step.name === 'cete_dm'
        const dmArgs = isDm ? parseArgs(step.argsPreview) : undefined
        const dmTarget = typeof dmArgs?.bot === 'string' ? dmArgs.bot.trim() : ''
        const dmMsg = typeof dmArgs?.message === 'string' ? dmArgs.message.trim() : ''
        const dmBot = isDm
          ? (
              step.dmTargetId ? mention.byId.get(step.dmTargetId)
              : (step.dmTargetName ? mention.byLowerName.get(step.dmTargetName.trim().toLowerCase()) : undefined)
              ?? (dmTarget ? (mention.byId.get(dmTarget) ?? mention.byLowerName.get(dmTarget.replace(/^@+/, '').toLowerCase())) : undefined)
            )
          : undefined

        if (isDm) {
          const subStepCount = step.subSteps?.length ?? 0
          const sender = senderId ? mention.byId.get(senderId) : undefined
          const recipientName = step.dmTargetName || dmTarget || t("队友")
          const target = dmBot ? <BotInlineChip bot={dmBot} onSelect={mention.onSelect} compact />
            : <span>{recipientName}</span>
          return (
            <div key={`${step.callId}-${i}`} className="cete_step cete_dm_step" data-status={step.status}>
              <div className="cete_step_head">
                <span className="cete_dm_icon">
                  {step.status === 'running' ? <span className="cete_spinner" /> : <Icon name="mail" size={15} strokeWidth={2} />}
                </span>
                <span className="cete_dm_title">
                  <button type="button" className="cete_dm_toggle" aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : step.callId)}>{t("协作私信")}</button>
                  {(!isOpen || step.resultPreview === undefined) && target}
                  {!isOpen && subStepCount > 0 ? <span className="cete_dm_subcount">· {t("{count} 步工具", { count: subStepCount })}</span> : null}
                </span>
                <span className="cete_step_args" title={dmMsg}>{!isOpen && dmMsg}</span>
                <span className="cete_step_dur">{formatDuration(dur)}</span>
                <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={14} />
              </div>
              <div className="cete_collapse" data-open={isOpen} inert={!isOpen}>
                <div className="cete_collapse_inner">
                  <div className="cete_step_body cete_dm_body">
                    {dmMsg && <div className="cete_dm_turn">
                      <div className="cete_dm_speaker">
                        {sender ? <BotInlineChip bot={sender} onSelect={mention.onSelect} avatarSize={22} /> : senderName || t("提问")}
                      </div>
                      <div className="cete_dm_quote">{dmMsg}</div>
                    </div>}
                    {!dmMsg && summarizeArgs(step.argsPreview).trim() && <details>
                      <summary>{t("参数")}</summary>
                      <div className="cete_dm_quote">{prettyArgs(step.argsPreview)}</div>
                    </details>}
                    {step.subReasoning ? (
                      <div className="cete_dm_sub">
                        <ThinkingBlock text={step.subReasoning} live={false} />
                      </div>
                    ) : null}
                    {step.subSteps && step.subSteps.length > 0 ? (
                      <div className="cete_dm_sub">
                        <div className="cete_dm_sub_label">{t("执行过程（{count} 步）", { count: step.subSteps.length })}</div>
                        <ToolSteps steps={step.subSteps} live={false} senderId={dmBot?.id} senderName={recipientName} />
                      </div>
                    ) : null}
                    {step.resultPreview !== undefined ? (
                      <div className="cete_dm_turn">
                        <div className="cete_dm_speaker">
                          {dmBot ? <BotInlineChip bot={dmBot} onSelect={mention.onSelect} avatarSize={22} /> : recipientName}
                        </div>
                        <div className="cete_dm_reply">
                          <SafeMarkdown text={step.resultPreview.replace(/^\[私信回复\s*·\s*[^\]]+\]:\s*/u, '') || t("(空)")} />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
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
            <div className="cete_collapse" data-open={isOpen}>
              <div className="cete_collapse_inner">
                <div className="cete_step_body">
                  <div className="cete_step_label">{t("参数")}</div>
                  <pre>{prettyArgs(step.argsPreview) || t("(无)")}</pre>
                  {step.resultPreview !== undefined ? (
                    <>
                      <div className="cete_step_label">{t("结果")}</div>
                      <pre>{step.resultPreview || t("(空)")}</pre>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        )
      })}
      </div>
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

const TRACE_SCOPE_LABEL: Record<'user' | 'bot' | 'room', string> = localize({
  user: '全局',
  bot: '角色',
  room: '群聊',
})

const TRACE_REASON_LABEL: Record<'always' | 'explicit' | 'matched' | 'invoked', string> = localize({
  always: '始终启用',
  explicit: '手动调用',
  matched: '智能匹配',
  invoked: '主动调用',
})

export function ContextTraceBar({ trace, conversationId, messageId, onOpenMemoryCenter, onOpenSkillCenter }: {
  trace: ContextTrace
  conversationId: string
  messageId: string
  onOpenMemoryCenter?: () => void
  onOpenSkillCenter?: () => void
}) {
  const [open, setOpen] = useState(false)
  const memCount = trace.loadedMemories.length
  const skillCount = trace.loadedSkills.length
  const gap = trace.memoryGap
  if (!gap && memCount === 0 && skillCount === 0) return null
  return (
    <div className="cete_trace_wrap" data-open={open}>
      <button type="button" className="cete_trace_toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {gap && <MemoryUseHint advice={gap} brief />}
        {memCount > 0 ? <span className="cete_trace_pill"><Icon name="brain" size={12} /> {t("已加载 {count} 条记忆", { count: memCount })}</span> : null}
        {skillCount > 0 ? (
          <span className="cete_trace_pill">
            <Icon name="sparkle" size={12} />
            {skillCount === 1 ? trace.loadedSkills[0]!.name : t("已加载 {count} 个技能", { count: skillCount })}
          </span>
        ) : null}
        <Icon name="chevronDown" size={13} className="cete_trace_chev" />
      </button>
      {open ? (
        <div className="cete_trace_panel">
          {memCount > 0 || gap ? (
            <div className="cete_trace_section">
              <div className="cete_trace_sec_head">
                <strong>{t("本轮记忆判断")}</strong>
                {onOpenMemoryCenter ? (
                  <button type="button" className="cete_link_btn" onClick={onOpenMemoryCenter}>{t("管理记忆")}</button>
                ) : null}
              </div>
              {trace.judgmentSource && <JudgmentNote source={trace.judgmentSource} />}
              {gap && <div className="cete_use_gap"><MemoryUseHint advice={gap} /></div>}
              {trace.loadedMemories.map(m => (
                <div className="cete_use_record" key={m.id}>
                  <div className="cete_use_head">
                    {m.use && <MemoryUseHint advice={m.use} />}
                    <span>{m.scope === 'room' && m.type === 'decision' ? t("本群决定") : TRACE_SCOPE_LABEL[m.scope]}{m.semantic && ' · ' + t("语义匹配")}</span>
                  </div>
                  <div className="cete_judgment_body">
                    <span>{m.preview}{m.truncated ? t("（已按预算截断）") : ''}</span>
                    {m.judgmentRef && <ReportMisuse id={m.id} conversationId={conversationId} messageId={messageId} />}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
          {skillCount > 0 ? (
            <div className="cete_trace_section">
              <div className="cete_trace_sec_head">
                <strong>{t("本轮已加载技能")}</strong>
                {onOpenSkillCenter ? (
                  <button type="button" className="cete_link_btn" onClick={onOpenSkillCenter}>{t("管理技能")}</button>
                ) : null}
              </div>
              {trace.loadedSkills.map(s => (
                <div className="cete_trace_item" key={s.id}>
                  <span className="cete_chip">{TRACE_REASON_LABEL[s.reason]}</span>
                  <span>{s.name}{s.truncated ? t("（指令超长，已按预算截断）") : ''}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function MessageActions({
  text,
  disabled,
  onRegenerate,
  onSaveMemory,
  onSaveSkill,
  onDelete,
}: {
  messageId: string
  text: string
  disabled?: boolean
  onRegenerate?: () => void
  onSaveMemory?: () => void
  onSaveSkill?: () => void
  onDelete?: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="cete_msg_actions">
      <button
        type="button"
        className="cete_icon_btn"
        title={t("复制")}
        aria-label={t("复制")}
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
      {onRegenerate ? (
        <button type="button" className="cete_icon_btn" title={t("重新生成")} aria-label={t("重新生成")} disabled={disabled} onClick={onRegenerate}>
          <Icon name="refresh" size={14} />
        </button>
      ) : null}
      {onSaveMemory ? (
        <button type="button" className="cete_icon_btn cete_remember_btn" title={t("保存为记忆")} aria-label={t("保存为记忆")} disabled={disabled} onClick={onSaveMemory}>
          <Icon name="brain" size={14} /><span>{t("记忆")}</span>
        </button>
      ) : null}
      {onSaveSkill ? (
        <button type="button" className="cete_icon_btn" title={t("从对话沉淀为技能")} aria-label={t("保存为技能")} disabled={disabled} onClick={onSaveSkill}>
          <Icon name="sparkle" size={14} />
        </button>
      ) : null}
      {onDelete ? (
        <button type="button" className="cete_icon_btn" title={t("删除消息")} aria-label={t("删除消息")} disabled={disabled} onClick={onDelete}>
          <Icon name="trash" size={14} />
        </button>
      ) : null}
    </div>
  )
}
