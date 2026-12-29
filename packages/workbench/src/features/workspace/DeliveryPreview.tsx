import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { CollabTaskRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Tabs } from '../../components/ui/Tabs.tsx'
import type { Inspector, Section } from './useInspector.ts'
import { Icon } from '../../components/ui/icons.tsx'

import { ChangePreview, CsvTable } from './FileChanges.tsx'
import { imageName } from '@cete/contracts/workspacePreview.ts'
import { WebPreview } from './WebPreview.tsx'
import { OpenPage, OpenFile, type Selection } from '../../components/markdown/WorkspaceLink.tsx'
import { SafeMarkdown, copyCodeText } from '../../components/markdown/markdown.tsx'
import { SourceLines, canFormat, fileInfo } from '../../components/markdown/SourceLines.tsx'

export function DeliveryFiles({ task }: { task: CollabTaskRecord }) {
  const open = useContext(OpenFile)
  const files = task.acceptance?.checks?.files
  if (!files?.length) return null
  const last = task.acceptance?.reviews?.at(-1)
  const ready = task.status === 'completed' && task.acceptance?.reviewer && last?.outcome === 'accepted' && last.proofs?.length
  const list = files.map(file => ready ?
    <button key={file} type="button" onClick={e => open({ taskId: task.id, sessionId: task.sessionId, room: task.conversationId, file, trigger: e.currentTarget })}>
      <Icon name="file" size={14} /><span title={file}>{file}</span>
    </button> : <span key={file}>{file}</span>)
  return <div className="cete_delivery_files">
    {files.length > 3 ? <details><summary><Icon name="chevronRight" size={14} />{t("{count} 个文件", { count: files.length })}</summary>{list}</details> : list}
  </div>
}

type Tab = {
  id: number
  trigger: HTMLElement
  file?: Selection
  url?: URL
}

function label(tab: Tab) {
  return tab.file?.file ?? tab.url?.host ?? t("新网页")
}

