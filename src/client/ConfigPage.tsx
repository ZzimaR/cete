import { getLocale, t, useLocaleRefresh } from './i18n.ts'
import React, { useEffect, useRef, useState } from 'react'
import { themeNames, themes } from '../shared/themes/index.ts'
import type { CeteStatusSnapshot } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { ensureCeteStyles } from './styles.ts'
import { AgentOptions } from './settings/AgentOptions.tsx'
import { BackupOptions } from './settings/BackupOptions.tsx'
import { DesktopWindow } from './settings/DesktopOptions.tsx'
import { DesktopModels } from './settings/ModelProviders.tsx'
import { HostModels } from './settings/HostModels.tsx'
import { SaveReport, SaveStatus } from './settings/rows.tsx'
import { StorageOptions } from './settings/StorageOptions.tsx'
import { useDesktopSettings } from './settings/useDesktopSettings.ts'
import { AppearanceOptions, InputOptions } from './settings/WorkbenchOptions.tsx'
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

export type SettingsSection = 'models' | 'agents' | 'appearance' | 'input' | 'data'

export interface ConfigPageProps {
  showPreview?: boolean
  view?: 'summary' | 'page'
  form?: ConfigPageForm
  openWorkbench?: () => void
  /** Open on this section. */
  section?: SettingsSection
  /** Leave settings. The workbench hides its own sidebar while settings are open. */
  onBack?: () => void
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
        <img width={2048} height={1536} className="cete_preview_image" src={src} alt={t("Cete 管家欢迎页，可组建群聊或创建智能体")}
          onError={() => setFailed(true)} />
      )}
    </section>
  )
}

const order: SettingsSection[] = ['models', 'agents', 'appearance', 'input', 'data']

export function ConfigPage({ section = 'models', showPreview, view = 'page', form, openWorkbench, onBack }: ConfigPageProps) {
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

  if (view === 'summary') {
    return <span>{t("DSH 原生多智能体工作台，支持 Chat、Agent、技能和群聊。")}</span>
  }
  if (preview) {
    return <WorkbenchPreview openWorkbench={openWorkbench} onSettings={() => setShowSettings(true)} />
  }

  const sections: Record<SettingsSection, { label: string; icon: React.ComponentProps<typeof Icon>['name']; keywords: string }> = {
    models: { label: t("模型"), icon: 'cpu',
      keywords: '模型 连接 密钥 服务商 推理 model provider deepseek moonshot kimi qwen 阿里云 百炼 千问 zhipu 智谱 glm siliconflow 硅基流动 anthropic claude ollama lm studio 本地 openai gpt google gemini groq openrouter api key reasoning effort' },
    agents: { label: t("智能体默认值"), icon: 'users',
      keywords: '智能体 默认 工具 步数 工作目录 记忆 语义 召回 原话 atlas 提醒 超时 上下文 附件 执行 agents defaults tools steps workspace folder memory recall timeout context attachments' },
    appearance: { label: t("外观"), icon: 'sun',
      keywords: themeNames.map(name => Object.values(themes[name].name).join(' ')).join(' ') + ' 外观 导航 字号 主题 配色 颜色 显示模式 深色 浅色 语言 侧栏 动画 动效 未读 展开 执行过程 appearance theme mode color colour palette dark light font text size language sidebar animation motion unread' },
    input: { label: t("输入与通知"), icon: 'edit',
      keywords: '输入 发送 快捷键 启动 草稿 上下文 起始提示 通知 托盘 开机 窗口 input send shortcuts enter draft starters startup tray notifications login context' },
    data: { label: t("数据"), icon: 'archive',
      keywords: '数据 清理 存储 历史 附件 目录 诊断 状态 备份 迁移 导入 恢复 data storage history diagnostics cleanup backup migration restore import export' },
  }
  const needle = query.trim().toLowerCase()
  const filtered = order.filter(key => (sections[key].label + ' ' + sections[key].keywords).toLowerCase().includes(needle))
  const current = filtered.includes(tab) ? tab : filtered[0] ?? tab

  return (
    <section className="cete_page cete_cfg_shell" aria-label={t("设置")} {...prefs.attributes}>
      <div className="cete_set_layout">
        <aside className="cete_set_nav">
          <div className="cete_set_top" data-window-drag="">
            {back && <button type="button" className="cete_set_back" data-window-drag-controls="" onClick={back}>
              <Icon name="arrowLeft" size={17} /><span>{showPreview ? t("返回预览") : t("返回")}</span>
            </button>}
          </div>
          <label className="cete_set_search">
            <Icon name="search" size={15} />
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
            {filtered.map(key => <button key={key} type="button" role="tab" id={panelId + '-' + key}
              aria-selected={current === key} aria-controls={panelId} tabIndex={current === key ? 0 : -1}
              onClick={() => { setTab(key); setQuery('') }}>
              <Icon name={sections[key].icon} size={17} /><span>{sections[key].label}</span>
            </button>)}
          </div>
        </aside>
        <div className="cete_set_scroll">
          <div className="cete_set_strip" data-window-drag="">
            {showPreview && openWorkbench && <button type="button" className="cete_btn cete_btn_primary" onClick={openWorkbench}>{t("打开工作台")}</button>}
          </div>
          <SaveReport value={report}>
            <div key={current} className="cete_set_body" role="tabpanel" id={panelId} aria-labelledby={panelId + '-' + current}>
              <div className="cete_set_head"><h2>{sections[current].label}</h2><SaveStatus state={saved} /></div>
              {isDesktop && !desktop.settings && ['models', 'agents', 'input'].includes(current) &&
                <div className="cete_hint" role="status">{desktop.error ? t("无法读取桌面设置。") : t("正在读取…")}</div>}
              {current === 'models' ? isDesktop ? <DesktopModels desktop={desktop} /> : <HostModels form={form} status={status} />
                : current === 'agents' ? <AgentOptions form={form} desktop={isDesktop ? desktop : undefined} />
                : current === 'appearance' ? <AppearanceOptions />
                : current === 'input' ? <><InputOptions />{isDesktop && <DesktopWindow desktop={desktop} />}</>
                : <>{isDesktop && <BackupOptions />}<StorageOptions status={status} statusError={statusError} onChanged={() => void loadStatus()} /></>}
            </div>
          </SaveReport>
        </div>
      </div>
    </section>
  )
}
