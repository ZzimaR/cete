import { colorNames } from './SessionActions.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useId, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Popover } from '../../components/ui/Popover.tsx'
import { preferenceChoices, recentSessionLimits, sessionScopes, sessionSorts, sidebarLayouts,
  updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import type { SessionFilter } from './sessionList.ts'

function Options<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void
}) {
  return <label className="cete_setting_choice">
    <span>{label}</span>
    <select className="cete_input" value={value} onChange={event => {
      const selected = options.find(([id]) => String(id) === event.target.value)
      if (selected) onChange(selected[0])
    }}>
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

export function SessionListMenu({ tag, setTag, inbox, switchList, filter, setFilter, unreadOnly, setUnreadOnly }: {
  tag: number; setTag: (value: number) => void
  inbox: boolean; switchList: (value: boolean) => void
  filter: SessionFilter; setFilter: (value: SessionFilter) => void
  unreadOnly: boolean; setUnreadOnly: (value: boolean) => void
}) {
  const prefs = useWorkbenchPreferences()
  const id = useId()
  const [open, setOpen] = useState(false)
  const title = t("Sort and display")
  return <>
    <button type="button" title={title} aria-label={title} className="cete_icon_btn cete_list_trigger"
      popoverTarget={id} aria-expanded={open} aria-haspopup="dialog" data-filtered={inbox ? unreadOnly : tag >= 0 || filter !== 'active'}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M2 4h4m3 0h9M2 10h10m3 0h3M2 16h3m3 0h10M8 2v4m6 2v4m-8 2v4" />
      </svg>
    </button>
    <Popover id={id} label={title} className="cete_list_menu" onChange={setOpen}
      onClick={event => {
        const element = event.target as HTMLElement
        const row = element.closest('.cete_list_menu > div')
        const field = row?.querySelector('select')
        if (!field || field.contains(element) || !field.showPicker) return
        event.preventDefault()
        field.focus({ preventScroll: true })
        // Some embedded hosts only permit the built-in trigger to open the picker.
        try { field.showPicker() } catch { /* Keep keyboard focus on the select. */ }
      }}>
      <Tabs fill label={t("Sidebar shows")} value={inbox ? 'inbox' : 'sessions'} onChange={view => switchList(view === 'inbox')}
        items={[{ id: 'sessions', icon: 'chat', label: t("Session list") }, { id: 'inbox', icon: 'mail', label: t("Inbox") }]} />
      <hr />
      {inbox ? <div><Icon name="mail" size={15} />
        <Options label={t("Notifications")} value={Number(unreadOnly)} options={[[0, t("All")], [1, t("Unread")]]}
          onChange={value => setUnreadOnly(Boolean(value))} />
      </div> : <>
        <div><Icon name="users" size={15} />
          <Options<WorkbenchPreferences['sessionScope']> label={t("Session view")} value={prefs.sessionScope}
            options={preferenceChoices(sessionScopes)}
            onChange={sessionScope => updatePreferences({ sessionScope })} />
        </div>
        <div><Icon name="arrowDown" size={15} />
          <Options<WorkbenchPreferences['sessionSort']> label={t("Sort by")} value={prefs.sessionSort}
            options={preferenceChoices(sessionSorts)}
            onChange={sessionSort => updatePreferences({ sessionSort })} />
        </div>
        <div><Icon name="grid" size={15} />
          <Options label={t("Color tags")} value={tag} onChange={setTag}
            options={[[-1, t("All")], ...colorNames.map((name, index) => [index, t(name)] as const)]} />
        </div>
        <div><Icon name="archive" size={15} />
          <Options<SessionFilter> label={t("Session status")} value={filter} onChange={setFilter}
            options={[['active', t("sessions::Active")], ['archived', t("Archived")], ['all', t("All")], ['pinned', t("filter::Pinned")], ['drafts', t("Drafts")]]} />
        </div>
      </>}
      <hr />
      <div><Icon name="sidebar" size={15} />
        <Options<WorkbenchPreferences['sidebarLayout']> label={t("Sidebar layout")} value={prefs.sidebarLayout}
          options={preferenceChoices(sidebarLayouts)}
          onChange={sidebarLayout => updatePreferences({ sidebarLayout })} />
      </div>
      {!inbox && prefs.sessionScope !== 'all' && <div><Icon name="folder" size={15} />
        <Options label={t("Working folder")} value={Number(prefs.groupByFolder)} options={[[0, t("Show on sessions")], [1, t("Group by folder")]]}
          onChange={value => updatePreferences({ groupByFolder: Boolean(value) })} />
      </div>}
      <div><Icon name="layers" size={15} />
        <Options label={t("sessions::Display")} value={Number(prefs.sessionPreview)} options={[[0, t("Title only")], [1, t("With preview")]]}
          onChange={value => updatePreferences({ sessionPreview: Boolean(value) })} />
      </div>
      <div><Icon name="grid" size={15} />
        <Options label={t("List size")} value={prefs.recentLimit} options={recentSessionLimits}
          onChange={recentLimit => updatePreferences({ recentLimit })} />
      </div>
    </Popover>
  </>
}
