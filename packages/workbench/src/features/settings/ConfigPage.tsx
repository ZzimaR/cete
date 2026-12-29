import { getLocale, t, useLocaleRefresh } from '../../i18n/index.ts'
import React, { useEffect, useRef, useState } from 'react'
import { themeNames, themes } from '../../themes/index.ts'
import { localProviders, providers } from '@cete/contracts/providers.ts'
import { cetePaths } from '@cete/contracts/route.ts'
import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { ensureCeteStyles } from '../../styles/index.ts'
import { AboutOptions } from './AboutOptions.tsx'
import { AgentOptions } from './AgentOptions.tsx'
import { BackupOptions } from './BackupOptions.tsx'
import { PluginCenter } from '../plugins/PluginCenter.tsx'
import type { SkillCenterProps } from '../skills/SkillCenter.tsx'
import { DesktopWindow } from './DesktopOptions.tsx'
import { ImportOptions, type ImportTargets } from './ImportOptions.tsx'
import { MemoryOptions } from './MemoryOptions.tsx'
import { DesktopModels } from '../models/ModelProviders.tsx'
import { HostModels } from '../models/HostModels.tsx'
import { UsageCenter } from '../usage/UsageCenter.tsx'
import { SaveReport, SaveStatus } from './rows.tsx'
import { StorageOptions } from './StorageOptions.tsx'
import { useDesktopSettings } from './useDesktopSettings.ts'
import { AppearanceOptions, InputOptions } from './WorkbenchOptions.tsx'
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
  showPreview?: boolean
  view?: 'summary' | 'page'
  form?: ConfigPageForm
  openWorkbench?: () => void
  /** Open on this section. */
  section?: SettingsSection
  /** Leave settings. The workbench hides its own sidebar while settings are open. */
  onBack?: () => void
  /** The open workbench. Sections about its chats are hidden without it. */
  workbench?: React.ComponentProps<typeof UsageCenter> & { imports: ImportTargets; plugins: SkillCenterProps }
}

function WorkbenchPreview({ openWorkbench, onSettings }: Pick<ConfigPageProps, 'openWorkbench'> & { onSettings: () => void }) {
  const [failed, setFailed] = useState(false)
  const [src, setSrc] = useState('')
  const locale = getLocale()

  useEffect(() => {
    const controller = new AbortController()
    let url = ''
    // Desktop hosts can route fetch through the DSH connection instead of HTTP.
    void fetch(`${cetePaths.workbenchPreview}?lang=${locale}`, { signal: controller.signal })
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
        <img width={2048} height={1536} className="cete_preview_image" src={src} alt={t("Cete 管家欢迎页，可组建群聊或创建智能体")}
          onError={() => setFailed(true)} />
      )}
    </section>
  )
}

interface SettingsContext {
  isDesktop: boolean
  desktop: ReturnType<typeof useDesktopSettings>
  form?: ConfigPageForm
  status?: CeteStatusSnapshot
  statusError: string
  onStorageChanged: () => void
  workbench?: ConfigPageProps['workbench']
}

interface SectionDefinition {
  label: string
  icon: React.ComponentProps<typeof Icon>['name']
  /** Starts a new block in the list, below a hairline. */
  lead?: boolean
  keywords: string | ((context: SettingsContext) => string)
  desktopLoading?: boolean
  /** Changes here are confirmed by a button of their own. */
  confirms?: boolean
  shown?: (context: SettingsContext) => boolean
  render: (context: SettingsContext) => React.ReactNode
}

const builtInProviderTerms = [
  ...Object.entries(providers).flatMap(([id, { name, model }]) => [id, name, model]),
  ...localProviders.flatMap(({ id, name }) => [id, name]),
]

