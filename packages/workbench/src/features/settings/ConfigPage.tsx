import { retainError } from '../../api/http.ts'
import { displayError, t, useLocaleRefresh } from '../../i18n/index.ts'
import React, { useEffect, useRef, useState } from 'react'
import { themeNames, themes } from '../../themes/index.ts'
import { localProviders, providers } from '@cete/contracts/providers.ts'
import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { ensureCeteStyles } from '../../styles/index.ts'
import { AboutOptions } from './AboutOptions.tsx'
import { AgentOptions } from './AgentOptions.tsx'
import { BackupOptions } from './BackupOptions.tsx'
import { PluginCenter } from '../plugins/PluginCenter.tsx'
import type { SkillCenterProps } from '../skills/SkillCenter.tsx'
import { DesktopStartup, NotificationOptions } from './DesktopOptions.tsx'
import { ImportOptions, type ImportTargets } from './ImportOptions.tsx'
import { MemoryOptions } from './MemoryOptions.tsx'
import { DesktopModels } from '../models/ModelProviders.tsx'
import { UsageCenter } from '../usage/UsageCenter.tsx'
import { SaveReport, SaveStatus } from './rows.tsx'
import { StorageOptions } from './StorageOptions.tsx'
import { useDesktopSettings } from './useDesktopSettings.ts'
import { AppearanceOptions, GeneralOptions, InputOptions } from './WorkbenchOptions.tsx'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'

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
  form: ConfigPageForm
  /** Open on this section. */
  section?: SettingsSection
  /** Leave settings. The workbench hides its own sidebar while settings are open. */
  onBack: () => void
  workbench: React.ComponentProps<typeof UsageCenter> & { imports: ImportTargets; plugins: SkillCenterProps }
}

interface SettingsContext {
  desktop: ReturnType<typeof useDesktopSettings>
  form: ConfigPageForm
  status?: CeteStatusSnapshot
  statusError: string
  onStorageChanged: () => void
  workbench: ConfigPageProps['workbench']
}

type SettingsGroupId = 'preferences' | 'agents' | 'system'

const settingsGroups: Record<SettingsGroupId, string> = {
  preferences: 'Preferences',
  agents: 'AI & Agents',
  system: 'settings::System',
}

interface SectionDefinition {
  group: SettingsGroupId
  label: string
  icon: React.ComponentProps<typeof Icon>['name']
  keywords: string | ((context: SettingsContext) => string)
  desktopLoading?: boolean
  /** Changes here are confirmed by a button of their own. */
  confirms?: boolean
  render: (context: SettingsContext) => React.ReactNode
}

interface RowSearchEntry {
  section: SettingsSection
  label: string
  terms: string
}

const builtInProviderTerms = [
  ...Object.entries(providers).flatMap(([id, { name, model }]) => [id, name, model]),
  ...localProviders.flatMap(({ id, name }) => [id, name]),
]