export function DeliveryPreview({ view, children, sessionId, panel, content }: {
  sessionId?: string
  view: string
  children: ReactNode
  panel: Inspector
  content: ReactNode
}) {
  const [tabs, setTabs] = useState<Tab[]>([])
  const [current, setCurrent] = useState<number>()
  const { wide, setWide, section, select } = panel
  const showing = section === 'preview'
  const [width, setWidth] = useState(51)
  const nextId = useRef(0)
  const host = useRef<HTMLDivElement>(null)
  const activeTab = useRef<HTMLButtonElement>(null)
  const currentTab = tabs.find(tab => tab.id === current)
  const id = useId()
  useLayoutEffect(() => {
    setTabs([])
    setCurrent(undefined)
    panel.close()
  }, [view])
  useLayoutEffect(() => {
    const button = activeTab.current
    const tab = button?.parentElement
    const list = tab?.parentElement
    if (!button || !tab || !list) return
    button.focus({ preventScroll: true })
    const reveal = () => tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    observer.observe(tab)
    return () => observer.disconnect()
  }, [current, showing])

  function open(next: Omit<Tab, 'id'>) {
    panel.openPreview()
    const file = next.file
    const existing = tabs.find(tab => file
      ? tab.file?.room === file.room && tab.file.taskId === file.taskId && tab.file.change?.id === file.change?.id && tab.file.sessionId === file.sessionId && tab.file.file === file.file
      : !tab.file && tab.url?.href === next.url?.href)
    if (existing) {
      setTabs(tabs.map(tab => tab === existing ? { ...tab, trigger: next.trigger } : tab))
      setCurrent(existing.id)
      if (existing.id === current) activeTab.current?.focus()
    } else {
      const tab = { ...next, id: ++nextId.current }
      setTabs([...tabs, tab])
      setCurrent(tab.id)
    }
  }
  function close(tab?: Tab) {
    if (tab && tabs.length > 1) {
      const remaining = tabs.filter(item => item !== tab)
      setTabs(remaining)
      if (current === tab.id) setCurrent(remaining[Math.min(tabs.indexOf(tab), remaining.length - 1)]!.id)
      else activeTab.current?.focus()
      return
    }
    if (showing && panel.origin) select(panel.origin)
    else panel.close()
    const trigger = currentTab?.trigger
    setTabs([])
    setCurrent(undefined)
    setWide(false)
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus()
      else host.current?.querySelector<HTMLElement>('.cete_composer_input, .cete_header_more')?.focus()
    })
  }
  const resize = (n: number) => setWidth(Math.max(32, Math.min(68, Math.round(n))))
  const expand = wide ? t("恢复分栏") : t("放大预览")
  return <OpenFile.Provider value={file => open({ file: file.taskId ? file : { ...file, sessionId }, trigger: file.trigger })}>
    <OpenPage.Provider value={window.ceteDesktop ? undefined : (url, trigger) => open({ url, trigger })}>
      <div className="cete_inspect" ref={host}>
        {children}
        {section && <aside className={'cete_file_preview' + (panel.roomView ? ' cete_proj_drawer' : '')}
          data-view={section} data-wide={wide}
          style={{ '--preview-width': width + '%' } as React.CSSProperties}
          aria-label={!showing || !currentTab ? panel.room ? t("群聊面板") : t("会话侧栏") : currentTab.file ? currentTab.file.taskId ? t("交付文件") : t("工作区文件") : t("网页预览")}
          onKeyDown={event => {
            if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
              event.stopPropagation()
              close()
            }
          }}>
          <div className="cete_preview_grip" role="separator" tabIndex={0}
            aria-orientation="vertical" aria-label={t("调整预览宽度")}
            aria-valuemin={32} aria-valuemax={68} aria-valuenow={width}
            onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              const bounds = host.current!.getBoundingClientRect()
              resize((bounds.right - e.clientX) * 100 / bounds.width)
            }}
            onDoubleClick={() => resize(51)}
            onKeyDown={e => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                resize(width + (e.key === 'ArrowLeft' ? 3 : -3))
              }
            }} />
          <header className="cete_preview_bar" data-window-drag="">
            <strong className="cete_inspector_title">{panel.room ? t("群聊面板") : t("会话侧栏")}</strong>
            <button className="cete_icon_btn cete_file_expand" type="button" title={expand} aria-label={expand}
              onClick={() => setWide(!wide)}><Icon name={wide ? 'minimize' : 'maximize'} size={16} /></button>
            <button type="button" className="cete_icon_btn" title={t("关闭")} aria-label={showing ? t("关闭预览") : panel.room ? t("关闭群聊面板") : t("关闭")}
              onClick={() => close()}><Icon name="close" size={17} /></button>
          </header>
          <Tabs<Section> look="line" className="cete_inspector_tabs" label={t("会话侧栏")} value={section} onChange={select}
            items={currentTab ? [...panel.tabs, { id: 'preview', label: t("预览") }] : panel.tabs} />
          <div className="cete_inspector_content" hidden={showing}>{content}</div>
          {showing && currentTab && <>
          <header className="cete_preview_bar cete_document_tabs">
            <div className="cete_preview_tabs" role="tablist" aria-label={t("预览标签页")}>
              {tabs.map((tab, index) => {
                const selected = current === tab.id
                const lang = tab.file && fileInfo(tab.file.file).lang
                return <div key={tab.id} data-selected={selected} role="presentation">
                  <button role="tab" type="button" ref={selected ? activeTab : undefined}
                    id={id + '-tab-' + tab.id} aria-controls={id + '-pane-' + tab.id}
                    tabIndex={selected ? 0 : -1} aria-selected={selected}
                    title={tab.url?.href ?? label(tab)} onClick={() => setCurrent(tab.id)}
                    onKeyDown={e => {
                      const target = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
                        : e.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
                        : e.key === 'ArrowRight' ? (index + 1) % tabs.length : -1
                      if (target >= 0) { e.preventDefault(); setCurrent(tabs[target]!.id) }
                      if (e.key === 'Delete') close(tab)
                    }}>
                    {lang && lang.length <= 4 ? <span className="cete_file_kind" data-lang={lang} aria-hidden="true">{lang.toUpperCase()}</span>
                      : <Icon name={tab.file ? 'file' : 'globe'} size={15} />}
                    <bdi>{label(tab)}</bdi>
                    {tab.file?.change && <span className="cete_chip">{t("差异")}</span>}
                  </button>
                  {tabs.length > 1 && <button className="cete_icon_btn" type="button"
                    aria-label={t("关闭标签页 {name}", { name: label(tab) })} onClick={() => close(tab)}><Icon name="close" size={13} /></button>}
                </div>
              })}
            </div>
            {!window.ceteDesktop && <button className="cete_icon_btn" type="button" title={t("新网页")} aria-label={t("新网页")}
              onClick={() => open({ trigger: currentTab.trigger })}><Icon name="plus" size={16} /></button>}
          </header>
          {tabs.map(tab => <div key={tab.id} className="cete_preview_pane" role="tabpanel" hidden={tab.id !== current}
            id={id + '-pane-' + tab.id} aria-labelledby={id + '-tab-' + tab.id}>
            {tab.file?.change ? <ChangePreview selection={tab.file} /> : tab.file ? <FilePreview selection={tab.file} /> :
              <WebPreview url={tab.url} active={tab.id === current} onNavigate={url =>
                setTabs(items => items.map(item => item.id === tab.id ? { ...item, url } : item))} />}
          </div>)}
          </>}
        </aside>}
      </div>
    </OpenPage.Provider>
  </OpenFile.Provider>
}

