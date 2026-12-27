import { activityCounts, toolActivity, type Activity } from './workbench/toolActivity.ts'
import { JudgmentNote, ReportMisuse } from './memory/JudgmentFeedback.tsx'
import { MemoryUseHint } from './memory/MemoryUseHint.tsx'
import { localize, t } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import type { ContextTrace, ToolStep } from '../shared/types.ts'
import { Icon } from './icons.tsx'
import { WorkspaceLink } from './WorkspaceLink.tsx'
import { linkedFile, BotInlineChip, SafeMarkdown, useBotMention, type WorkspaceLinks } from './markdown.tsx'

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return t("0 秒")
  if (ms < 100) return t("<0.1 秒")
  const s = ms / 1000
  if (s < 10) return t("{seconds} 秒", { seconds: s.toFixed(1) })
  const total = Math.round(s)
  if (total < 60) return t("{seconds} 秒", { seconds: total })
  return t("{minutes} 分 {seconds} 秒", { minutes: Math.floor(total / 60), seconds: total % 60 })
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
 * - live: shimmering thinking label + ticking timer, body follows new text until the reader scrolls up.
 * - done: completed thinking label with elapsed duration, collapsed by default.
 */
export function ThinkingBlock({ text, live, startedAt, thinkingMs, defaultExpanded = false }: {
  text: string
  live: boolean
  startedAt?: number
  thinkingMs?: number
  defaultExpanded?: boolean
}) {
  const [open, setOpen] = useState(live && defaultExpanded)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const now = useTicker(live)
  const prevLive = useRef(live)
  const followText = useRef(true)

  useEffect(() => {
    if (prevLive.current !== live) {
      followText.current = true
      setOpen(live && defaultExpanded)
    }
    prevLive.current = live
  }, [live, defaultExpanded])

  useEffect(() => {
    if (live && open && followText.current && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [text, live, open])

  const elapsed = (thinkingMs ?? 0) + (live && startedAt ? Math.max(0, now - startedAt) : 0)
  return (
    <div className="cete_think" data-live={live} data-open={open}>
      <button type="button" className="cete_think_head" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <Icon name="brain" size={14} />
        {live ? (
          <span className="cete_shimmer">{t("正在思考")}</span>
        ) : (
          <span>{elapsed > 0 ? t("思考了 {duration}", { duration: formatDuration(elapsed) }) : t("思考过程")}</span>
        )}
        {live && elapsed > 0 ? <span className="cete_think_timer">{formatDuration(elapsed)}</span> : null}
        <Icon name="chevronDown" size={14} className="cete_think_chev" />
      </button>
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

const TOOL_DISPLAY_NAMES: Record<string, string> = localize({
  cete_dm: "协作私信",
  cete_handoff: "移交发言",
  cete_delegate_async: "派发后台任务",
  cete_task_status: "查询任务状态",
  list: "列目录",
  read: "读取",
  write: "新建文件",
  edit: "修改文件",
  grep: "检索",
  git_diff: "查看变更",
  apply_patch: "应用补丁",
})

function prettyToolName(name: string): string {
  return t(TOOL_DISPLAY_NAMES[name] ?? name.replace(/^mcp__/, '').replace(/__/g, ' · '))
}

function stepActionLabel(name: string, kind: Activity, running: boolean): string {
  if (running && kind !== 'other') return activityLabels[kind][0]
  if (Object.hasOwn(TOOL_DISPLAY_NAMES, name)) return t(TOOL_DISPLAY_NAMES[name]!)
  return actionNames[kind] ?? prettyToolName(name)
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

const activityLabels: Record<Activity, [string, string]> = localize({
  command: ["运行命令", "执行命令 {count} 次"],
  read: ["读取文件", "读取 {count} 次"],
  edit: ["修改文件", "编辑 {count} 次"],
  search: ["查找文件与内容", "检索 {count} 次"],
  web: ["查询网页", "查询网页 {count} 次"],
  image: ["查看图片", "查看图片 {count} 次"],
  delegate: ["派发后台任务", "派发任务 {count} 次"],
  consult: ["请教队友", "请教队友 {count} 次"],
  handoff: ["移交发言", "接力 {count} 次"],
  child: ["启动子代理", "已派出子代理 {count} 次"],
  other: ["调用工具", "调用工具 {count} 次"],
})

export function processSummary(steps: ToolStep[], live = false): string {
  const { done, active, failed, declined } = activityCounts(steps)
  const highlights = Array.from(done, ([kind, count]) => t(activityLabels[kind][1], { count }))
  if (active.length && !live) highlights.push(t("{count} 项没有返回结果", { count: active.length }))
  if (failed.length) highlights.push(t("{count} 项失败", { count: failed.length }))
  if (declined.length) highlights.push(t("{count} 项被你拒绝", { count: declined.length }))
  return highlights.join(' · ')
}

function activityIcon(name: string) {
  switch (toolActivity(name)) {
    case 'command': return 'terminal'
    case 'read': return 'file'
    case 'edit': return 'edit'
    case 'image': return 'image'
    case 'search': case 'web': return 'search'
    case 'delegate': case 'handoff': case 'consult': case 'child': return 'users'
    default: return 'wrench'
  }
}

const actionNames: Partial<Record<Activity, string>> = localize({
  command: "执行命令", read: "读取", edit: "编辑", web: "查询网页", search: "检索", image: "查看图片",
  child: "启动子代理", delegate: "派发后台任务", handoff: "移交发言",
})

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
  const copyLabel = command ? t("复制命令") : result ? t("复制结果") : t("复制参数")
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
      {kind === 'child' && step.status === 'done' &&
        <div className="cete_hint">{t("已收到派出请求的返回信息，子代理的完成情况请查看宿主结果。")}</div>}
      {result !== undefined && <pre>{result || t("(空)")}</pre>}
      {raw && raw !== '{}' && (!command || Object.keys(args ?? {}).length > 1) &&
        <details className="cete_raw_args" open={!command && !result || undefined}>
          <summary>{t("参数")}</summary><pre>{raw}</pre>
        </details>}
      <footer>
        {step.status === 'done' && <Icon name="check" size={13} />}
        {step.status === 'done' ? t("成功") : step.declined ? t("你已拒绝") : step.status === 'error' ? t("失败") : live ? t("执行中") : t("未返回")}
      </footer>
    </div>
  </div>
}

export function ToolSteps({ steps, live, defaultExpanded = true, senderId, senderName, workspace, waitingCalls }: {
  /** Calls that wait for the user's approval. */
  waitingCalls?: ReadonlySet<string>
  workspace?: WorkspaceLinks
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
  const { active, failed } = activityCounts(steps)
  const isWaiting = (step: ToolStep) => step.status === 'running' && Boolean(waitingCalls?.has(step.callId))
  const now = useTicker(live && active.some(step => !isWaiting(step)), 500)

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
  const visibleSteps = collapsed ? [...failed, ...active.slice(-1)] : steps
  const summary = processSummary(steps, live)

  return (
    <div className="cete_steps" data-collapsed={collapsed ? 'true' : undefined}>
      {collapsible && (
        <button type="button" className="cete_steps_toggle" aria-expanded={listOpen} onClick={() => setListOpen(v => !v)}>
          <Icon name="layers" size={14} />
          <span className="cete_steps_toggle_label">
            {summary}{summary && active.length ? ' · ' : ''}
            {active.length > 0 && t("{count} 项进行中", { count: active.length })}
          </span>
          <Icon name={listOpen ? 'chevronDown' : 'chevronRight'} size={13} />
        </button>
      )}
      <div
        ref={listRef}
        className={live && listOpen && steps.length > 1 ? 'cete_steps_scroll' : undefined}
        onScroll={live && listOpen && steps.length > 1 ? handleListScroll : undefined}
      >
      {visibleSteps.map(step => {
        const isOpen = expanded === step.callId
        const waiting = live && isWaiting(step)
        const running = live && step.status === 'running' && !waiting
        const dur = (step.endedAtMs ?? (running ? now : step.startedAtMs)) - step.startedAtMs
        const duration = waiting ? t("等你批准") : step.declined ? t("你已拒绝") : step.status === 'error' ? t("失败") : !live && step.status === 'running' ? t("未返回") : formatDuration(dur)
        const kind = toolActivity(step.name)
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
            <div key={step.callId} className="cete_step cete_dm_step" data-status={step.status}>
              <div className="cete_step_head">
                <span className="cete_dm_icon">
                  {running ? <span className="cete_spinner" /> : <Icon name="mail" size={15} strokeWidth={2} />}
                </span>
                <span className="cete_dm_title">
                  <button type="button" className="cete_dm_toggle" aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : step.callId)}>{t("协作私信")}</button>
                  {(!isOpen || step.resultPreview === undefined) && target}
                  {!isOpen && subStepCount > 0 ? <span className="cete_dm_subcount">· {t("{count} 步工具", { count: subStepCount })}</span> : null}
                </span>
                <span className="cete_step_args" title={dmMsg}>{!isOpen && dmMsg}</span>
                <span className="cete_step_dur">{duration}</span>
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
          <div key={step.callId} className="cete_step" data-status={step.declined ? 'declined' : step.status} data-waiting={waiting || undefined}>
            <button type="button" className="cete_step_head" aria-expanded={isOpen} onClick={() => setExpanded(isOpen ? null : step.callId)}>
              <span className="cete_step_icon">
                {waiting ? <Icon name="ask" size={14} /> : step.status === 'error' ? <Icon name="x" size={13} /> : <Icon name={activityIcon(step.name)} size={14} />}
              </span>
              <span className={running ? 'cete_step_name cete_shimmer' : 'cete_step_name'} title={step.name}>
                {stepActionLabel(step.name, kind, running)}
              </span>
              <span className="cete_step_args" title={step.argsPreview}>{shortenPathArg(summarizeArgs(step.argsPreview), workspace?.root)}</span>
              <span className="cete_step_dur">{duration}</span>
              <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={13} />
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

/** Animated "diving" placeholder shown before the first token arrives. */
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
  bot: '智能体',
  room: '群聊',
})

const TRACE_REASON_LABEL: Record<'always' | 'explicit' | 'matched' | 'invoked', string> = localize({
  always: '始终启用',
  explicit: '手动调用',
  matched: '智能匹配',
  invoked: '主动调用',
})

export function ContextTraceBar({ trace, conversationId, sessionId, messageId, onOpenMemoryCenter, onOpenSkillCenter }: {
  trace: ContextTrace
  conversationId: string
  sessionId?: string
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
                    {m.judgmentRef && <ReportMisuse id={m.id} sessionId={sessionId} conversationId={conversationId} messageId={messageId} />}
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
  onReply,
  onRegenerate,
  onSaveMemory,
  onSaveSkill,
  onDelete,
}: {
  messageId: string
  text: string
  disabled?: boolean
  onReply?: () => void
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
      {onReply ? (
        <button type="button" className="cete_icon_btn" title={t("引用回复")} aria-label={t("引用回复")} onClick={onReply}>
          <Icon name="reply" size={14} />
        </button>
      ) : null}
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