const settingsSections = {
  general: {
    group: 'preferences',
    label: 'General', icon: 'settings', desktopLoading: true,
    keywords: '通用 语言 简体中文 English 启动 恢复上次会话 新建会话 开机自启 托盘 窗口 general language startup launch login tray window',
    render: ({ desktop }) => <><GeneralOptions /><DesktopStartup desktop={desktop} /></>,
  },
  appearance: {
    group: 'preferences',
    label: 'Appearance', icon: 'sun',
    keywords: () => themeNames.map(name => Object.values(themes[name].name).join(' ')).join(' ') +
      ' 外观 导航 字号 主题 配色 颜色 显示模式 深色 浅色 侧栏 布局 紧凑 动效 未读 appearance theme mode color colour palette dark light font text size sidebar layout compact animation motion unread',
    render: () => <AppearanceOptions />,
  },
  input: {
    group: 'preferences',
    label: 'Chat & input', icon: 'edit',
    keywords: '输入 发送 快捷键 Enter 草稿 标题 起始提示 上下文 展开 执行过程 用量 chat input send shortcuts enter draft starters context expanded process',
    render: () => <InputOptions />,
  },
  notifications: {
    group: 'preferences',
    label: 'Notifications & sound', icon: 'bell', desktopLoading: true,
    keywords: '通知 提示音 声音 音量 免打扰 系统通知 notifications sound volume chime alerts',
    render: ({ desktop }) => <NotificationOptions desktop={desktop} />,
  },
  models: {
    group: 'agents',
    label: 'Models & providers', icon: 'cpu', desktopLoading: true,
    keywords: ({ desktop, status }) => [
      '模型 连接 密钥 服务商 推理 本地 阿里云 百炼 千问 订阅 model provider api key reasoning effort plan',
      ...builtInProviderTerms.flatMap(term => [term, t(term)]),
      ...(desktop.settings?.customProviders ?? []).flatMap(({ id, name, model }) => [id, name, model]),
      ...(status?.models ?? []).flatMap(({ provider, providerName, id, name }) => [provider, providerName, t(providerName), id, name]),
    ].join(' '),
    render: ({ desktop }) => <DesktopModels desktop={desktop} />,
  },
  agents: {
    group: 'agents',
    label: 'Agent defaults', icon: 'users', desktopLoading: true,
    keywords: '智能体 默认 权限 审批 询问 工具 步数 子智能体 工作目录 超时 上下文 附件 执行 agents defaults permissions approval tools steps subagents workspace folder timeout context attachments',
    render: ({ desktop, form }) => <AgentOptions form={form} desktop={desktop} />,
  },
  memory: {
    group: 'agents',
    label: 'Memory', icon: 'brain', desktopLoading: true,
    keywords: '记忆 记住 保存 语义 召回 原话 coda 鲸语 提醒 后台 学习 模型 memory remember recall quote reminders background model',
    render: ({ form, desktop }) => <MemoryOptions form={form} desktop={desktop} />,
  },
  plugins: {
    group: 'agents',
    label: 'Plugins & MCP', icon: 'wrench',
    keywords: '工具 技能 已安装 MCP 服务 插件市场 授权 订阅 tools plugins skills installed marketplace extensions stdio HTTP',
    confirms: true,
    render: ({ workbench }) => <PluginCenter {...workbench.plugins} />,
  },
  usage: {
    group: 'system',
    label: 'Usage and budgets', icon: 'chart',
    keywords: '用量 费用 花费 预算 价格 上限 统计 缓存 订阅额度 usage tokens cost budget price limit',
    confirms: true,
    render: ({ workbench }) => <UsageCenter bots={workbench.bots} sessions={workbench.sessions} />,
  },
  data: {
    group: 'system',
    label: 'Data & backup', icon: 'archive',
    keywords: '数据 清理 存储 历史 附件 目录 诊断 状态 备份 迁移 导入 对话 恢复 Codex Claude data storage history diagnostics cleanup backup migration restore import export',
    confirms: true,
    render: ({ status, statusError, onStorageChanged, workbench }) =>
      <StorageOptions status={status} statusError={statusError} onChanged={onStorageChanged}>
        <ImportOptions {...workbench.imports} /><BackupOptions />
      </StorageOptions>,
  },
  about: {
    group: 'system',
    label: 'About', icon: 'info',
    keywords: '关于 版本 更新 反馈 问题 许可 开源 about version update release feedback issue license open source',
    confirms: true,
    render: () => <AboutOptions />,
  },
} satisfies Record<string, SectionDefinition>

export type SettingsSection = keyof typeof settingsSections
const settingsSectionOrder = Object.keys(settingsSections) as SettingsSection[]

const settingRowIndex: ReadonlyArray<RowSearchEntry> = [
  { section: 'general', label: 'Language', terms: 'language 简体中文 English 跟随系统' },
  { section: 'general', label: 'On opening the workbench', terms: 'startup 恢复上次会话 新建会话' },
  { section: 'general', label: 'Launch Cete on login', terms: 'login autostart boot 开机自启' },
  { section: 'general', label: 'Minimize to tray on close', terms: 'tray window 托盘 窗口' },
  { section: 'appearance', label: 'Theme', terms: 'palette theme color colour 配色 主题' },
  { section: 'appearance', label: 'Mode', terms: 'dark light system 深色 浅色' },
  { section: 'appearance', label: 'Message size', terms: 'font size text 字体 大小' },
  { section: 'appearance', label: 'Reduce motion', terms: 'motion animation 动画' },
  { section: 'appearance', label: 'Sidebar layout', terms: 'sidebar rail layout 导航' },
  { section: 'appearance', label: 'Compact lists', terms: 'compact 密度' },
  { section: 'input', label: 'Send shortcut', terms: 'enter modifier shortcut 换行' },
  { section: 'input', label: 'Sending while replying', terms: 'queue interrupt steer 排队 打断 立即发送' },
  { section: 'input', label: 'Expand execution details and usage by default', terms: 'expanded replies thinking tools tokens' },
  { section: 'input', label: 'Starter prompts', terms: 'starters prompts 空白会话' },
  { section: 'input', label: 'Default session context', terms: 'clean standard context 全新上下文' },
  { section: 'notifications', label: 'Sound', terms: 'sound chime audio 声音' },
  { section: 'notifications', label: 'Volume', terms: 'volume 大小' },
  { section: 'notifications', label: 'System notifications', terms: 'notifications alerts 提醒' },
  { section: 'models', label: 'Default model', terms: 'default provider model 推理强度' },
  { section: 'models', label: 'Providers', terms: 'api key openai deepseek anthropic gemini ollama lm studio' },
  { section: 'agents', label: 'Default access', terms: 'permission read-only workspace-write auto 审批' },
  { section: 'agents', label: 'Default working directory', terms: 'workspace folder cwd 路径' },
  { section: 'agents', label: 'Max tool steps per turn', terms: 'maxToolSteps steps 步数' },
  { section: 'agents', label: 'No progress timeout', terms: 'timeout 秒' },
  { section: 'memory', label: 'How to remember what you say', terms: 'Coda 鲸语 local 自动回忆 memoryWritePolicy manual learn memoryReminders' },
  { section: 'memory', label: 'Model for background learning', terms: 'backgroundModel semanticRecall 语义召回 后台学习模型' },
  { section: 'plugins', label: 'MCP services', terms: 'stdio http tools extensions 插件' },
  { section: 'usage', label: 'Budgets', terms: 'budget limit 费用预算 上限 提醒' },
  { section: 'usage', label: 'Price', terms: 'price cost 模型价格 USD tokens' },
  { section: 'data', label: 'Import conversation history', terms: 'import codex claude 迁移' },
  { section: 'data', label: 'Export and restore backups', terms: 'backup export restore 备份' },
  { section: 'data', label: 'Storage cleanup', terms: 'cleanup attachments history 附件 清理' },
  { section: 'data', label: 'Storage usage', terms: 'disk size side panel restore 存储 空间 侧栏 占用' },
]