function FilePreview({ selection }: { selection: Selection }) {
  const { file, taskId, sessionId, room } = selection
  const [text, setText] = useState<string | null>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const request = taskId ? ceteApi.previewDelivery(taskId, room, file, controller.signal, sessionId)
      : ceteApi.previewWorkspaceFile(room, file, controller.signal, sessionId)
    request.then(
      result => { if (!controller.signal.aborted) setText(result.text) },
      () => { if (!controller.signal.aborted) setText(null) },
    )
    return () => controller.abort()
  }, [taskId, sessionId, room, file, revision])
  const reload = () => { setText(undefined); setRevision(n => n + 1) }
  const delivery = !!taskId
  const { lang, name } = fileInfo(file)
  const [source, setSource] = useState(false)
  const [wrap, setWrap] = useState(true)
  const [copied, setCopied] = useState<boolean>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const markdown = (lang === 'md' || lang === 'mdx') && !!text && canFormat(text)
  const csv = /\.csv$/i.test(file)
  const rendered = (markdown || csv) && !source
  const image = imageName.test(file) && text?.startsWith('data:image/')
  const copy = async () => {
    if (text == null) return
    const ok = await copyCodeText(text)
    clearTimeout(timer.current)
    setCopied(ok)
    timer.current = setTimeout(() => setCopied(undefined), 1800)
  }
  const copyLabel = copied === undefined ? t("复制原文") : copied ? t("已复制") : t("复制失败")
  const count = text ? text.split('\n').length : 0
  return <>
    {image && text ? <div className="cete_file_doc"><img className="cete_raster" alt={file} src={text} /></div>
      : text == null || !text.length ? <div className="cete_file_notice" role="status">
      {text === undefined ? t("加载中…") : text === '' ? t("文件为空")
        : imageName.test(file) ? t("无法预览图片，请确认版本一致且不超过 4 MiB。")
        : delivery ? t("无法预览。请确认文件与验收时一致，且为不超过 256 KiB 的 UTF-8 文本。")
        : t("无法预览。请确认文件仍在主工作区，且为不超过 256 KiB 的 UTF-8 文本。")}
      {text !== undefined && <button type="button" className="cete_icon_btn" onClick={reload} title={t("刷新")}><Icon name="refresh" /></button>}
    </div> : <>
      <div className="cete_file_tools">
        {markdown || csv ? <div className="cete_file_modes">
          <button type="button" aria-pressed={rendered} onClick={() => setSource(false)}>{t("预览")}</button>
          <button type="button" aria-pressed={source} onClick={() => setSource(true)}>{t("源码")}</button>
        </div> : <span>{name}</span>}
        {!rendered && <button type="button" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <Icon name="wrap" size={15} />{t("自动换行")}
        </button>}
        <button type="button" onClick={reload} aria-label={t("刷新")} title={t("刷新")}><Icon name="refresh" size={14} /></button>
        <button type="button" onClick={copy} title={t("复制原文")}>
          <Icon name={copied ? 'check' : 'copy'} size={14} />
          <span aria-live="polite">{copied === undefined ? t("复制") : copyLabel}</span>
        </button>
      </div>
      {rendered && csv ? <CsvTable text={text} /> : rendered ? <div className="cete_file_doc" tabIndex={0}>
        <SafeMarkdown text={text} botMentions={false} />
      </div> : <pre className="cete_file_source" tabIndex={0} data-wrap={wrap}
        style={{ '--digits': String(count).length } as React.CSSProperties}>
        <SourceLines text={text} lang={lang} numbered />
      </pre>}
      <footer>
        <span>{delivery ? t("只读 · 文件与验收时一致") : t("只读 · 当前工作区版本")}</span>
        <span>{t("{count} 行", { count })}</span><span>UTF-8</span>
      </footer>
    </>}
  </>
}