const settingsSections = {
  models: {
    label: '模型', icon: 'cpu', desktopLoading: true,
    keywords: ({ desktop, status }) => [
      '模型 连接 密钥 服务商 推理 本地 阿里云 百炼 千问 model provider api key reasoning effort',
      ...builtInProviderTerms.flatMap(term => [term, t(term)]),
      ...(desktop.settings?.customProviders ?? []).flatMap(({ id, name, model }) => [id, name, model]),
      ...(status?.models ?? []).flatMap(({ provider, providerName, id, name }) => [provider, providerName, t(providerName), id, name]),
    ].join(' '),
    render: ({ isDesktop, desktop, form, status }) => isDesktop ? <DesktopModels desktop={desktop} /> : <HostModels form={form} status={status} />,
  },
  agents: {
    label: '智能体默认值', icon: 'users', desktopLoading: true,
    keywords: '智能体 默认 权限 审批 询问 工具 步数 工作目录 超时 上下文 附件 执行 agents defaults permissions approval tools steps workspace folder timeout context attachments',
    render: ({ isDesktop, desktop, form }) => <AgentOptions form={form} desktop={isDesktop ? desktop : undefined} />,
  },
  memory: {
    label: '记忆', icon: 'brain',
    keywords: '记忆 记住 保存 语义 召回 原话 atlas 提醒 后台 学习 memory remember recall quote reminders background',
    render: ({ form }) => <MemoryOptions form={form} />,
  },
  appearance: {
    label: '外观', icon: 'sun', lead: true,
    keywords: () => themeNames.map(name => Object.values(themes[name].name).join(' ')).join(' ') +
      ' 外观 导航 字号 主题 配色 颜色 显示模式 深色 浅色 语言 侧栏 动画 动效 未读 展开 执行过程 appearance theme mode color colour palette dark light font text size language sidebar animation motion unread',
    render: () => <AppearanceOptions />,
  },
  input: {
    label: '输入与通知', icon: 'edit', desktopLoading: true,
    keywords: '输入 发送 快捷键 启动 草稿 上下文 起始提示 通知 提示音 声音 音量 托盘 开机 窗口 sound volume input send shortcuts enter draft starters startup tray notifications login context',
    render: ({ isDesktop, desktop }) => <><InputOptions />{isDesktop && <DesktopWindow desktop={desktop} />}</>,
  },
  plugins: {
    label: '插件', icon: 'wrench', lead: true,
    keywords: '工具 技能 已安装 MCP 服务 插件市场 授权 tools plugins skills installed marketplace extensions stdio HTTP',
    confirms: true, shown: ({ isDesktop, workbench }) => isDesktop && Boolean(workbench),
    render: ({ workbench }) => workbench && <PluginCenter {...workbench.plugins} />,
  },
  usage: {
    label: '用量与预算', icon: 'chart',
    keywords: '用量 费用 花费 预算 价格 上限 统计 缓存 usage tokens cost budget price limit',
    confirms: true, shown: ({ workbench }) => Boolean(workbench),
    render: ({ workbench }) => workbench && <UsageCenter bots={workbench.bots} sessions={workbench.sessions} />,
  },
  data: {
    label: '数据', icon: 'archive',
    keywords: '数据 清理 存储 历史 附件 目录 诊断 状态 备份 迁移 导入 对话 恢复 Codex Claude data storage history diagnostics cleanup backup migration restore import export',
    render: ({ isDesktop, status, statusError, onStorageChanged, workbench }) =>
      <>{isDesktop && workbench && <ImportOptions {...workbench.imports} />}{isDesktop && <BackupOptions />}<StorageOptions status={status} statusError={statusError} onChanged={onStorageChanged} /></>,
  },
  about: {
    label: '关于', icon: 'info', lead: true,
    keywords: '关于 版本 更新 反馈 问题 about version update release feedback issue',
    confirms: true, shown: ({ isDesktop }) => isDesktop,
    render: () => <AboutOptions />,
  },
} satisfies Record<string, SectionDefinition>

export type SettingsSection = keyof typeof settingsSections
const settingsSectionOrder = Object.keys(settingsSections) as SettingsSection[]

