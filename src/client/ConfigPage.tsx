import { getLocale, t, useLocaleRefresh } from './i18n.ts'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { SKILL_TEMPLATES, type SkillTemplate } from '../shared/templates.ts'
import type { CeteStatusSnapshot, SkillRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { fileSize } from './fileSize.ts'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { SmoothCollapse } from './ui.tsx'
import { setExpandedReplies, useExpandedReplies } from './replyPreferences.ts'
import { ensureCeteStyles } from './styles.ts'
import { DesktopOptions } from './settings/DesktopOptions.tsx'
import { BackupOptions } from './settings/BackupOptions.tsx'
import { modelLabel } from './workbench/display.tsx'
import { WorkbenchOptions } from './settings/WorkbenchOptions.tsx'
import { useWorkbenchPreferences } from './workbenchPreferences.ts'

export interface ConfigPageForm {
  readonly state: {
    readonly status: string
    readonly value?: Record<string, unknown>
    readonly revision?: number
    readonly writable: boolean
  }
  readonly mutate: (
    ops: ReadonlyArray<{ op: 'set'; path: string[]; value: unknown } | { op: 'unset'; path: string[] }>,
    expectedRevision?: number,
  ) => Promise<boolean>
}

export interface ConfigPageProps {
  closeGuard?: React.MutableRefObject<(() => boolean) | undefined>
  focusMemory?: boolean
  showPreview?: boolean
  view?: 'summary' | 'page'
  form?: ConfigPageForm
  openWorkbench?: () => void
  onClose?: () => void
  onOpenTool?: (tool: 'usage' | 'schedule' | 'host' | 'guide' | 'skills') => void
  renderInlineTool?: (tool: 'usage' | 'schedule' | 'host' | 'guide', back: () => void) => React.ReactNode
  initialInlineTool?: 'usage' | 'schedule' | 'host' | 'guide' | null
  closeBtnRef?: React.RefObject<HTMLButtonElement | null>
}

type SettingsTab = 'workbench' | 'skills' | 'preferences' | 'storage' | 'appearance' | 'sessions' | 'provider' | 'desktop'
type CleanupTarget = 'history' | 'attachments' | 'workspaces'

/** Parse a standard SKILL.md file (optional YAML frontmatter + markdown body). */
function parseSkillMarkdown(raw: string, fallbackName: string): { name: string; description: string; instructions: string } {
  const text = raw.replace(/\r\n/g, '\n').trim()
  let name = fallbackName.replace(/\.(md|markdown|txt)$/i, '').trim() || t("未命名技能")
  let description = ''
  let body = text

  const fm = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text)
  if (fm) {
    const header = fm[1] ?? ''
    body = (fm[2] ?? '').trim()
    for (const line of header.split('\n')) {
      const m = /^([A-Za-z0-9_-]+)\s*:\s*(.+)$/.exec(line.trim())
      if (!m) continue
      const key = m[1]!.toLowerCase()
      const val = m[2]!.trim().replace(/^['"]|['"]$/g, '')
      if (key === 'name' && val) name = val.slice(0, 80)
      if (key === 'description' && val) description = val.slice(0, 200)
    }
  }
  return { name, description, instructions: body || text }
}

function WorkbenchPreview({ openWorkbench, onSettings }: Pick<ConfigPageProps, 'openWorkbench'> & { onSettings: () => void }) {
  const [failed, setFailed] = useState(false)
  const [src, setSrc] = useState('')
  const locale = getLocale()

  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    // Desktop hosts can route fetch through the DSH connection instead of HTTP.
    void fetch(`/api/cete/workbench-preview?lang=${locale}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Preview unavailable')
        return response.blob()
      })
      .then(blob => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [locale])

  return (
    <section className="cete_cfg_wrap">
      <div className="cete_cfg_head">
        <strong>{t("Cete 工作台")}</strong>
        <div className="cete_preview_actions">
          <button type="button" className="cete_btn" onClick={onSettings}>
            <Icon name="settings" size={14} />{t("Cete 设置")}
          </button>
          {openWorkbench && (
            <button type="button" className="cete_btn cete_btn_primary" onClick={openWorkbench}>
              {t("打开工作台")}
            </button>
          )}
        </div>
      </div>
      {failed ? t("暂时无法加载工作台预览") : src && (
        <img width={2048} height={1536} className="cete_preview_image" src={src} alt={t("Cete 管家欢迎页，可组建多角色群聊或创建专属助手")}
          onError={() => setFailed(true)} />
      )}
    </section>
  )
}

function readPreferences(value: Record<string, unknown>) {
  return {
    defaultProvider: String(value.defaultProvider ?? ''),
    defaultModel: String(value.defaultModel ?? ''),
    defaultTimeoutSec: String(value.defaultTimeoutSec ?? 300),
    maxHistoryMessages: String(value.maxHistoryMessages ?? 40),
    maxAttachmentMb: String(value.maxAttachmentMb ?? 25),
    memoryWritePolicy: String(value.memoryWritePolicy ?? 'suggest'),
    semanticRecall: Boolean(value.semanticRecall ?? false),
    enableAgentMode: Boolean(value.enableAgentMode ?? true),
  }
}

type Preferences = ReturnType<typeof readPreferences>
type PreferenceKey = keyof Preferences

export function ConfigPage({ onOpenTool, renderInlineTool, initialInlineTool = null, closeGuard, focusMemory, showPreview, view = 'page', form, openWorkbench, onClose, closeBtnRef }: ConfigPageProps) {
  useLocaleRefresh()
  ensureCeteStyles()
  const [showSettings, setShowSettings] = useState(false)
  const preview = showPreview && !showSettings
  const preferencesId = React.useId()
  const desktop = typeof window !== 'undefined' && !!window.ceteDesktop
  const prefs = useWorkbenchPreferences()
  const [tab, setTab] = useState<SettingsTab>(initialInlineTool ? 'workbench' : desktop && !focusMemory ? 'provider' : 'preferences')
  const [inlineTool, setInlineTool] = useState<'usage' | 'schedule' | 'host' | 'guide' | null>(initialInlineTool)
  const [query, setQuery] = useState('')
  const [compactTabs, setCompactTabs] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(max-width: 767px)')
    const sync = () => setCompactTabs(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [statusError, setStatusError] = useState('')
  const expandedReplies = useExpandedReplies()
  const [temporary, setTemporary] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState('')

  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [customEditorOpen, setCustomEditorOpen] = useState(false)
  const [editingSkillId, setEditingSkillId] = useState<string>('')
  const [skillName, setSkillName] = useState('')
  const [skillDesc, setSkillDesc] = useState('')
  const [skillInstructions, setSkillInstructions] = useState('')
  const [skillSaving, setSkillSaving] = useState(false)
  const [installingId, setInstallingId] = useState('')
  const [skillError, setSkillError] = useState('')
  const [skillNotice, setSkillNotice] = useState('')
  const [deleteSkillTarget, setDeleteSkillTarget] = useState<SkillRecord | null>(null)
  const [deletingSkill, setDeletingSkill] = useState(false)
  const skillFileRef = useRef<HTMLInputElement | null>(null)

  const [cleanupConfirm, setCleanupConfirm] = useState<CleanupTarget | null>(null)
  const [cleaningUp, setCleaningUp] = useState(false)
  const [cleanupNotice, setCleanupNotice] = useState('')
  const [workspaceUse, setWorkspaceUse] = useState<Awaited<ReturnType<typeof ceteApi.measureWorkspaces>> | 'unknown'>()

  const memoryControl = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    if (!focusMemory) return
    const frame = requestAnimationFrame(() => {
      memoryControl.current?.focus()
      memoryControl.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focusMemory])
  const currentVal = form?.state.value ?? {}
  const current = readPreferences(currentVal)
  const revision = form?.state.revision
  const [draft, setDraft] = useState<{ revision?: number; changes: Partial<Preferences> }>()
  const { defaultProvider, defaultModel, defaultTimeoutSec, maxHistoryMessages, maxAttachmentMb,
    memoryWritePolicy: writePolicy, semanticRecall, enableAgentMode } = { ...current, ...draft?.changes }
  const conflict = !!draft && draft.revision !== revision
  const readOnly = saving || !form?.state.writable
  const change = <K extends PreferenceKey>(key: K, value: Preferences[K]) => {
    setSavedNotice('')
    setDraft(previous => {
      const changes = { ...previous?.changes, [key]: value }
      if (value === current[key]) delete changes[key]
      return Object.keys(changes).length ? { revision: previous ? previous.revision : revision, changes } : undefined
    })
  }
  useEffect(() => {
    if (!closeGuard) return
    closeGuard.current = () => !saving && (!draft || window.confirm(t("放弃未保存的通用设置？")))
    return () => { closeGuard.current = undefined }
  }, [closeGuard, saving, draft])

  const loadStatus = useCallback(async () => {
    setStatusError('')
    try {
      const [s, skillList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listSkills(),
      ])
      setStatus(s)
      setSkills(skillList)
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    if (view === 'summary' || preview) return
    void loadStatus()
  }, [loadStatus, preview, view])

  if (view === 'summary') {
    return (
      <span>
        DSH 原生多角色协作工作台（支持 Chat / Agent、技能中心与团队房间）。
      </span>
    )
  }

  if (preview) {
    return <WorkbenchPreview openWorkbench={openWorkbench} onSettings={() => setShowSettings(true)} />
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form || !draft || readOnly || conflict) return
    setSaving(true)
    setSavedNotice('')
    try {
      const values = {
        defaultProvider: defaultProvider.trim(), defaultModel: defaultModel.trim(),
        defaultTimeoutSec: Math.min(Math.max(Number(defaultTimeoutSec) || 300, 10), 1800),
        maxHistoryMessages: Math.min(Math.max(Number(maxHistoryMessages) || 40, 4), 200),
        maxAttachmentMb: Math.min(Math.max(Number(maxAttachmentMb) || 25, 1), 100),
        memoryWritePolicy: writePolicy, semanticRecall, enableAgentMode,
      }
      const keys = Object.keys(draft.changes) as PreferenceKey[]
      const ok = await form.mutate(keys.map(key => ({ op: 'set', path: [key], value: values[key] })), draft.revision)
      if (ok) {
        setDraft(undefined)
        void loadStatus()
      }
      setSavedNotice(ok ? t("已保存") : t("保存失败，已保留你的修改。"))
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const resetSkillForm = () => {
    setEditingSkillId('')
    setSkillName('')
    setSkillDesc('')
    setSkillInstructions('')
    setSkillError('')
    setCustomEditorOpen(false)
  }

  const handleEditSkill = (skill: SkillRecord) => {
    setEditingSkillId(skill.id)
    setSkillName(skill.name)
    setSkillDesc(skill.description)
    setSkillInstructions(skill.instructions)
    setSkillError('')
    setSkillNotice('')
    setCustomEditorOpen(true)
  }

  const handleInstallTemplate = async (tpl: SkillTemplate) => {
    setInstallingId(tpl.id)
    setSkillError('')
    setSkillNotice('')
    try {
      await ceteApi.saveSkill({
        name: tpl.name,
        description: tpl.description,
        instructions: tpl.instructions,
      })
      await loadStatus()
      setSkillNotice(t("已添加技能「{name}」", { name: tpl.name }))
      setTimeout(() => setSkillNotice(''), 2500)
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : String(err))
    } finally {
      setInstallingId('')
    }
  }

  const handleImportSkillFile = async (file: File) => {
    setSkillError('')
    setSkillNotice('')
    try {
      const raw = await file.text()
      const parsed = parseSkillMarkdown(raw, file.name)
      setEditingSkillId('')
      setSkillName(parsed.name)
      setSkillDesc(parsed.description)
      setSkillInstructions(parsed.instructions)
      setCustomEditorOpen(true)
      setSkillNotice(t("已解析 {file}，核对后点击保存即可添加", { file: file.name }))
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!skillName.trim() || !skillInstructions.trim()) {
      setSkillError(t("技能名称和指令不能为空。"))
      return
    }
    setSkillSaving(true)
    setSkillError('')
    setSkillNotice('')
    try {
      await ceteApi.saveSkill({
        ...(editingSkillId ? { id: editingSkillId } : {}),
        name: skillName.trim(),
        description: skillDesc.trim(),
        instructions: skillInstructions.trim(),
      })
      resetSkillForm()
      await loadStatus()
      setSkillNotice(t("已保存到技能中心"))
      setTimeout(() => setSkillNotice(''), 2500)
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : String(err))
    } finally {
      setSkillSaving(false)
    }
  }

  const confirmDeleteSkill = async () => {
    if (!deleteSkillTarget) return
    setDeletingSkill(true)
    setSkillError('')
    try {
      await ceteApi.deleteSkill(deleteSkillTarget.id)
      if (editingSkillId === deleteSkillTarget.id) resetSkillForm()
      setDeleteSkillTarget(null)
      await loadStatus()
    } catch (err) {
      setDeleteSkillTarget(null)
      setSkillError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeletingSkill(false)
    }
  }

  const confirmCleanup = async () => {
    if (!cleanupConfirm) return
    setCleaningUp(true)
    setCleanupNotice('')
    try {
      const res = await ceteApi.cleanupStorage({
        clearHistory: cleanupConfirm === 'history',
        clearAttachments: cleanupConfirm === 'attachments',
        clearWorkspaces: cleanupConfirm === 'workspaces',
      })
      setCleanupConfirm(null)
      await loadStatus()
      if (cleanupConfirm === 'history') setCleanupNotice(t("已清理 {count} 条对话记录", { count: res.historyCleared }))
      else if (cleanupConfirm === 'attachments') setCleanupNotice(t("已清理 {count} 个附件缓存", { count: res.attachmentsCleared }))
      else setCleanupNotice(t("已清理 {count} 个托管工作目录", { count: res.workspacesCleared }))
      setTimeout(() => setCleanupNotice(''), 3500)
    } catch (err) {
      setCleanupConfirm(null)
      setCleanupNotice(t("清理失败：{error}", { error: err instanceof Error ? err.message : String(err) }))
    } finally {
      setCleaningUp(false)
    }
  }

  const installedNames = new Set(skills.map(s => s.name.toLowerCase()))

  const askWorkspaceCleanup = () => {
    setWorkspaceUse(undefined)
    setCleanupConfirm('workspaces')
    void ceteApi.measureWorkspaces().then(setWorkspaceUse, () => setWorkspaceUse('unknown'))
  }
  const workspaceMessage = workspaceUse === undefined ? t("正在统计文件…")
    : workspaceUse === 'unknown' ? t("无法统计文件数量。继续将永久删除智能体在托管目录中创建的全部文件。")
    : !workspaceUse.files ? t("托管目录里没有文件。")
    : t("将永久删除智能体创建的 {count} 个文件（{size}），你自己指定的项目目录不受影响。需要保留的内容请先从这里复制：{path}", {
      count: workspaceUse.files + (workspaceUse.partial ? '+' : ''), size: fileSize(workspaceUse.bytes), path: workspaceUse.path,
    })

  const CLEANUP_META: Record<CleanupTarget, { title: string; message: string; confirmLabel: string }> = {
    history: {
      title: t("清理全部对话历史"),
      message: t("将清空所有智能体与团队房间的历史对话记录（不会删除角色本身）。此操作无法撤销。"),
      confirmLabel: t("确认清理历史"),
    },
    attachments: {
      title: t("清理附件缓存"),
      message: t("将删除所有已上传的图片与文件附件缓存。历史消息中的附件将无法再预览。"),
      confirmLabel: t("确认清理附件"),
    },
    workspaces: {
      title: t("清理全部托管工作目录"),
      message: workspaceMessage,
      confirmLabel: t("确认清理工作区"),
    },
  }

  const sections: Record<SettingsTab, { label: string; subtitle: string; icon: React.ComponentProps<typeof Icon>['name']; keywords: string }> = {
    workbench: { label: t("工作台工具"), subtitle: t("管理用量和定时任务，查看工具与指南"),
      icon: 'layers', keywords: '工作台 使用指南 预算 用量 定时 任务 工作区 工具 宿主 schedule usage budget tools host guide' },
    preferences: { label: t("通用设置"), subtitle: desktop ? t("设置消息显示、记忆偏好和执行限制") : t("调整消息显示、默认模型、记忆偏好与高级参数"),
      icon: 'settings', keywords: '通用 记忆 语义 上下文 超时 附件 执行 general memory recall context timeout attachments agent' + (desktop ? '' : ' 模型 model provider') },
    sessions: { label: t("会话与输入"), subtitle: t("设置工作台启动行为、新会话上下文和发送方式"),
      icon: 'history', keywords: '会话 启动 上下文 快捷键 草稿 预览 发送 session context shortcuts enter draft preview send' },
    appearance: { label: t("外观与导航"), subtitle: t("调整主题、阅读体验和侧栏布局"),
      icon: 'sidebar', keywords: '外观 导航 字号 主题 深色 浅色 语言 侧栏 动画 动效 未读 appearance theme font language sidebar animation motion unread' },
    skills: { label: t("技能中心"), subtitle: t("添加常用技能或导入 SKILL.md，在聊天框输入 / 快捷调用"), icon: 'sparkle', keywords: '技能 导入 skills import' },
    storage: { label: t("存储与诊断"), subtitle: t("查看运行状态，按需清理历史记录、附件缓存或托管工作区"),
      icon: 'archive', keywords: '清理 数据 存储 历史 目录 诊断 storage data history diagnostics cleanup' + (desktop ? ' 备份 迁移 导入 恢复 backup migration restore import export' : '') },
    provider: { label: t("模型与连接"), subtitle: t("管理服务商、密钥和默认模型"),
      icon: 'cpu', keywords: '模型 连接 密钥 推理 model provider deepseek moonshot kimi qwen 阿里云 百炼 千问 zhipu 智谱 glm siliconflow 硅基流动 openai gpt google gemini groq openrouter api key reasoning effort' },
    desktop: { label: t("桌面与工具"), subtitle: t("管理工作目录、工具执行和桌面行为"),
      icon: 'wrench', keywords: '桌面 工具 工作目录 窗口 托盘 开机 通知 desktop tools workspace folder tray startup notifications' },
  }
  const order: SettingsTab[] = desktop
    ? ['provider', 'preferences', 'sessions', 'appearance', 'desktop', 'skills', 'storage']
    : ['preferences', 'skills', 'storage', 'sessions', 'appearance']
  if (onOpenTool) order.push('workbench')
  const filtered = order.filter(key => {
    const { label, subtitle, keywords } = sections[key]
    return (label + ' ' + subtitle + ' ' + keywords).toLowerCase().includes(query.trim().toLowerCase())
  })
  const selected = filtered.includes(tab) ? tab : filtered[0]

  return (
    <div className="cete_cfg_shell" {...prefs.attributes}>
      <aside className="cete_cfg_nav" aria-label={t("设置分区")}>
        <div className="cete_cfg_nav_top" data-window-drag="">
          {onClose ? (
            <button ref={closeBtnRef} type="button" className="cete_cfg_back_btn" title={t("返回工作台（Esc）")} onClick={onClose} aria-label={t("返回工作台")}>
              <Icon name="arrowLeft" size={15} />
              <span>{t("返回工作台")}</span>
            </button>
          ) : null}
          <div id="cete-settings-title" className="cete_cfg_nav_title">{t("Cete 设置")}</div>
        </div>
        <label className="cete_cfg_search">
          <Icon name="search" size={14} />
          <input type="search" value={query} aria-label={t("搜索设置")} placeholder={t("搜索设置")}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape' && query) {
                event.stopPropagation()
                setQuery('')
              }
              if (event.key === 'Enter' && selected) { setTab(selected); setQuery('') }
            }} />
        </label>
        {!filtered.length && <span className="cete_hint" role="status">{t("没有匹配的设置")}</span>}
        <div className="cete_cfg_nav_list" role="tablist" aria-orientation={compactTabs ? 'horizontal' : 'vertical'} aria-label={t("设置分区")}
          onKeyDown={event => {
            const tabs = Array.from(event.currentTarget.querySelectorAll('button'))
            const index = tabs.indexOf(event.target as HTMLButtonElement)
            const keys: Record<string, number> = { ArrowUp: index - 1, ArrowLeft: index - 1, ArrowDown: index + 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }
            const next = keys[event.key]
            if (typeof next !== 'number') return
            event.preventDefault()
            const button = tabs[(next + tabs.length) % tabs.length]
            button?.focus()
            button?.click()
          }}>
          {filtered.map(key => (
            <button
              key={key}
              type="button"
              role="tab"
              className="cete_cfg_nav_item"
              aria-selected={tab === key}
              tabIndex={selected === key ? 0 : -1}
              data-active={tab === key}
              aria-controls={preferencesId + '-panel'}
              id={preferencesId + '-' + key}
              onClick={() => { setTab(key); setInlineTool(null); setQuery('') }}
            >
              <Icon name={sections[key].icon} size={15} />
              <span>{sections[key].label}</span>
              <span className="cete_nav_check" aria-hidden="true">{tab === key && <Icon name="check" size={14} />}</span>
            </button>
          ))}
        </div>
        {openWorkbench ? (
          <div className="cete_cfg_nav_foot">
            <button type="button" className="cete_btn cete_btn_primary" style={{ width: '100%', justifyContent: 'center' }} onClick={openWorkbench}>
              {t("打开工作台")}
            </button>
          </div>
        ) : null}
      </aside>

      <div className="cete_cfg_main">
        <div className="cete_cfg_main_head" data-window-drag="">
          <div className="cete_cfg_main_head_left">
            {tab === 'workbench' && inlineTool ? (
              <button type="button" className="cete_btn cete_btn_ghost cete_cfg_inline_back" onClick={() => setInlineTool(null)}>
                <Icon name="arrowLeft" size={14} />{t("返回工作台工具")}
              </button>
            ) : null}
            <div className="cete_cfg_main_title">
              {tab === 'workbench' && inlineTool
                ? inlineTool === 'usage' ? t("用量与预算")
                  : inlineTool === 'schedule' ? t("定时任务")
                  : inlineTool === 'host' ? (desktop ? t("工作区工具") : t("宿主工具"))
                  : t("使用指南")
                : sections[tab].label}
            </div>
            {!(tab === 'workbench' && inlineTool) && <div className="cete_cfg_main_sub">{sections[tab].subtitle}</div>}
          </div>
          {showPreview && (
            <button type="button" className="cete_btn" onClick={() => setShowSettings(false)}>
              <Icon name="arrowLeft" size={14} />{t("返回预览")}
            </button>
          )}
        </div>
        <div key={tab + ':' + (inlineTool ?? '')} className="cete_cfg_main_body" data-wide-tool={Boolean(tab === 'workbench' && inlineTool) || undefined} role="tabpanel" id={preferencesId + '-panel'}
          aria-label={sections[tab].label}>
          {tab === 'workbench' && inlineTool && renderInlineTool ? (
            <div className="cete_cfg_inline_tool">
              {renderInlineTool(inlineTool, () => setInlineTool(null))}
            </div>
          ) : tab === 'workbench' && (onOpenTool || renderInlineTool) && <div className="cete_cfg_card cete_utilities">
            {([
              ['usage', 'chart', t("用量与预算"), t("查看模型用量和预算提醒")],
              ['schedule', 'clock', t("定时任务"), t("安排周期性工作，检查执行记录")],
              ['host', 'wrench', desktop ? t("工作区工具") : t("宿主工具"), t("查看当前对象可以使用的工具")],
              ['guide', 'book', t("使用指南"), t("学习会话、群组协作和记忆的用法")],
            ] as const).map(([tool, icon, label, detail]) =>
              <button key={tool} type="button" aria-label={label} className={tool === 'guide' ? 'cete_guide_link' : undefined}
                onClick={() => {
                  if (renderInlineTool) setInlineTool(tool)
                  else onOpenTool?.(tool)
                }}>
                <Icon name={icon} size={18} />
                <span><strong>{label}</strong><small>{detail}</small></span>
                <Icon name="chevronRight" size={15} />
              </button>)}
          </div>}
          {(tab === 'sessions' || tab === 'appearance') && <WorkbenchOptions section={tab} />}
          {desktop && (tab === 'desktop' || tab === 'provider') && <DesktopOptions section={tab} />}

      {tab === 'skills' ? (
        <>
          <div className="cete_cfg_card">
            <div className="cete_cfg_head">
              <div>
                <div className="cete_card_title">{t("精选技能")}</div>
                <div className="cete_topbar_sub">{t("添加到技能库后，在聊天框输入 / 调用，或在角色中勾选启用")}</div>
              </div>
              <div className="cete_workspace_actions">
                {onOpenTool && <button type="button" className="cete_btn" onClick={() => onOpenTool('skills')}>
                  <Icon name="layers" size={14} />{t("打开技能库")}
                </button>}
                <input
                  ref={skillFileRef}
                  type="file"
                  accept=".md,.markdown,.txt"
                  style={{ display: 'none' }}
                  onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) void handleImportSkillFile(file)
                    e.target.value = ''
                  }}
                />
                <button type="button" className="cete_btn" onClick={() => skillFileRef.current?.click()}>
                  <Icon name="file" size={13} /> 导入 SKILL.md
                </button>
                <button type="button" className="cete_btn cete_btn_primary" onClick={() => { setEditingSkillId(''); setCustomEditorOpen(v => !v) }}>
                  <Icon name="plus" size={13} /> {customEditorOpen ? t("收起编辑器") : t("创建技能")}
                </button>
              </div>
            </div>

            {skillError ? <div className="cete_modal_error">{skillError}</div> : null}
            {skillNotice ? <div className="cete_hint" role="status">{skillNotice}</div> : null}

            {customEditorOpen ? (
              <form className="cete_skill_form" onSubmit={handleSaveSkill}>
                <div className="cete_field_grid">
                  <label className="cete_field">
                    <span className="cete_label">{t("技能名称")}</span>
                    <input className="cete_input" value={skillName} onChange={e => setSkillName(e.target.value)} placeholder={t("例如：周报整理")} maxLength={80} />
                  </label>
                  <label className="cete_field">
                    <span className="cete_label">{t("简介")}</span>
                    <input className="cete_input" value={skillDesc} onChange={e => setSkillDesc(e.target.value)} placeholder={t("一句话说明用途")} maxLength={200} />
                  </label>
                </div>
                <label className="cete_field">
                  <span className="cete_label">{t("技能指令（Markdown）")}</span>
                  <textarea className="cete_textarea" value={skillInstructions} onChange={e => setSkillInstructions(e.target.value)} placeholder={t("编写步骤、模板或输出规范…")} />
                </label>
                <div className="cete_confirm_foot" style={{ display: 'flex' }}>
                  <button type="button" className="cete_btn" onClick={resetSkillForm}>{t("取消")}</button>
                  <button type="submit" className="cete_btn cete_btn_primary" disabled={skillSaving}>
                    {skillSaving ? t("保存中…") : editingSkillId ? t("更新技能") : t("保存技能")}
                  </button>
                </div>
              </form>
            ) : null}

            <div className="cete_skill_grid">
              {SKILL_TEMPLATES.map(tpl => {
                const installed = installedNames.has(tpl.name.toLowerCase())
                return (
                  <div key={tpl.id} className="cete_skill_card">
                    <div className="cete_skill_card_head">
                      <span className="cete_skill_card_name">{tpl.name}</span>
                      <span className="cete_chip">{tpl.category}</span>
                    </div>
                    <div className="cete_skill_card_desc">{tpl.description}</div>
                    <div className="cete_skill_card_foot">
                      {installed ? (
                        <span className="cete_chip" data-tone="agent"><Icon name="check" size={11} /> {t("已添加")}</span>
                      ) : (
                        <button
                          type="button"
                          className="cete_btn cete_btn_sm"
                          disabled={installingId === tpl.id}
                          onClick={() => void handleInstallTemplate(tpl)}
                        >
                          {installingId === tpl.id ? t("添加中…") : t("添加到技能库")}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="cete_cfg_card">
            <div className="cete_cfg_head">
              <div className="cete_card_title">{t("技能库（{count}）", { count: skills.length })}</div>
            </div>
            {skills.length === 0 ? (
              <div className="cete_hint">{t("技能库为空。请从上方添加技能或导入 SKILL.md。")}</div>
            ) : (
              <div className="cete_skill_installed_list">
                {skills.map(sk => (
                  <div key={sk.id} className="cete_skill_row">
                    <div className="cete_skill_row_info">
                      <div className="cete_skill_card_name">{sk.name}</div>
                      <div className="cete_topbar_sub">{sk.description || sk.instructions.slice(0, 80)}</div>
                    </div>
                    <div className="cete_workspace_actions">
                      <button type="button" className="cete_btn" onClick={() => handleEditSkill(sk)}>{t("编辑")}</button>
                      <button type="button" className="cete_btn cete_btn_danger" onClick={() => setDeleteSkillTarget(sk)}>{t("移除")}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : null}

      {tab === 'preferences' && (
        <div className="cete_cfg_card">
          <div className="cete_card_title">{t("消息显示")}</div>
          <label className="cete_member_row cete_reply_preference">
            <input type="checkbox" checked={expandedReplies}
              onChange={event => setTemporary(!setExpandedReplies(event.target.checked))} />
            <span>{t("默认展开执行过程和用量")}</span>
          </label>
          <div className="cete_pref_hint">
            {t("开启后，在正文上方显示思考和工具记录，下方显示模型、耗时与 Token 用量。私聊和群聊立即生效，单条消息仍可独立切换。")}
          </div>
          <span className="cete_pref_hint" role="status">
            {temporary ? t("浏览器禁止保存，仅本次有效。") : t("此偏好自动保存在当前浏览器。")}
          </span>
        </div>
      )}

      {tab === 'preferences' ? (
        form ? (
          <form id={preferencesId} className="cete_cfg_card" onSubmit={handleSave}>
            <div className="cete_card_title">{desktop ? t("执行偏好") : t("模型与执行偏好")}</div>
            {!desktop && <div className="cete_field_grid">
              <label className="cete_field">
                <span className="cete_label">{t("默认 Provider")}</span>
                <input className="cete_input" value={defaultProvider} disabled={readOnly} onChange={e => change('defaultProvider', e.target.value)} placeholder={t("留空跟随 DSH 默认")} />
              </label>
              <label className="cete_field">
                <span className="cete_label">{t("默认模型")}</span>
                <input className="cete_input" value={defaultModel} disabled={readOnly} onChange={e => change('defaultModel', e.target.value)} placeholder={t("留空跟随 DSH 默认")} />
              </label>
            </div>}

            <label className="cete_member_row">
              <input type="checkbox" checked={enableAgentMode} disabled={readOnly} onChange={e => change('enableAgentMode', e.target.checked)} />
              <span>{desktop ? t("允许智能体使用工作区工具") : t("允许智能体启用 Agent 模式（调用宿主工具与文件）")}</span>
            </label>

            <div className="cete_card_title">{t("记忆偏好")}</div>
            <label className="cete_field">
              <span className="cete_label">{t("保存记忆")}</span>
              <select ref={memoryControl} className="cete_input" value={writePolicy} disabled={readOnly} onChange={e => change('memoryWritePolicy', e.target.value)}>
                <option value="manual">{t("仅手动保存")}</option>
                <option value="suggest">{t("先询问我")}</option>
                <option value="learn">{t("自动记住明确约定（试用）")}</option>
                <option value="auto">{t("自动保存新增记忆")}</option>
              </select>
            </label>
            {writePolicy !== 'learn' && <div className="cete_hint">{writePolicy === 'manual'
              ? t("只保存你主动添加的内容。可在消息下选择「保存为记忆」。")
              : writePolicy === 'suggest' ? t("从对话中发现值得保留的内容时，先让你确认。")
                : t("允许自动新增记忆。建议定期在记忆中心检查内容和使用范围。")}</div>}
            {writePolicy === 'learn' && <div className="cete_hint">{t("后台模型会检查短消息，按原话保存到当前会话。群内约定对成员可见。存疑时先询问，会增加用量。")}</div>}

            <label className="cete_member_row">
              <input type="checkbox" checked={semanticRecall} disabled={readOnly} onChange={e => change('semanticRecall', e.target.checked)} />
              <span>{t("语义召回")}</span>
            </label>
            <div className="cete_hint">{writePolicy === 'suggest'
              ? t("后台模型会筛选记忆并核对时效。在建议模式下，还会检查当前短消息中的长期约定，需确认后生效。会增加模型用量，关闭后仍可按关键词查找。")
              : t("让后台模型筛选相关记忆并核对时效，会增加模型用量。关闭后仍可按关键词查找。")}</div>

            <SmoothCollapse title={t("高级参数")}>
                <div className="cete_field_grid">
                  <label className="cete_field">
                    <span className="cete_label">{t("单轮超时（秒，10~1800，默认 300）")}</span>
                    <input className="cete_input" type="number" min={10} max={1800} value={defaultTimeoutSec} disabled={readOnly} onChange={e => change('defaultTimeoutSec', e.target.value)} />
                  </label>
                  <label className="cete_field">
                    <span className="cete_label">{t("上下文条数上限（4~200）")}</span>
                    <input className="cete_input" type="number" min={4} max={200} value={maxHistoryMessages} disabled={readOnly} onChange={e => change('maxHistoryMessages', e.target.value)} />
                  </label>
                </div>
                <div className="cete_field_grid">
                  <label className="cete_field">
                    <span className="cete_label">{t("单附件上限（MiB，1~100）")}</span>
                    <input className="cete_input" type="number" min={1} max={100} value={maxAttachmentMb} disabled={readOnly} onChange={e => change('maxAttachmentMb', e.target.value)} />
                  </label>
                  <label className="cete_field">
                    <span className="cete_label">{desktop ? t("数据目录") : t("存储目录（在宿主配置中修改，重启生效）")}</span>
                    <input className="cete_input" readOnly value={String(currentVal.dataDir || status?.dataDir || (desktop ? '' : "~/.dsh/cete"))} />
                  </label>
                </div>
            </SmoothCollapse>

          </form>
        ) : (
          <div className="cete_cfg_card">
            <div className="cete_hint">{t("当前视图未挂载可写配置表单，请在 DSH 插件设置页中调整默认参数。")}</div>
          </div>
        )
      ) : null}

      {tab === 'storage' ? (
        <>
          <div className="cete_cfg_card">
            <div className="cete_cfg_head">
              <div>
                <div className="cete_card_title">{t("运行状态")}</div>
                <div className="cete_topbar_sub">
                  {status
                    ? t("{bots} 个角色 · {rooms} 个团队 · {skills} 个技能 · {models} 个模型", {
                      bots: status.botsCount, rooms: status.roomsCount, skills: status.skillsCount, models: status.models.length,
                    })
                    : (statusError || t("正在读取…"))}
                </div>
              </div>
              <button type="button" className="cete_btn" onClick={() => void loadStatus()}>
                <Icon name="refresh" size={13} /> {t("刷新")}
              </button>
            </div>
            {status ? (
              <div className="cete_workspace_actions">
                <span className="cete_badge" data-tone="model">
                  {t("默认模型：")}{status.defaultSelection ? modelLabel(status.defaultSelection.model) : t("未设置")}
                </span>
                <span className="cete_badge" data-tone={status.hasAgents ? 'agent' : undefined}>
                  Agent：{status.hasAgents ? t("可用") : t("不可用")}
                </span>
                <span className="cete_badge" data-tone={status.hasApproval ? 'agent' : undefined}>
                  {desktop ? t("工具审批：") : t("宿主审批：")}{status.hasApproval ? t("已接入") : t("未挂载")}
                </span>
                <span className="cete_badge">{t("目录：")}{status.dataDir}</span>
              </div>
            ) : null}
          </div>

          {desktop && <BackupOptions />}
          <div className="cete_cfg_card">
            <div className="cete_cfg_head">
              <div>
                <div className="cete_card_title">{t("存储与缓存清理")}</div>
                <div className="cete_topbar_sub">{t("仅清理 Cete 托管目录，不会影响外部自定义路径")}</div>
              </div>
            </div>
            {cleanupNotice ? <div className="cete_hint" role="status">{cleanupNotice}</div> : null}
            <div className="cete_storage_grid">
              <div className="cete_skill_card">
                <div className="cete_skill_card_name">{t("对话历史")}</div>
                <div className="cete_skill_card_desc">{t("清空全部角色与团队的历史消息记录")}</div>
                <div className="cete_skill_card_foot">
                  <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('history')}>{t("清理历史")}</button>
                </div>
              </div>
              <div className="cete_skill_card">
                <div className="cete_skill_card_name">{t("附件缓存")}</div>
                <div className="cete_skill_card_desc">{t("删除已上传的图片与文件附件缓存")}</div>
                <div className="cete_skill_card_foot">
                  <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('attachments')}>{t("清理附件")}</button>
                </div>
              </div>
              <div className="cete_skill_card">
                <div className="cete_skill_card_name">{t("托管工作区")}</div>
                <div className="cete_skill_card_desc">{t("清空智能体在 Cete 托管目录中创建的文件")}</div>
                <div className="cete_skill_card_foot">
                  <button type="button" className="cete_btn cete_btn_danger" onClick={askWorkspaceCleanup}>{t("清理工作区")}</button>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}
        </div>
        {tab === 'preferences' && form && (
          <div className="cete_cfg_save">
            <span role="status">{conflict ? desktop ? t("设置已更新。重新读取会放弃本页修改。") : t("宿主配置已更新。重新读取会放弃本页修改。")
              : savedNotice || (!form.state.writable ? t("当前配置不可写") : draft ? t("有未保存的修改") : '')}</span>
            {conflict && <button type="button" className="cete_btn" disabled={saving}
              onClick={() => { setDraft(undefined); setSavedNotice('') }}>{t("重新读取")}</button>}
            <button form={preferencesId} type="submit" className="cete_btn cete_btn_primary" disabled={readOnly || !draft || conflict}>
              {saving ? t("保存中…") : t("保存设置")}
            </button>
          </div>
        )}
      </div>

      {deleteSkillTarget ? (
        <ConfirmDialog
          title={t("移除技能")}
          message={`确定移除技能「${deleteSkillTarget.name}」吗？已绑定该技能的角色将自动取消绑定。`}
          confirmLabel={t("确认移除")}
          busy={deletingSkill}
          onConfirm={() => void confirmDeleteSkill()}
          onCancel={() => setDeleteSkillTarget(null)}
        />
      ) : null}

      {cleanupConfirm ? (
        <ConfirmDialog
          title={CLEANUP_META[cleanupConfirm].title}
          message={CLEANUP_META[cleanupConfirm].message}
          confirmLabel={CLEANUP_META[cleanupConfirm].confirmLabel}
          busy={cleaningUp || (cleanupConfirm === 'workspaces' && workspaceUse === undefined)}
          onConfirm={() => void confirmCleanup()}
          onCancel={() => setCleanupConfirm(null)}
        />
      ) : null}
    </div>
  )
}
