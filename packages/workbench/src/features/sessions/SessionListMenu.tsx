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
  const title = t("排序与显示")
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
      <Tabs fill label={t("侧栏内容")} value={inbox ? 'inbox' : 'sessions'} onChange={view => switchList(view === 'inbox')}
        items={[{ id: 'sessions', icon: 'dshQueue', label: t("会话列表") }, { id: 'inbox', icon: 'mail', label: t("收件箱") }]} />
      <hr />
      {inbox ? <div><Icon name="mail" size={15} />
        <Options label={t("通知状态")} value={Number(unreadOnly)} options={[[0, t("全部")], [1, t("未读")]]}
          onChange={value => setUnreadOnly(Boolean(value))} />
      </div> : <>
        <div><Icon name="users" size={15} />
          <Options<WorkbenchPreferences['sessionScope']> label={t("会话视图")} value={prefs.sessionScope}
            options={preferenceChoices(sessionScopes)}
            onChange={sessionScope => updatePreferences({ sessionScope })} />
        </div>
        <div><Icon name="arrowDown" size={15} />
          <Options<WorkbenchPreferences['sessionSort']> label={t("排序方式")} value={prefs.sessionSort}
            options={preferenceChoices(sessionSorts)}
            onChange={sessionSort => updatePreferences({ sessionSort })} />
        </div>
        {window.ceteDesktop && <div><Icon name="grid" size={15} />
          <Options label={t("颜色标签")} value={tag} onChange={setTag}
            options={[[-1, t("全部")], ...colorNames.map((name, index) => [index, t(name)] as const)]} />
        </div>}
        <div><Icon name="archive" size={15} />
          <Options<SessionFilter> label={t("会话状态")} value={filter} onChange={setFilter}
            options={[['active', t("未归档")], ['archived', t("已归档")], ['all', t("全部")], ['pinned', t("仅置顶")], ['drafts', t("仅草稿")]]} />
        </div>
      </>}
      <hr />
      <div><Icon name="sidebar" size={15} />
        <Options<WorkbenchPreferences['sidebarLayout']> label={t("侧栏布局")} value={prefs.sidebarLayout}
          options={preferenceChoices(sidebarLayouts)}
          onChange={sidebarLayout => updatePreferences({ sidebarLayout })} />
      </div>
      <div><Icon name="layers" size={15} />
        <Options label={t("显示方式")} value={Number(prefs.sessionPreview)} options={[[0, t("仅标题")], [1, t("带摘要")]]}
          onChange={value => updatePreferences({ sessionPreview: Boolean(value) })} />
      </div>
      <div><Icon name="grid" size={15} />
        <Options label={t("显示数量")} value={prefs.recentLimit} options={recentSessionLimits}
          onChange={recentLimit => updatePreferences({ recentLimit })} />
      </div>
    </Popover>
  </>
}
