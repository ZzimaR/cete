import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { OpenFile } from '../../components/markdown/WorkspaceLink.tsx'
import { FileIcon } from '../../components/ui/FileIcon.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { BrowserPane } from './BrowserPane.tsx'
import { ChangePreview } from './FileChanges.tsx'
import { FilePreview } from './FilePreview.tsx'
import { readingRef } from './readingPosition.ts'
import { panelEntry, panelKey } from './panelHistory.ts'
import { TerminalPane } from './TerminalPane.tsx'
import { SandboxAppFrame } from '../plugins/SandboxAppFrame.tsx'
import { DeliveryText } from '../conversation/DeliveryText.tsx'
import { OpenSandboxApp, panelWidth, sectionInfo, type Inspector, type PanelTab, type Section } from './useInspector.ts'

const WIDTH_KEY = 'cete.sidePanelWidth.v1'
function readPanelWidth(): number {
  try {
    const raw = Number(localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(raw) && raw >= panelWidth.min && raw <= panelWidth.max ? raw : panelWidth.initial
  } catch { return panelWidth.initial }
}
/** Sections that keep running while another tab is showing. */
const isPane = (tab: PanelTab) => tab.section === 'preview' || tab.section === 'report' || tab.section === 'terminal' || tab.section === 'browser' || tab.section === 'app'

/** What the panel can show, before anything is open. */
function SectionList({ panel, counts, reopen }: { panel: Inspector; counts: Partial<Record<Section, number>>; reopen: boolean }) {
  return <nav className="cete_panel_list" aria-label={t("Open")}>
    {sectionInfo(panel.room, reopen).map(({ id, icon, label, hint }) => <button key={id} type="button" data-section={id} onClick={() => panel.select(id)}>
      <Icon name={icon} size={17} /><span><strong>{label}</strong><small>{hint}</small></span>
      {!!counts[id] && <span className="cete_count">{counts[id]}</span>}<Icon name="chevronRight" size={14} />
    </button>)}
  </nav>
}

/** The conversation and the panel beside it: files, terminals, pages and everything else about the work. */
export function SidePanel({ children, root, sessionId, target, panel, prepare, counts = {}, content }: {
  target: string
  root?: string
  sessionId?: string
  panel: Inspector
  counts?: Partial<Record<Section, number>>
  children: ReactNode
  prepare?: ReactNode
  content: ReactNode
}) {
  const { tabs, current, section, wide } = panel
  const terminalKey = panelKey('terminal', panel.owner, target, root)
  const reopen = !tabs.some(tab => tab.terminal) && panelEntry(terminalKey).selected === 'terminal'
  const file = current?.file
  const report = current?.reportId
  const folder = file && !file.taskId ? file.root ?? root : undefined
  const reader = useMemo(() => {
    if (report) return readingRef([panel.owner, target, 'report', report])
    if (file && !file.change) return readingRef([panel.owner, file.room, 'file', file.taskId, folder, file.file])
  }, [panel.owner, target, report, file, folder])
  const [defaultWidth] = useState(readPanelWidth)
  const width = panel.width ?? defaultWidth
  const host = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const id = useId()
  // A new tab may start outside the visible part of a full row.
  useLayoutEffect(() => {
    const row = strip.current
    if (!row) return
    const reveal = () => row.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(row)
    return () => observer.disconnect()
  }, [current?.id, tabs.length, !!section])
  const focusTab = () => strip.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true })
  const previewing = current?.file || current?.reportId ? current.id : undefined
  useEffect(() => { if (previewing) focusTab() }, [previewing, current?.file])

  const names = new Map(sectionInfo(panel.room).map(item => [item.id as Section, item]))
  const pathOf = (tab: PanelTab) => tab.file && [tab.file.root ?? (tab.file.taskId ? undefined : root), tab.file.file].filter(Boolean).join('/').replaceAll('\\', '/')
  const nameOf = (tab: PanelTab) => {
    const path = pathOf(tab)
    if (path) {
      const parts = path.split('/')
      const others = tabs.map(pathOf).filter(other => other && other !== path)
      for (let n = 1; n < parts.length; n++) {
        const suffix = parts.slice(-n).join('/')
        if (!others.some(other => other === suffix || other?.endsWith('/' + suffix))) return suffix
      }
      return path
    }
    if (tab.section === 'app') return tab.title || tab.app?.title || tab.app?.tool || t("Plugin app")
    if (tab.section === 'report') return tab.title || t("Final report")
    const alike = tabs.filter(other => other.section === tab.section)
    return tab.title || names.get(tab.section)!.label + (alike.length > 1 ? ' ' + (alike.indexOf(tab) + 1) : '')
  }
  const giveBack = (trigger?: HTMLElement) => requestAnimationFrame(() => {
    if (trigger?.isConnected) trigger.focus()
    else host.current?.querySelector<HTMLElement>('.cete_composer_input, .cete_header_more')?.focus()
  })
  const closeTab = (tab: PanelTab) => {
    if (tab.section === 'terminal') window.ceteDesktop.terminal.close(tab.id)
    panel.closeTab(tab.id)
    if (tab.id !== current?.id) return
    if (tab.file) giveBack(tab.file.trigger)
    else if (tabs.length > 1) requestAnimationFrame(focusTab)
    else if (!panel.listed) giveBack()
  }
  const close = () => { panel.close(); giveBack(current?.file?.trigger) }
  const resize = (n: number) => {
    const clamped = Math.max(panelWidth.min, Math.min(panelWidth.max, Math.round(n)))
    panel.setWidth(clamped)
    try { localStorage.setItem(WIDTH_KEY, String(clamped)) } catch {}
  }
  const expand = wide ? t("Restore split view") : t("Expand panel")
  const title = panel.room ? t("Side panel") : t("Session panel")
  return <OpenSandboxApp.Provider value={panel.openApp}>
    <OpenFile.Provider value={file => panel.openFile(file.taskId ? file : { ...file, sessionId })}>
    <div className="cete_inspect" ref={host}>
      {children}
      {(section || (panel.open && tabs.some(tab => tab.section === 'browser'))) && <aside className={'cete_file_preview' + (panel.roomView && section === panel.roomView ? ' cete_proj_drawer' : '')}
        hidden={!section} data-view={section} data-wide={wide} style={{ '--preview-width': width + '%' } as React.CSSProperties} aria-label={title}
        onKeyDown={event => {
          // Programs in a terminal and pages use Escape themselves.
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || (event.target as HTMLElement).closest('[data-own-keys]')) return
          event.stopPropagation()
          if (current?.file || current?.reportId) closeTab(current)
          else close()
        }}>
        <div className="cete_preview_grip" role="separator" tabIndex={0}
          aria-orientation="vertical" aria-label={t("Resize panel")}
          aria-valuemin={panelWidth.min} aria-valuemax={panelWidth.max} aria-valuenow={width}
          onPointerDown={e => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const bounds = host.current!.getBoundingClientRect()
            resize((bounds.right - e.clientX) * 100 / bounds.width)
          }}
          onDoubleClick={() => resize(panelWidth.initial)}
          onKeyDown={e => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              resize(width + (e.key === 'ArrowLeft' ? 3 : -3))
            }
          }} />
        <header className="cete_preview_bar" data-window-drag="">
          {tabs.length ? <>
            <div className="cete_preview_tabs" role="tablist" aria-label={title} ref={strip}>
              {tabs.map((tab, index) => {
                const selected = tab.id === current?.id
                const name = nameOf(tab)
                return <div key={tab.id} data-selected={selected} role="presentation"
                  onAuxClick={event => { if (event.button === 1) closeTab(tab) }}>
                  <button role="tab" type="button" id={id + tab.id} aria-controls={id + 'pane'} data-section={tab.section}
                    tabIndex={selected ? 0 : -1} aria-selected={selected} title={pathOf(tab) ?? tab.url ?? names.get(tab.section)?.hint ?? tab.title}
                    onClick={() => panel.activate(tab.id)}
                    onKeyDown={e => {
                      const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
                        : e.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
                        : e.key === 'ArrowRight' ? (index + 1) % tabs.length : -1
                      if (next >= 0) { e.preventDefault(); panel.activate(tabs[next]!.id); requestAnimationFrame(focusTab) }
                      if (e.key === 'Delete') closeTab(tab)
                    }}>
                    {tab.file ? <FileIcon path={tab.file.file} /> : <Icon name={tab.section === 'app' ? 'grid' : tab.section === 'report' ? 'file' : names.get(tab.section)!.icon} size={14} />}
                    <bdi>{name}</bdi>
                    {tab.file?.change && <span className="cete_chip">{t("Diff")}</span>}
                  </button>
                  <button className="cete_icon_btn" type="button" tabIndex={-1}
                    aria-label={t("Close tab {name}", { name })} onClick={() => closeTab(tab)}><Icon name="close" size={12} /></button>
                </div>
              })}
            </div>
            <MenuButton label={t("Open more")} icon="plus" align="start">
              {() => sectionInfo(panel.room, reopen).map(({ id: next, icon, label }) =>
                <MenuItem key={next} icon={icon} onClick={() => panel.select(next, next === 'terminal' || next === 'browser')}>{label}</MenuItem>)}
            </MenuButton>
          </> : <strong className="cete_panel_title">{title}</strong>}
          <span className="cete_panel_space" />
          <button className="cete_icon_btn cete_file_expand" type="button" title={expand} aria-label={expand}
            onClick={() => panel.setWide(!wide)}><Icon name={wide ? 'minimize' : 'maximize'} size={16} /></button>
          <button type="button" className="cete_icon_btn" title={t("Close")} aria-label={t("Close side panel")}
            onClick={close}><Icon name="close" size={17} /></button>
        </header>
        <div className="cete_panel_body" id={id + 'pane'} {...(current ? { role: 'tabpanel', 'aria-labelledby': id + current.id } : {})}>
          {section === 'list' && <SectionList panel={panel} counts={counts} reopen={reopen} />}
          <div className="cete_inspector_content" hidden={section === 'list' || (current && isPane(current))}>{prepare && (section === 'files' || section === 'review') ? prepare : content}</div>
          {tabs.filter(tab => tab.section === 'browser' || (section && isPane(tab))).map(tab => <div key={tab.id} className="cete_preview_pane" hidden={!section || tab !== current}>
            {tab.section === 'terminal' ? prepare ?? <TerminalPane id={tab.id} target={target} sessionId={sessionId} active={tab === current}
              viewport={tab.terminal!} historyId={terminalKey} />
              : tab.section === 'browser' ? <BrowserPane historyId={panelKey('page', panel.owner)} url={tab.url} active={!!section && tab === current} onPage={page => panel.update(tab.id, page)} />
              : tab.section === 'app' && tab.app ? <SandboxAppFrame {...tab.app} mode="panel" />
              : tab.reportId ? <DeliveryText id={tab.reportId} conversationId={target} sessionId={sessionId} panel readingRef={tab === current ? reader : undefined}
                  onTitle={tab.title ? undefined : title => panel.update(tab.id, { title })} />
              : tab.file!.change ? <ChangePreview selection={tab.file!} /> : <FilePreview selection={tab.file!} readingRef={tab === current ? reader : undefined} />}
          </div>)}
        </div>
      </aside>}
    </div>
  </OpenFile.Provider>
  </OpenSandboxApp.Provider>
}
