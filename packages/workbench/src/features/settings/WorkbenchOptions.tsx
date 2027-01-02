import { useContext, useState, useSyncExternalStore } from 'react'
import { themeNames, themes, type PaletteId } from '../../themes/index.ts'
import { contributionLabel, templateText, usePluginThemes } from '../plugins/pluginContributions.ts'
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
      <button type="button" className="cete_icon_btn" aria-label={t("Move {name}", { name: label })} title={t("Drag to reorder, or press the up and down arrow keys")}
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
    <SettingGroup title={t("Sidebar navigation")} note={t("Hidden items move to More.")}
      action={<Reset label={t("Restore defaults")} keys={['navigationOrder', 'hiddenNavigation']} />}>
      <ButtonRows names={navigationButtons} order={prefs.navigationOrder} hidden={prefs.hiddenNavigation}
        reorder={navigationOrder => set({ navigationOrder })} hide={hiddenNavigation => set({ hiddenNavigation })} />
    </SettingGroup>
    <SettingGroup title={t("Top-left buttons")} action={<Reset label={t("Restore defaults")} keys={['buttonOrder', 'hiddenButtons']} />}>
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
    <SettingGroup title={t("Language & region")}>
      <Choice<LanguageChoice> label={t("Language")} value={language}
        options={[['system', t("Match system")], ['zh', '简体中文'], ['en', 'English']]} onChange={choice => report(setDesktopLanguage(choice))} />
    </SettingGroup>
    <SettingGroup title={t("Startup")}>
      <Choice label={t("On opening the workbench")} value={Number(prefs.startNewSession)}
        options={[[0, t("Resume last session")], [1, t("action::New session")]]} onChange={value => set({ startNewSession: Boolean(value) })} />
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
    ...pluginThemes.map(item => [item.key, `${contributionLabel(item.pluginId, item.theme.name)} · ${templateText({
      name: item.pluginName, locales: item.pluginLocales,
    }).name}`] as const),
  ]
  return <>
    <SettingGroup title={t("Display")} action={<Reset label={t("Restore defaults")} keys={['palette', 'theme', 'fontSize', 'reduceMotion']} />}>
      <div className="cete_look_preview">
        <BotAvatar preset="sperm-whale" seed="bot-architect" letter="M" size={42} />
        <div><strong>Moby</strong><div>{t("I’ll post my review here.")}</div></div>
      </div>
      <Choice<WorkbenchPreferences['palette']> label={t("Theme")} hint={t("Each theme has a light and a dark version.")} value={prefs.palette} menu swatches
        options={themeOptions} onChange={palette => set({ palette })} />
      <Choice<WorkbenchPreferences['theme']> label={t("Mode")} value={prefs.theme}
        options={[['system', t("Match system")], ['light', t("Light")], ['dark', t("Dark")]]}
        onChange={theme => set({ theme })} />
      <Choice<WorkbenchPreferences['fontSize']> label={t("Message size")} value={prefs.fontSize}
        options={[['small', t("Small")], ['default', t("Default")], ['large', t("Large")]]} onChange={fontSize => set({ fontSize })} />
      <Toggle label={t("Reduce motion")} hint={t("System reduced motion also disables avatar and interface animations.")} value={prefs.reduceMotion} onChange={reduceMotion => set({ reduceMotion })} />
    </SettingGroup>
    <SettingGroup title={t("Sidebar")} action={<Reset label={t("Restore defaults")}
      keys={['sidebarLayout', 'sessionScope', 'recentLimit', 'compact', 'showUnread']} />}>
      <Choice<WorkbenchPreferences['sidebarLayout']> label={t("Sidebar layout")} value={prefs.sidebarLayout}
        options={preferenceChoices(sidebarLayouts)} onChange={sidebarLayout => set({ sidebarLayout })} />
      <Choice<WorkbenchPreferences['sessionScope']> label={t("Session view")} hint={t("Keep sessions under each agent, or gather them at the top.")} value={prefs.sessionScope} menu
        options={preferenceChoices(sessionScopes)} onChange={sessionScope => set({ sessionScope })} />
      <Choice label={t("Recent sessions shown")} value={prefs.recentLimit} options={recentSessionLimits}
        onChange={recentLimit => set({ recentLimit })} />
      <Toggle label={t("Compact lists")} value={prefs.compact} onChange={compact => set({ compact })} />
      <Toggle label={t("Show unread indicators")} value={prefs.showUnread} onChange={showUnread => set({ showUnread })} />
    </SettingGroup>
  </>
}

export function InputOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const expanded = useExpandedReplies()
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("Typing and sending")}>
      <Choice<WorkbenchPreferences['sendShortcut']> label={t("Send shortcut")} value={prefs.sendShortcut}
        hint={prefs.sendShortcut === 'enter' ? t("Press Shift+Enter for a new line.") : t("Press Enter for a new line.")}
        options={[['enter', 'Enter'], ['modifier', 'Ctrl / ⌘ + Enter']]} onChange={sendShortcut => set({ sendShortcut })} />
      <Choice<WorkbenchPreferences['busySendBehavior']> label={t("Sending while replying")} value={prefs.busySendBehavior}
        hint={prefs.busySendBehavior === 'queue' ? t("The shortcut queues your message until this turn finishes. Use Alt+Enter to interrupt and send immediately.") : t("The shortcut interrupts the current reply and sends immediately. Use Alt+Enter to queue instead.")}
        options={[['queue', t("Queue message")], ['interrupt', t("Interrupt and send")]]} onChange={busySendBehavior => set({ busySendBehavior })} />
      <Toggle label={t("Preview draft titles while typing")} hint={t("Use the first line you type as the title of a new session.")} value={prefs.previewDraftTitle}
        onChange={previewDraftTitle => set({ previewDraftTitle })} />
    </SettingGroup>
    <SettingGroup title={t("Message display")}>
      <Toggle label={t("Expand execution details and usage by default")} hint={t("Show thinking and tool records above each reply, and model, time and token use below. Single messages can still be toggled.")}
        value={expanded} onChange={value => report(setExpandedReplies(value))} />
    </SettingGroup>
    <SettingGroup title={t("New session")}>
      <Toggle label={t("Starter prompts")} hint={t("List a few tasks to try in an empty session.")} value={prefs.showStarters}
        onChange={showStarters => set({ showStarters })} />
      <Choice<WorkbenchPreferences['defaultContextMode']> label={t("Default session context")} value={prefs.defaultContextMode}
        hint={t("New sessions start without previous messages. Fresh context also disables long-term memory reads and writes. Shared folders stay shared.")}
        options={[['standard', t("Standard")], ['clean', t("Clean context")]]} onChange={defaultContextMode => set({ defaultContextMode })} />
    </SettingGroup>
  </>
}