export function ConfigPage({ section = 'models', showPreview, view = 'page', form, openWorkbench, onBack, workbench }: ConfigPageProps) {
  useLocaleRefresh()
  ensureCeteStyles()
  const [showSettings, setShowSettings] = useState(false)
  const preview = showPreview && !showSettings
  const back = showPreview ? () => setShowSettings(false) : onBack
  const tabList = useRef<HTMLDivElement>(null)
  const panelId = React.useId()
  const prefs = useWorkbenchPreferences()
  const [tab, setTab] = useState<SettingsSection>(section)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<CeteStatusSnapshot>()
  const [statusError, setStatusError] = useState('')
  const desktop = useDesktopSettings()
  const isDesktop = typeof window !== 'undefined' && Boolean(window.ceteDesktop)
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
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }
  useEffect(() => {
    if (view === 'summary' || preview) return
    void loadStatus()
    const resume = () => void loadStatus()
    window.addEventListener('focus', resume)
    return () => window.removeEventListener('focus', resume)
  }, [preview, view])

  // Settings replace the whole workbench, so the keyboard starts in the section list.
  const replaces = Boolean(onBack)
  useEffect(() => {
    if (replaces) tabList.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true })
  }, [replaces])
  // What was saved belongs to the section it was saved in. In a narrow window the sections are one scrolling row.
  useEffect(() => {
    setSaved(undefined)
    tabList.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [tab])

  if (view === 'summary') {
    return <span>{t("DSH 原生多智能体工作台，支持 Chat、Agent、技能和群聊。")}</span>
  }
  if (preview) {
    return <WorkbenchPreview openWorkbench={openWorkbench} onSettings={() => setShowSettings(true)} />
  }

  const context: SettingsContext = { isDesktop, desktop, form, status, statusError, onStorageChanged: () => void loadStatus(), workbench }
  const needle = query.trim().toLowerCase()
  const sections = settingsSectionOrder.filter(key => (settingsSections[key] as SectionDefinition).shown?.(context) ?? true)
  const filtered = !needle ? sections : sections.filter(key => {
    const { label, keywords } = settingsSections[key]
    const terms = typeof keywords === 'function' ? keywords(context) : keywords
    return (t(label) + ' ' + terms).toLowerCase().includes(needle)
  })
  const current = filtered.includes(tab) ? tab : filtered[0] ?? tab
  const currentSection: SectionDefinition = settingsSections[current]

  return (
    <section className="cete_page cete_cfg_shell" aria-label={t("设置")} {...prefs.attributes}>
      <div className="cete_set_layout">
        <aside className="cete_set_nav">
          <div className="cete_set_top" data-window-drag="">
            {back && <button type="button" className="cete_set_back" data-window-drag-controls="" onClick={back}>
              <Icon name="arrowLeft" size={16} /><span>{showPreview ? t("返回预览") : t("返回")}</span>
            </button>}
          </div>
          <label className="cete_set_search">
            <Icon name="search" size={16} />
            <input type="search" value={query} aria-label={t("搜索设置")} placeholder={t("搜索设置")}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape' && query) {
                  event.stopPropagation()
                  setQuery('')
                }
                if (event.key === 'Enter' && filtered[0]) { setTab(current); setQuery('') }
              }} />
          </label>
          {!filtered.length && <span className="cete_hint" role="status">{t("没有匹配的设置")}</span>}
          <div ref={tabList} className="cete_set_tabs" role="tablist" aria-label={t("设置分区")}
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
            {filtered.map((key, index) => <button key={key} type="button" role="tab" id={panelId + '-' + key}
              data-lead={!needle && index > 0 && (settingsSections[key] as SectionDefinition).lead || undefined}
              aria-selected={current === key} aria-controls={panelId} tabIndex={current === key ? 0 : -1}
              onClick={() => { setTab(key); setQuery('') }}>
              <Icon name={settingsSections[key].icon} size={16} /><span>{t(settingsSections[key].label)}</span>
            </button>)}
          </div>
        </aside>
        <div key={current} className="cete_set_scroll">
          <SaveReport value={report}>
            <div className="cete_set_body" role="tabpanel" id={panelId} aria-labelledby={panelId + '-' + current}>
              <div className="cete_set_head" data-window-drag="">
                <h2>{t(currentSection.label)}</h2>
                {!currentSection.confirms && <SaveStatus state={saved} />}
                {showPreview && openWorkbench && <button type="button" className="cete_btn cete_btn_primary" onClick={openWorkbench}>{t("打开工作台")}</button>}
              </div>
              {isDesktop && !desktop.settings && currentSection.desktopLoading &&
                <div className="cete_hint" role="status">{desktop.error ? t("无法读取桌面设置。") : t("正在读取…")}</div>}
              {currentSection.render(context)}
            </div>
          </SaveReport>
        </div>
      </div>
    </section>
  )
}
