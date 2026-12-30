import { useContext, useState, useSyncExternalStore } from 'react'
import { themeNames, themes, type PaletteId } from '../../themes/index.ts'
import { usePluginThemes } from '../plugins/pluginContributions.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { getLanguageChoice, getLocale, setDesktopLanguage, subscribeLocale, t, type LanguageChoice } from '../../i18n/index.ts'
import { setExpandedReplies, useExpandedReplies } from '../conversation/replyPreferences.ts'
import { Choice, SaveReport, SettingGroup, Switch, Toggle } from './rows.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { buttonIcons, defaults, navigationButtons, sidebarButtons, preferenceChoices, recentSessionLimits, sessionScopes, sidebarLayouts,
  updatePreferences, useWorkbenchPreferences, type NavigationButton, type SidebarButton, type WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'

function Reset({ keys, label }: { keys: ReadonlyArray<keyof WorkbenchPreferences>; label: string }) {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const changed = keys.some(key => JSON.stringify(prefs[key]) !== JSON.stringify(defaults[key]))
  return changed && <button type="button" className="cete_text_action"
    onClick={() => report(updatePreferences(Object.fromEntries(keys.map(key => [key, defaults[key]]))))}>{label}</button>
}

/** Drag a row by its handle, or move it with the arrow keys while the handle has the focus. */
function ButtonRows<T extends SidebarButton | NavigationButton>({ names, order, hidden, reorder, hide }: {
  names: Record<T, string>; order: T[]; hidden: T[]; reorder: (order: T[]) => void; hide: (hidden: T[]) => void
}) {
  const [drag, setDrag] = useState<{ index: number; y: number; height: number; by: number }>()
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= order.length) return
    const next = order.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    reorder(next)
  }
  const target = drag && Math.max(0, Math.min(order.length - 1, drag.index + Math.round(drag.by / drag.height)))
  /** Rows between the old and the new place make room for the one that is dragged. */
  const shift = (index: number) => {
    if (!drag || target === undefined) return 0
    if (index === drag.index) return Math.max(-drag.index * drag.height, Math.min((order.length - 1 - drag.index) * drag.height, drag.by))
    return index > drag.index && index <= target ? -drag.height : index < drag.index && index >= target ? drag.height : 0
  }
  return order.map((id, index) => {
    const label = t(names[id])
    const off = hidden.includes(id)
    return <div className="cete_order_row" key={id} data-off={off || undefined} data-drag={drag?.index === index || undefined}
      style={{ '--shift': shift(index) + 'px' } as React.CSSProperties}>
      <button type="button" className="cete_icon_btn" aria-label={t("移动 {name}", { name: label })} title={t("拖动排序，或按上下方向键")}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          setDrag({ index, y: event.clientY, height: event.currentTarget.parentElement!.offsetHeight, by: 0 })
        }}
        onPointerMove={event => { if (drag?.index === index) setDrag({ ...drag, by: event.clientY - drag.y }) }}
        onPointerUp={() => { if (target !== undefined) move(index, target); setDrag(undefined) }}
        onPointerCancel={() => setDrag(undefined)}
        onKeyDown={event => {
          const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
          if (!by) return
          event.preventDefault()
          move(index, index + by)
        }}><Icon name="grip" size={16} /></button>
      <Icon name={buttonIcons[id]} size={16} />
      <span>{label}</span>
      <Switch label={label} value={!off} onChange={visible => hide(visible ? hidden.filter(key => key !== id) : [...hidden, id])} />
    </div>
  })
}

export function SidebarButtonOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("侧栏导航")} note={t("关闭开关可隐藏入口，快捷键仍可使用。")}
      action={<Reset label={t("恢复默认")} keys={['navigationOrder', 'hiddenNavigation']} />}>
      <ButtonRows names={navigationButtons} order={prefs.navigationOrder} hidden={prefs.hiddenNavigation}
        reorder={navigationOrder => set({ navigationOrder })} hide={hiddenNavigation => set({ hiddenNavigation })} />
    </SettingGroup>
    <SettingGroup title={t("左上角按钮")} action={<Reset label={t("恢复默认")} keys={['buttonOrder', 'hiddenButtons']} />}>
      <ButtonRows names={sidebarButtons} order={prefs.buttonOrder} hidden={prefs.hiddenButtons}
        reorder={buttonOrder => set({ buttonOrder })} hide={hiddenButtons => set({ hiddenButtons })} />
    </SettingGroup>
  </>
}

export function GeneralOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const language = useSyncExternalStore(subscribeLocale, getLanguageChoice, getLanguageChoice)
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("语言与地区")}>
      <Choice<LanguageChoice> label={t("界面语言")} value={language}
        options={[['system', t("跟随系统")], ['zh', '简体中文'], ['en', 'English']]} onChange={choice => report(setDesktopLanguage(choice))} />
    </SettingGroup>
    <SettingGroup title={t("启动")}>
      <Choice label={t("打开工作台时")} value={Number(prefs.startNewSession)}
        options={[[0, t("恢复上次会话")], [1, t("新建会话")]]} onChange={value => set({ startNewSession: Boolean(value) })} />
    </SettingGroup>
  </>
}

