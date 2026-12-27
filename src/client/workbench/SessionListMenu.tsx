import { useId, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { Options } from '../settings/WorkbenchOptions.tsx'
import { updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../workbenchPreferences.ts'
import type { SessionFilter } from './sessionList.ts'

export function SessionListMenu({ inbox, switchList, filter, setFilter, unreadOnly, setUnreadOnly }: {
  inbox: boolean; switchList: (value: boolean) => void
  filter: SessionFilter; setFilter: (value: SessionFilter) => void
  unreadOnly: boolean; setUnreadOnly: (value: boolean) => void
}) {
  const prefs = useWorkbenchPreferences()
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const title = t("排序与显示")
  useLayoutEffect(() => {
    if (!open) return
    const button = trigger.current!
    const menu = panel.current!
    const place = () => {
      const rect = button.getBoundingClientRect()
      menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px'
      menu.style.top = Math.max(8, Math.min(rect.bottom + 5, innerHeight - menu.offsetHeight - 8)) + 'px'
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(menu)
    window.addEventListener('resize', place)
    const rail = button.closest('.cete_sidebar_scroll')
    rail?.addEventListener('scroll', place)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', place)
      rail?.removeEventListener('scroll', place)
    }
  }, [open])
  return <>
    <button type="button" ref={trigger} title={title} aria-label={title} className="cete_icon_btn cete_list_trigger"
      popoverTarget={id} aria-expanded={open} aria-haspopup="dialog" data-filtered={inbox ? unreadOnly : filter !== 'active'}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="M2 4h4m3 0h9M2 10h10m3 0h3M2 16h3m3 0h10M8 2v4m6 2v4m-8 2v4" />
      </svg>
    </button>
    <div ref={panel} popover="auto" id={id} role="dialog" aria-label={title} className="cete_list_menu"
      onClick={event => {
        const element = event.target as HTMLElement
        const row = element.closest('.cete_list_menu > div')
        const field = row?.querySelector('select')
        if (!field || field.contains(element) || !field.showPicker) return
        event.preventDefault()
        field.focus({ preventScroll: true })
        // Some embedded hosts only permit the built-in trigger to open the picker.
        try { field.showPicker() } catch { /* Keep keyboard focus on the select. */ }
      }}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
      onToggle={event => {
        const shown = event.currentTarget.matches(':popover-open')
        setOpen(shown)
        if (shown) event.currentTarget.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
      }}>
      <div className="cete_list_tabs">
        <button type="button" aria-pressed={!inbox} onClick={() => switchList(false)}><Icon name="dshQueue" size={15} />{t("会话列表")}</button>
        <button type="button" aria-pressed={inbox} onClick={() => switchList(true)}><Icon name="mail" size={15} />{t("收件箱")}</button>
      </div>
      <hr />
      {inbox ? <div><Icon name="mail" size={15} />
        <Options label={t("通知状态")} value={Number(unreadOnly)} options={[[0, t("全部")], [1, t("未读")]]}
          onChange={value => setUnreadOnly(Boolean(value))} />
      </div> : <>
        <div><Icon name="users" size={15} />
          <Options<WorkbenchPreferences['sessionScope']> label={t("会话视图")} value={prefs.sessionScope}
            options={[['tree', t("智能体下展开")], ['all', t("顶部全局")], ['target', t("顶部，仅当前智能体或群聊")]]}
            onChange={sessionScope => updatePreferences({ sessionScope })} />
        </div>
        <div><Icon name="arrowDown" size={15} />
          <Options<WorkbenchPreferences['sessionSort']> label={t("排序方式")} value={prefs.sessionSort}
            options={[['activity', t("最近活跃")], ['created', t("最新创建")], ['title', t("按标题")]]}
            onChange={sessionSort => updatePreferences({ sessionSort })} />
        </div>
        <div><Icon name="archive" size={15} />
          <Options<SessionFilter> label={t("会话状态")} value={filter} onChange={setFilter}
            options={[['active', t("未归档")], ['archived', t("已归档")], ['all', t("全部")], ['pinned', t("仅置顶")], ['drafts', t("仅草稿")]]} />
        </div>
      </>}
      <hr />
      <div><Icon name="sidebar" size={15} />
        <Options<WorkbenchPreferences['sidebarLayout']> label={t("侧栏布局")} value={prefs.sidebarLayout}
          options={[['sections', t("分区列表")], ['rail', t("群聊分栏")], ['project', t("项目筛选")]]}
          onChange={sidebarLayout => updatePreferences({ sidebarLayout })} />
      </div>
      <div><Icon name="layers" size={15} />
        <Options label={t("显示方式")} value={Number(prefs.sessionPreview)} options={[[0, t("仅标题")], [1, t("带摘要")]]}
          onChange={value => updatePreferences({ sessionPreview: Boolean(value) })} />
      </div>
      <div><Icon name="grid" size={15} />
        <Options label={t("显示数量")} value={prefs.recentLimit} options={[1, 3, 5, 8].map(value => [value, String(value)])}
          onChange={recentLimit => updatePreferences({ recentLimit })} />
      </div>
    </div>
  </>
}