export function ConfigPage({ section = 'general', form, onBack, workbench }: ConfigPageProps) {
  useLocaleRefresh()
  ensureCeteStyles()
  const tabList = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const panelId = React.useId()
  const prefs = useWorkbenchPreferences()
  const [tab, setTab] = useState<SettingsSection>(section)
  const [query, setQuery] = useState('')
  const [jumpTarget, setJumpTarget] = useState<string>('')
  const [status, setStatus] = useState<CeteStatusSnapshot>()
  const [statusError, setStatusError] = useState<Error | string>('')
  const desktop = useDesktopSettings()
  const [saved, setSaved] = useState<boolean | 'saving'>()
  const fade = useRef<number | undefined>(undefined)
  const report = (value: boolean | 'saving') => {
    window.clearTimeout(fade.current)
    setSaved(value)
    if (value === 'saving') return
    fade.current = window.setTimeout(() => setSaved(undefined), value ? 2200 : 6000)
  }
  useEffect(() => () => window.clearTimeout(fade.current), [])
  const loadStatus = async () => {
    try {
      setStatus(await ceteApi.getStatus())
      setStatusError('')
    } catch (err) {
      setStatusError(retainError(err))
    }
  }
  useEffect(() => {
    void loadStatus()
    const resume = () => void loadStatus()
    window.addEventListener('focus', resume)
    return () => window.removeEventListener('focus', resume)
  }, [])

  // Settings replace the whole workbench, so the keyboard starts in the section list.
  useEffect(() => {
    tabList.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true })
  }, [])
  // What was saved belongs to the section it was saved in. In a narrow window the sections are one scrolling row.
  useEffect(() => {
    setSaved(undefined)
    tabList.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  const flashTimer = useRef<number | undefined>(undefined)
  const flashedNode = useRef<HTMLElement | null>(null)
  useEffect(() => () => { window.clearTimeout(flashTimer.current) }, [])

  useEffect(() => {
    if (!jumpTarget) return
    const frame = window.requestAnimationFrame(() => {
      const root = scrollRef.current
      if (!root) return
      const targetText = t(jumpTarget).toLowerCase()
      const nodes = Array.from(root.querySelectorAll<HTMLElement>('.cete_set_row, .cete_set_group h3, .cete_set_more summary, [role="tab"]'))
      // A heading such as "Language & region" may contain the label of a row below it.
      const hit = nodes.find(node => node.querySelector('.cete_set_copy strong')?.textContent?.trim().toLowerCase() === targetText)
        ?? nodes.find(node => node.textContent?.toLowerCase().includes(targetText))
      if (hit) {
        if (hit.getAttribute('role') === 'tab') {
          hit.click()
          hit.focus({ preventScroll: true })
        } else {
          const ancestorDetails = hit.closest('details')
          if (ancestorDetails && !ancestorDetails.open) ancestorDetails.open = true
          const container = hit.closest<HTMLElement>('.cete_set_row, .cete_set_group') ?? hit
          container.scrollIntoView({ block: 'center', behavior: 'smooth' })
          window.clearTimeout(flashTimer.current)
          if (flashedNode.current && flashedNode.current !== container) delete flashedNode.current.dataset.flash
          flashedNode.current = container
          container.dataset.flash = 'true'
          flashTimer.current = window.setTimeout(() => {
            delete container.dataset.flash
            if (flashedNode.current === container) flashedNode.current = null
          }, 1500)
        }
      }
      setJumpTarget('')
    })
    return () => window.cancelAnimationFrame(frame)
  }, [tab, jumpTarget])

  const context: SettingsContext = { desktop, form, status, statusError: displayError(statusError), onStorageChanged: () => void loadStatus(), workbench }
  const needle = query.trim().toLowerCase()
  const filtered = !needle ? settingsSectionOrder : settingsSectionOrder.filter(key => {
    const { label, keywords } = settingsSections[key]
    const terms = typeof keywords === 'function' ? keywords(context) : keywords
    return (t(label) + ' ' + terms).toLowerCase().includes(needle)
  })
  const matchedRows = !needle ? [] : settingRowIndex.filter(row =>
    (t(row.label) + ' ' + row.label + ' ' + row.terms + ' ' + t(settingsSections[row.section].label)).toLowerCase().includes(needle),
  ).slice(0, 6)
  const current = filtered.includes(tab) ? tab : filtered[0] ?? tab
  const currentSection: SectionDefinition = settingsSections[current]

  let lastGroup: SettingsGroupId | undefined

  return (
    <section className="cete_page cete_cfg_shell" aria-label={t("Settings")} {...prefs.attributes}>
      <div className="cete_set_layout">
        <aside className="cete_set_nav">
          <div className="cete_set_top" data-window-drag="">
            <button type="button" className="cete_set_back" data-window-drag-controls="" onClick={onBack}>
              <Icon name="arrowLeft" size={16} /><span>{t("Back")}</span>
            </button>
          </div>
          <label className="cete_set_search">
            <Icon name="search" size={16} />
            <input type="search" value={query} aria-label={t("Search settings")} placeholder={t("Search")}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape' && query) {
                  event.stopPropagation()
                  setQuery('')
                }
                if (event.key === 'Enter') {
                  if (matchedRows[0]) {
                    setTab(matchedRows[0].section)
                    setJumpTarget(matchedRows[0].label)
                  } else if (filtered[0]) {
                    setTab(current)
                  }
                }
              }} />
          </label>
          {matchedRows.length > 0 && (
            <div className="cete_set_hits" aria-label={t("Matching settings")}>
              {matchedRows.map(hit => (
                <button key={hit.section + ':' + hit.label} type="button" className="cete_set_hit"
                  onClick={() => { setTab(hit.section); setJumpTarget(hit.label) }}>
                  <span>{t(hit.label)}</span>
                  <small>{t(settingsSections[hit.section].label)}</small>
                </button>
              ))}
            </div>
          )}
          {!filtered.length && !matchedRows.length && <span className="cete_hint" role="status">{t("No matching settings")}</span>}
          <div ref={tabList} className="cete_set_tabs" role="tablist" aria-label={t("Settings sections")}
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
            {filtered.map(key => {
              const def = settingsSections[key]
              const showGroup = !needle && def.group !== lastGroup
              lastGroup = def.group
              return <React.Fragment key={key}>
                {showGroup && <div className="cete_set_group_label" role="presentation">{t(settingsGroups[def.group])}</div>}
                <button type="button" role="tab" id={panelId + '-' + key}
                  aria-selected={current === key} aria-controls={panelId} tabIndex={current === key ? 0 : -1}
                  onClick={() => { setTab(key); setQuery('') }}>
                  <Icon name={def.icon} size={16} /><span>{t(def.label)}</span>
                </button>
              </React.Fragment>
            })}
          </div>
        </aside>
        <div key={current} ref={scrollRef} className="cete_set_scroll">
          <SaveReport value={report}>
            <div className="cete_set_body" role="tabpanel" id={panelId} aria-labelledby={panelId + '-' + current}>
              <div className="cete_set_head" data-window-drag="">
                <h2>{t(currentSection.label)}</h2>
                {!currentSection.confirms && <SaveStatus state={saved} />}
              </div>
              {!desktop.settings && currentSection.desktopLoading &&
                <div className="cete_hint" role="status">{desktop.error ? t("Could not load desktop settings.") : t("Reading…")}</div>}
              {currentSection.render(context)}
            </div>
          </SaveReport>
        </div>
      </div>
    </section>
  )
}
