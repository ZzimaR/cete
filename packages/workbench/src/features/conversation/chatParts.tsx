import { activityCountLabel, activityCounts, stepActionLabel, toolActivity } from './toolActivity.ts'
import { JudgmentNote, ReportMisuse } from '../memory/JudgmentFeedback.tsx'
import { MemoryUseHint } from '../memory/MemoryUseHint.tsx'
import { getLocale, localize, t } from '../../i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { withoutDmHeader } from '@cete/contracts/tools.ts'
import type { CodaReason, ContextTrace, ToolStep } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { WorkspaceLink } from '../../components/markdown/WorkspaceLink.tsx'
import { linkedFile, BotInlineChip, SafeMarkdown, useBotMention, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t("0 s")
  if (ms < 100) return t("<0.1 s")
  const s = ms / 1000
  if (s < 10) return t("{seconds} s", { seconds: s.toFixed(1) })
  const total = Math.round(s)
  if (total < 60) return t("{seconds} s", { seconds: total })
  return t("{minutes}m {seconds}s", { minutes: Math.floor(total / 60), seconds: total % 60 })
}

/** Whole seconds, for a running clock and the time a reply took. */
export function formatSeconds(ms: number): string {
  const total = Math.max(1, Math.floor(ms / 1000))
  return total < 60 ? t("{seconds} s", { seconds: total })
    : t("{minutes}m {seconds}s", { minutes: Math.floor(total / 60), seconds: total % 60 })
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
 * The reasoning behind a reply. It follows new text until the reader scrolls up.
 * With no steps beside it, the text needs no heading of its own.
 */
export function ThinkingBlock({ text, live, startedAt, thinkingMs, only = false }: {
  text: string
  live: boolean
  startedAt?: number
  thinkingMs?: number
  only?: boolean
}) {
  // Text that was already on screen stays there when the first step arrives.
  const [opened, setOpen] = useState(only)
  const open = only || opened
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const now = useTicker(live && !only)
  const followText = useRef(true)

  useEffect(() => { if (live) followText.current = true }, [live])
  useEffect(() => {
    if (live && open && followText.current && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [text, live, open])

  const elapsed = (thinkingMs ?? 0) + (live && startedAt ? Math.max(0, now - startedAt) : 0)
  return (
    <div className="cete_think" data-live={live} data-open={open}>
      {!only && <button type="button" className="cete_step_head cete_think_head" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <span className="cete_step_icon" />
        <span className="cete_step_name">{live ? t("Thinking") : thinkingMs ? t("Thought for {duration}", { duration: formatDuration(elapsed) }) : t("Reasoning")}</span>
        <span className="cete_step_args" />
        {live && elapsed >= 1000 && <span className="cete_step_dur">{formatSeconds(elapsed)}</span>}
        <Icon name="chevronRight" size={13} />
      </button>}
      <div className="cete_collapse" data-open={open} inert={!open}>
        <div className="cete_collapse_inner">
          <div ref={bodyRef} className="cete_think_body" data-live={live} onScroll={event => {
            const box = event.currentTarget
            followText.current = box.scrollHeight - box.clientHeight - box.scrollTop <= 8
          }}>
            {text}
          </div>
        </div>
      </div>
    </div>
  )
}

function shortenPathArg(value: string, root?: string): string {
  if (!root) return value
  const normVal = value.replace(/\\/g, '/')
  const normRoot = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (normVal.toLowerCase().startsWith(normRoot.toLowerCase() + '/')) {
    return normVal.slice(normRoot.length + 1)
  }
  return value
}

const ARG_SUMMARY_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'name', 'id'] as const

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

/** What the finished steps did. Failures are shown next to it in their own colour. */
export function processSummary(steps: ToolStep[], live = false): string {
  const { done, active, declined } = activityCounts(steps)
  const highlights = Array.from(done, ([kind, count]) => activityCountLabel(kind, count))
  if (active.length && !live) highlights.push(t("{count} without a result", { count: active.length }))
  if (declined.length) highlights.push(t("{count} declined by you", { count: declined.length }))
  return highlights.join(' · ')
}

/** The running step in a few words, and what it works on. */
export function stepSummary(step: ToolStep, root?: string): { label: string; target: string } {
  return {
    label: stepActionLabel(step.name, true),
    target: step.name === 'cete_dm' ? step.dmTargetName ?? '' : shortenPathArg(summarizeArgs(step.argsPreview), root),
  }
}

function StepDetail({ step, live, workspace }: { step: ToolStep; live: boolean; workspace?: WorkspaceLinks }) {
  const [copied, setCopied] = useState<boolean>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const args = parseArgs(step.argsPreview)
  const kind = toolActivity(step.name)
  const shell = kind === 'command'
  const command = shell && typeof args?.command === 'string' ? args.command : ''
  const path = args?.file_path ?? args?.path
  const file = typeof path === 'string' ? linkedFile(workspace, path) : undefined
  const linked = workspace && file && (kind === 'read' || kind === 'edit')
  const raw = prettyArgs(step.argsPreview)
  const result = step.resultPreview
  const copyLabel = command ? t("Copy command") : result ? t("Copy result") : t("Copy arguments")
  const copy = async () => {
    const ok = await copyText(command || result || raw)
    clearTimeout(timer.current)
    setCopied(ok)
    timer.current = setTimeout(() => setCopied(undefined), 1600)
  }
  return <div className="cete_step_body">
    <div className="cete_step_detail">
      <header>
        {linked ? <WorkspaceLink room={workspace.room} file={file}>{file}</WorkspaceLink>
          : <span>{shell ? 'Shell · ' + step.name : step.name}</span>}
        <button type="button" className="cete_icon_btn" aria-label={copyLabel} title={copyLabel} onClick={copy}>
          <Icon name={copied === undefined ? 'copy' : copied ? 'check' : 'x'} size={14} />
        </button>
      </header>
      {command && <pre className="cete_command_line">$ {command}</pre>}
      {step.subSteps && step.subSteps.length > 0 && <ToolSteps steps={step.subSteps} live={live && step.status === 'running'} workspace={workspace} />}
      {step.subSteps && step.status === 'done' ? <div className="cete_step_report"><SafeMarkdown text={result || t("(Empty)")} /></div>
        : result !== undefined && !(kind === 'child' && step.status === 'running') && <pre>{result || t("(Empty)")}</pre>}
      {raw && raw !== '{}' && (!command || Object.keys(args ?? {}).length > 1) &&
        <details className="cete_raw_args" open={!command && !result || undefined}>
          <summary>{t("Parameters")}</summary><pre>{raw}</pre>
        </details>}
      <footer>
        {step.status === 'done' && <Icon name="check" size={13} />}
        {step.status === 'done' ? t("Success") : step.declined ? t("You declined") : step.status === 'error' ? t("Failed") : live && step.queued ? t("Queued") : live ? t("run::In progress") : t("No result")}
      </footer>
    </div>
  </div>
}

export function ToolSteps({ steps, live, senderId, senderName, workspace, waitingCalls }: {
  /** Calls that wait for the user's approval. */
  waitingCalls?: ReadonlySet<string>
  workspace?: WorkspaceLinks
  steps: ToolStep[]
  live: boolean
  senderId?: string
  senderName?: string
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const mention = useBotMention()
  const { active } = activityCounts(steps)
  const isWaiting = (step: ToolStep) => step.status === 'running' && Boolean(waitingCalls?.has(step.callId))
  const now = useTicker(live && active.some(step => !isWaiting(step)), 1000)

  useEffect(() => {
    if (live && listRef.current && stickToBottomRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [live, steps.length])

  if (steps.length === 0) return null

  return (
    <div className="cete_steps">
      <div ref={listRef} onScroll={live ? event => {
        const el = event.currentTarget
        stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24
      } : undefined}>
      {steps.map(step => {
        const isOpen = expanded === step.callId
        const waiting = live && isWaiting(step)
        const queued = live && step.queued
        const running = live && step.status === 'running' && !waiting && !queued
        const dur = (step.endedAtMs ?? (running ? now : step.startedAtMs)) - step.startedAtMs
        // Most steps take no time worth reading.
        const time = dur >= 1000 ? formatSeconds(dur) : ''
        const duration = queued ? t("Queued") : waiting ? t("Needs your approval") : step.declined ? t("You declined")
          : step.status === 'error' ? [t("Failed"), time].filter(Boolean).join(' · ')
          : !live && step.status === 'running' ? t("No result") : time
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
          const recipientName = step.dmTargetName || dmTarget || t("Member")
          const target = dmBot ? <BotInlineChip bot={dmBot} onSelect={mention.onSelect} compact />
            : <span>{recipientName}</span>
          return (
            <div key={step.callId} className="cete_step cete_dm_step" data-status={!live && step.status === 'running' ? 'unknown' : step.status}>
              <div className="cete_step_head">
                <span className="cete_step_icon" />
                <span className="cete_dm_title">
                  <button type="button" className="cete_dm_toggle" aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : step.callId)}>{stepActionLabel(step.name, false)}</button>
                  {(!isOpen || step.resultPreview === undefined) && target}
                  {!isOpen && subStepCount > 0 ? <span className="cete_dm_subcount">· {t("Tool steps: {count}", { count: subStepCount })}</span> : null}
                </span>
                <span className="cete_step_args" title={dmMsg}>{!isOpen && dmMsg}</span>
                <span className="cete_step_dur">{duration}</span>
                <Icon name="chevronRight" size={13} />
              </div>
              <div className="cete_collapse" data-open={isOpen} inert={!isOpen}>
                <div className="cete_collapse_inner">
                  <div className="cete_step_body cete_dm_body">
                    {dmMsg && <div className="cete_dm_turn">
                      <div className="cete_dm_speaker">
                        {sender ? <BotInlineChip bot={sender} onSelect={mention.onSelect} avatarSize={22} /> : senderName || t("Question")}
                      </div>
                      <div className="cete_dm_quote">{dmMsg}</div>
                    </div>}
                    {!dmMsg && summarizeArgs(step.argsPreview).trim() && <details>
                      <summary>{t("Parameters")}</summary>
                      <div className="cete_dm_quote">{prettyArgs(step.argsPreview)}</div>
                    </details>}
                    {step.subReasoning ? (
                      <div className="cete_dm_sub">
                        <ThinkingBlock text={step.subReasoning} live={false} />
                      </div>
                    ) : null}
                    {step.subSteps && step.subSteps.length > 0 ? (
                      <div className="cete_dm_sub">
                        <div className="cete_dm_sub_label">{t("Execution ({count} steps)", { count: step.subSteps.length })}</div>
                        <ToolSteps steps={step.subSteps} live={false} senderId={dmBot?.id} senderName={recipientName} />
                      </div>
                    ) : null}
                    {step.resultPreview !== undefined ? (
                      <div className="cete_dm_turn">
                        <div className="cete_dm_speaker">
                          {dmBot ? <BotInlineChip bot={dmBot} onSelect={mention.onSelect} avatarSize={22} /> : recipientName}
                        </div>
                        <div className="cete_dm_reply">
                          <SafeMarkdown text={withoutDmHeader(step.resultPreview) || t("(Empty)")} />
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
          <div key={step.callId} className="cete_step" data-status={queued ? 'queued' : step.declined ? 'declined' : !live && step.status === 'running' ? 'unknown' : step.status} data-waiting={waiting || undefined}>
            <button type="button" className="cete_step_head" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : step.callId)}>
              <span className="cete_step_icon" />
              <span className="cete_step_name" title={step.name}>
                {stepActionLabel(step.name, running)}
              </span>
              <span className="cete_step_args" title={step.argsPreview}>{shortenPathArg(summarizeArgs(step.argsPreview), workspace?.root)}</span>
              <span className="cete_step_dur">{duration}</span>
              <Icon name="chevronRight" size={13} />
            </button>
            <div className="cete_collapse" data-open={isOpen} inert={!isOpen}>
              <div className="cete_collapse_inner">
                {isOpen && <StepDetail step={step} live={live} workspace={workspace} />}
              </div>
            </div>
          </div>
        )
      })}
      </div>
    </div>
  )
}

/** Shown while a conversation or list is loading. */
export function DivingIndicator({ label }: { label: string }) {
  return (
    <div className="cete_diving" role="status">
      <Icon name="brain" size={14} />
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

// The clipboard can refuse while the window is not focused.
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
  user: 'Global',
  bot: 'Agent',
  room: 'Room',
})

const TRACE_REASON_LABEL: Record<'always' | 'explicit' | 'matched' | 'invoked', string> = localize({
  always: 'Always on',
  explicit: 'Manual',
  matched: 'Auto-match',
  invoked: 'Invoked',
})

const SKIPPED_LABEL: Record<CodaReason, string> = localize({
  sharing: 'This may be sent to someone else, so your memories were left out.',
  asked: 'As you asked, past memories were left out.',
  current_only: 'As you asked, chat history and memories were left out.',
  sensitive: 'The message may contain a key or other secret, so memories weren’t searched.',
  long: 'The message is long, so memories weren’t searched.',
  changed: 'Memories couldn’t be checked, so none were used this time.',
})

export function ContextTraceBar({ trace, onSource, conversationId, sessionId, messageId, onOpenMemoryCenter, onOpenSkillCenter }: {
  trace: ContextTrace
  onSource?: (id: string, at: number) => void
  conversationId: string
  sessionId?: string
  messageId: string
  onOpenMemoryCenter?: () => void
  onOpenSkillCenter?: () => void
}) {
  const [open, setOpen] = useState(false)
  const quotes = trace.loadedMemories.filter(m => m.quote)
  const notes = trace.loadedMemories.filter(m => !m.quote)
  const skills = trace.loadedSkills
  const gap = trace.memoryGap
  const skipped = trace.coda?.mode === 'unavailable' ? t("Memories couldn’t be checked, so none were used this time.") : trace.coda?.reason && SKIPPED_LABEL[trace.coda.reason]
  const notice = skipped && <span className="cete_hint cete_trace_skipped">{skipped}</span>
  const remembered = quotes.length > 0 || notes.length > 0
  if (!gap && !remembered && !skills.length) return notice || null
  const summary = [
    quotes.length > 0 && t("Used things you said: {count}", { count: quotes.length }),
    notes.length > 0 && t("Memories used: {count}", { count: notes.length }),
    skills.length === 1 ? t("Used the {name} skill", { name: skills[0]!.name }) : skills.length > 1 && t("Skills used: {count}", { count: skills.length }),
  ].filter(Boolean)
  return (<>
    {notice}
    <div className="cete_trace_wrap" data-open={open}>
      <button type="button" className="cete_trace_toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        {gap && <MemoryUseHint advice={gap} brief />}
        {summary.length > 0 && <Icon name={quotes.length ? 'quote' : notes.length ? 'brain' : 'sparkle'} size={13} />}
        {summary.map(text => <span key={String(text)}>{text}</span>)}
        <Icon name="chevronDown" size={13} className="cete_trace_chev" />
      </button>
      {open && <div className="cete_trace_panel">
        {trace.judgmentSource && <JudgmentNote source={trace.judgmentSource} />}
        {gap && <div className="cete_use_gap"><MemoryUseHint advice={gap} /></div>}
        {quotes.map(m => {
          const [said] = m.quote!.spans
          return <div className="cete_use_record" key={m.id}>
            <span>“{m.preview}”{m.truncated ? t("(Truncated to fit the budget)") : ''}</span>
            <span className="cete_use_from">
              {m.quote!.spans.some(s => s.use === 'schedule') && <span>{t("Due today")}</span>}
              {said && <time title={new Date(said.at).toLocaleString(getLocale())}>
                {new Date(said.at).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' })}</time>}
              {said && onSource && <button type="button" className="cete_icon_btn" title={t("View original")} aria-label={t("View original")}
                onClick={() => onSource(m.quote!.messageId, said.at)}><Icon name="external" size={14} /></button>}
              {m.judgmentRef && <ReportMisuse id={m.id} sessionId={sessionId} conversationId={conversationId} messageId={messageId} />}
            </span>
          </div>
        })}
        {notes.map(m => <div className="cete_use_record" key={m.id}>
          <span>{m.preview}{m.truncated ? t("(Truncated to fit the budget)") : ''}</span>
          <span className="cete_use_from">
            {m.use && <MemoryUseHint advice={m.use} />}
            <span>{m.scope === 'room' && m.type === 'decision' ? t("Room decision") : TRACE_SCOPE_LABEL[m.scope]}{m.semantic && ' · ' + t("Semantic match")}</span>
            {m.judgmentRef && <ReportMisuse id={m.id} sessionId={sessionId} conversationId={conversationId} messageId={messageId} />}
          </span>
        </div>)}
        {skills.map(s => <div className="cete_use_record" key={s.id}>
          <span>{t("Skill: {name}", { name: s.name })}{s.truncated ? t("(Instructions were too long and truncated to fit the budget)") : ''}</span>
          <span className="cete_use_from"><span>{TRACE_REASON_LABEL[s.reason]}</span></span>
        </div>)}
        <div className="cete_trace_manage">
          {(remembered || gap) && onOpenMemoryCenter && <button type="button" className="cete_text_action" onClick={onOpenMemoryCenter}>{t("Manage memory")}</button>}
          {skills.length > 0 && onOpenSkillCenter && <button type="button" className="cete_text_action" onClick={onOpenSkillCenter}>{t("Manage skills")}</button>}
        </div>
      </div>}
    </div>
  </>)
}

export function BranchButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="cete_icon_btn" title={t("Branch from here")} aria-label={t("Branch from here")}
    disabled={disabled} onClick={onClick}><Icon name="relay" size={14} /></button>
}

export function MessageActions({
  onBranch,
  text,
  copyLabel,
  disabled,
  onReply,
  onRegenerate,
  onSaveMemory,
  onSaveSkill,
  onDelete,
}: {
  messageId: string
  text: string | ((signal: AbortSignal) => Promise<string>)
  copyLabel: string
  disabled?: boolean
  onBranch?: () => void
  onReply?: () => void
  onRegenerate?: () => void
  onSaveMemory?: () => void
  onSaveSkill?: () => void
  onDelete?: () => void
}) {
  const [copied, setCopied] = useState<boolean>()
  const pending = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => pending.current?.abort(), [])
  const copy = async () => {
    pending.current?.abort()
    const request = pending.current = new AbortController()
    try {
      const value = typeof text === 'string' ? text : await text(request.signal)
      if (!request.signal.aborted) setCopied(await copyText(value))
    } catch {
      if (!request.signal.aborted) setCopied(false)
    }
    setTimeout(() => { if (!request.signal.aborted) setCopied(undefined) }, 1400)
  }
  const label = copied === undefined ? copyLabel : copied ? t("Copied") : t("Copy failed")
  return (
    <div className="cete_msg_actions">
      <button type="button" className="cete_icon_btn" title={label} aria-label={label} onClick={copy}>
        <Icon name={copied === undefined ? 'copy' : copied ? 'check' : 'x'} size={15} />
      </button>
      {onReply ? (
        <button type="button" className="cete_icon_btn" title={t("Reply / Quote")} aria-label={t("Reply / Quote")} onClick={onReply}>
          <Icon name="reply" size={14} />
        </button>
      ) : null}
      {onBranch && <BranchButton disabled={disabled} onClick={onBranch} />}
      {onRegenerate ? (
        <button type="button" className="cete_icon_btn" title={t("Regenerate")} aria-label={t("Regenerate")} disabled={disabled} onClick={onRegenerate}>
          <Icon name="refresh" size={14} />
        </button>
      ) : null}
      {onSaveMemory ? (
        <button type="button" className="cete_icon_btn cete_remember_btn" title={t("Save as memory")} aria-label={t("Save as memory")} disabled={disabled} onClick={onSaveMemory}>
          <Icon name="brain" size={15} />
        </button>
      ) : null}
      {onSaveSkill ? (
        <button type="button" className="cete_icon_btn" title={t("Save this session as a skill")} aria-label={t("Save as skill")} disabled={disabled} onClick={onSaveSkill}>
          <Icon name="sparkle" size={14} />
        </button>
      ) : null}
      {onDelete ? (
        <button type="button" className="cete_icon_btn cete_icon_danger" title={t("Delete message")} aria-label={t("Delete message")} disabled={disabled} onClick={onDelete}>
          <Icon name="trash" size={14} />
        </button>
      ) : null}
    </div>
  )
}