export function AppearanceOptions() {
  const prefs = useWorkbenchPreferences()
  const pluginThemes = usePluginThemes()
  const report = useContext(SaveReport)
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  const themeOptions: ReadonlyArray<readonly [PaletteId, string]> = [
    ...themeNames.map(name => [name, themes[name].name[getLocale()]] as const),
    ...pluginThemes.map(item => [item.key, `${item.theme.name} · ${item.pluginName}`] as const),
  ]
  return <>
    <SettingGroup title={t("显示")} action={<Reset label={t("恢复默认")} keys={['palette', 'theme', 'fontSize', 'reduceMotion']} />}>
      <div className="cete_look_preview">
        <BotAvatar preset="sperm-whale" seed="bot-architect" letter="M" size={42} />
        <div><strong>Moby</strong><div>{t("我会在这里汇报评审结果。")}</div></div>
      </div>
      <Choice<WorkbenchPreferences['palette']> label={t("主题")} hint={t("每个主题都有浅色和深色。")} value={prefs.palette} menu swatches
        options={themeOptions} onChange={palette => set({ palette })} />
      <Choice<WorkbenchPreferences['theme']> label={t("显示模式")} value={prefs.theme}
        options={[['system', t("跟随系统")], ['light', t("浅色")], ['dark', t("深色")]]}
        onChange={theme => set({ theme })} />
      <Choice<WorkbenchPreferences['fontSize']> label={t("消息字号")} value={prefs.fontSize}
        options={[['small', t("较小")], ['default', t("默认")], ['large', t("较大")]]} onChange={fontSize => set({ fontSize })} />
      <Toggle label={t("减少动效")} hint={t("系统已开启减少动效时，头像和界面将保持静止。")} value={prefs.reduceMotion} onChange={reduceMotion => set({ reduceMotion })} />
    </SettingGroup>
    <SettingGroup title={t("侧栏")} action={<Reset label={t("恢复默认")}
      keys={['sidebarLayout', 'sessionScope', 'recentLimit', 'compact', 'showUnread']} />}>
      <Choice<WorkbenchPreferences['sidebarLayout']> label={t("侧栏布局")} value={prefs.sidebarLayout}
        options={preferenceChoices(sidebarLayouts)} onChange={sidebarLayout => set({ sidebarLayout })} />
      <Choice<WorkbenchPreferences['sessionScope']> label={t("会话视图")} hint={t("会话放在各智能体下方，或集中在侧栏顶部。")} value={prefs.sessionScope} menu
        options={preferenceChoices(sessionScopes)} onChange={sessionScope => set({ sessionScope })} />
      <Choice label={t("最近会话数量")} value={prefs.recentLimit} options={recentSessionLimits}
        onChange={recentLimit => set({ recentLimit })} />
      <Toggle label={t("紧凑列表")} value={prefs.compact} onChange={compact => set({ compact })} />
      <Toggle label={t("显示未读提示")} value={prefs.showUnread} onChange={showUnread => set({ showUnread })} />
    </SettingGroup>
    <SidebarButtonOptions />
  </>
}

export function InputOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const expanded = useExpandedReplies()
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("输入与发送")}>
      <Choice<WorkbenchPreferences['sendShortcut']> label={t("发送快捷键")} value={prefs.sendShortcut}
        hint={prefs.sendShortcut === 'enter' ? t("使用 Shift+Enter 换行。") : t("直接按 Enter 换行。")}
        options={[['enter', 'Enter'], ['modifier', 'Ctrl / ⌘ + Enter']]} onChange={sendShortcut => set({ sendShortcut })} />
      <Choice<WorkbenchPreferences['busySendBehavior']> label={t("回复中发送消息")} value={prefs.busySendBehavior}
        hint={prefs.busySendBehavior === 'queue' ? t("按快捷键将消息加入队列，等待本轮结束后发送。可用 Alt+Enter 立即打断发送。") : t("按快捷键立即打断当前回复并发送新消息。可用 Alt+Enter 加入队列。")}
        options={[['queue', t("排队发送")], ['interrupt', t("打断并发送")]]} onChange={busySendBehavior => set({ busySendBehavior })} />
      <Toggle label={t("输入时预览草稿标题")} hint={t("用正在输入的第一行作为新会话的标题。")} value={prefs.previewDraftTitle}
        onChange={previewDraftTitle => set({ previewDraftTitle })} />
    </SettingGroup>
    <SettingGroup title={t("消息显示")}>
      <Toggle label={t("默认展开执行过程和用量")} hint={t("在正文上方显示思考和工具记录，下方显示模型、耗时与 Token 用量。单条消息仍可独立切换。")}
        value={expanded} onChange={value => report(setExpandedReplies(value))} />
    </SettingGroup>
    <SettingGroup title={t("新会话")}>
      <Toggle label={t("起始提示")} hint={t("空白会话里列出几条可以直接试的任务。")} value={prefs.showStarters}
        onChange={showStarters => set({ showStarters })} />
      <Choice<WorkbenchPreferences['defaultContextMode']> label={t("新会话默认上下文")} value={prefs.defaultContextMode}
        hint={t("新会话不会继承旧消息。全新上下文还会关闭长期记忆读写，共用的工作目录仍然相同。")}
        options={[['standard', t("标准")], ['clean', t("全新上下文")]]} onChange={defaultContextMode => set({ defaultContextMode })} />
    </SettingGroup>
  </>
}
