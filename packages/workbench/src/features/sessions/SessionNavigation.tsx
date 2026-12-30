import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import { ContextMenu, type MenuPoint } from '../../components/ui/Menu.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { SessionActions } from './SessionActions.tsx'
import type { WorkSession, WorkSessions } from './useWorkSessions.ts'

export function useSessionMenu(sessions: WorkSessions) {
  const [menu, setMenu] = useState<{ point: MenuPoint; row: WorkSession }>()
  const openMenu = (row: WorkSession, anchor: HTMLElement) => {
    const box = anchor.getBoundingClientRect()
    setMenu({ row, point: { anchor, x: box.right, y: box.bottom } })
  }
  const bindings = (row: WorkSession) => {
    function show(event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) {
      event.preventDefault()
      const anchor = event.currentTarget
      anchor.focus({ preventScroll: true })
      const box = anchor.getBoundingClientRect()
      const pointer = 'clientX' in event && (event.clientX || event.clientY)
      setMenu({ row, point: { anchor, x: pointer ? event.clientX : box.left, y: pointer ? event.clientY : box.bottom } })
    }
    return {
      'data-session-row': row.id,
      onContextMenu: show,
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) show(e)
      },
    }
  }
  return { bindings, openMenu, menu: menu && <ContextMenu label={t("More session actions")} point={menu.point} close={() => setMenu(undefined)}>
    <SessionActions row={menu.row} sessions={sessions} />
  </ContextMenu> }
}

export function SessionNavigation({ action, collapsed, fold, hidden, locate, clear }: {
  action: 'locate' | 'fold'; collapsed: boolean; fold: (collapse: boolean) => void; hidden: boolean; locate: () => void; clear: () => void
}) {
  const [explain, setExplain] = useState(false)
  const label = collapsed ? t("Expand all groups") : t("Collapse all groups")
  if (action === 'fold') return <button type="button" className="cete_icon_btn" title={label} aria-label={label} onClick={() => fold(!collapsed)}>
    <Icon name={collapsed ? 'unfold' : 'fold'} size={16} />
  </button>
  return <>
    <button type="button" className="cete_icon_btn" title={t("Locate current session")} aria-label={t("Locate current session")}
      onClick={() => hidden ? setExplain(true) : locate()}><Icon name="locate" size={16} /></button>
    {explain && hidden && <div className="cete_locate_notice"><Notice onClose={() => setExplain(false)}
      actions={<button type="button" className="cete_btn cete_btn_sm" onClick={() => { setExplain(false); clear(); locate() }}>{t("Clear filters")}</button>}>
      {t("Sidebar filters hide this session.")}</Notice></div>}
  </>
}

const TREE_EXPANDED_KEY = 'cete.treeExpanded.v1'

function readTreeExpanded(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(TREE_EXPANDED_KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'boolean') out[k] = v
    return out
  } catch { return {} }
}

export function useSessionTree(roster: React.RefObject<HTMLDivElement | null>, sessions: WorkSessions, selectedId: string,
  bots: readonly { id: string }[], groups: ReadonlyMap<string, string>) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [treeExpanded, setTreeExpanded] = useState<Record<string, boolean>>(readTreeExpanded)
  const [inbox, setInbox] = useState(false)
  const saveTree = (next: Record<string, boolean>) => {
    setTreeExpanded(next)
    try { localStorage.setItem(TREE_EXPANDED_KEY, JSON.stringify(next)) } catch { /* In memory only. */ }
  }
  const fold = (close: boolean) => {
    const sections = ['bots', 'rooms', 'recent', ...bots.map(bot => 'rooms:' + (groups.get(bot.id) ?? ''))]
    setCollapsed(close ? Object.fromEntries(sections.map(key => [key, true])) : {})
    saveTree(close ? Object.fromEntries(bots.map(bot => [bot.id, false])) : {})
  }
  const locate = () => {
    setInbox(false)
    setCollapsed(prev => ({ ...prev, recent: false, bots: false, ['rooms:' + (groups.get(selectedId) ?? '')]: false }))
    const next = { ...treeExpanded, [selectedId]: true }
    for (const key of Object.keys(next)) if (key.startsWith(selectedId + '\n')) delete next[key]
    saveTree(next)
    requestAnimationFrame(() => {
      const current = roster.current?.querySelector<HTMLElement>('[data-session-row="' + CSS.escape(sessions.key) + '"]')
        ?? roster.current?.querySelector<HTMLElement>('.cete_item[data-selected=true]')
      current?.scrollIntoView({ block: 'center' })
      current?.focus({ preventScroll: true })
    })
  }

  const toggleTreeExpanded = (id: string, current: boolean) => saveTree({ ...treeExpanded, [id]: !current })
  const ensureTreeExpanded = (id: string) => { if (treeExpanded[id] === false) toggleTreeExpanded(id, false) }
  return { collapsed, setCollapsed, treeExpanded, toggleTreeExpanded, ensureTreeExpanded, inbox, setInbox, fold, locate }
}
