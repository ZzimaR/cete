import { useContext } from 'react'
import { themeNames, themes } from '../../shared/themes/index.ts'
import { BotAvatar } from '../avatars.tsx'
import { getLocale, setDesktopLocale, t } from '../i18n.ts'
import { setExpandedReplies, useExpandedReplies } from '../replyPreferences.ts'
import { Choice, SaveReport, SettingGroup, Toggle } from './rows.tsx'
import { defaults, updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../workbenchPreferences.ts'

export function Options<T extends string | number>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void; disabled?: boolean
}) {
  return <label className="cete_setting_choice">
    <span>{label}</span>
    <select className="cete_input" value={value} disabled={disabled} onChange={event => {
      const selected = options.find(([id]) => String(id) === event.target.value)
      if (selected) onChange(selected[0])
    }}>
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

function Reset({ keys, label }: { keys: ReadonlyArray<keyof WorkbenchPreferences>; label: string }) {
  const prefs = useWorkbenchPreferences()
  const changed = keys.some(key => prefs[key] !== defaults[key])
  return <button type="button" className="cete_btn cete_btn_sm" disabled={!changed}
    onClick={() => updatePreferences(Object.fromEntries(keys.map(key => [key, defaults[key]])))}>{label}</button>
}

export function AppearanceOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const expanded = useExpandedReplies()
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("显示")} action={<Reset label={t("恢复默认")} keys={['palette', 'theme', 'fontSize', 'reduceMotion']} />}>
      <div className="cete_look_preview">
        <BotAvatar preset="sperm-whale" seed="bot-architect" color="#3b5bdb" letter="M" size={42} animate />
        <div><strong>Moby</strong><div>{t("我会在这里汇报评审结果。")}</div></div>
      </div>
      <Choice<WorkbenchPreferences['palette']> label={t("主题")} hint={t("每个主题都有浅色和深色。")} value={prefs.palette} menu swatches
        options={themeNames.map(name => [name, themes[name].name[getLocale()]] as const)} onChange={palette => set({ palette })} />
      <Choice<WorkbenchPreferences['theme']> label={t("显示模式")} value={prefs.theme}
        options={[['system', window.ceteDesktop ? t("跟随系统") : t("跟随 DSH")], ['light', t("浅色")], ['dark', t("深色")]]}
        onChange={theme => set({ theme })} />
      {window.ceteDesktop && <Choice<'zh' | 'en'> label={t("界面语言")} value={getLocale()}
        options={[['zh', '简体中文'], ['en', 'English']]} onChange={language => report(setDesktopLocale(language) ?? false)} />}
      <Choice<WorkbenchPreferences['fontSize']> label={t("消息字号")} value={prefs.fontSize}
        options={[['small', t("较小")], ['default', t("默认")], ['large', t("较大")]]} onChange={fontSize => set({ fontSize })} />
      <Toggle label={t("减少动效")} hint={t("系统已开启减少动效时，头像和界面将保持静止。")} value={prefs.reduceMotion} onChange={reduceMotion => set({ reduceMotion })} />
      <Toggle label={t("默认展开执行过程和用量")} hint={t("在正文上方显示思考和工具记录，下方显示模型、耗时与 Token 用量。单条消息仍可独立切换。")}
        value={expanded} onChange={value => report(setExpandedReplies(value))} />
    </SettingGroup>
    <SettingGroup title={t("侧栏")} action={<Reset label={t("恢复默认")}
      keys={['sidebarLayout', 'sessionScope', 'recentLimit', 'compact', 'showUnread', 'sessionSort', 'sessionPreview']} />}>
      <Choice<WorkbenchPreferences['sidebarLayout']> label={t("侧栏布局")} value={prefs.sidebarLayout}
        options={[['sections', t("分区列表")], ['rail', t("群聊分栏")], ['project', t("项目筛选")]]} onChange={sidebarLayout => set({ sidebarLayout })} />
      <Choice<WorkbenchPreferences['sessionScope']> label={t("会话视图")} hint={t("会话放在各智能体下方，或集中在侧栏顶部。")} value={prefs.sessionScope} menu
        options={[['tree', t("智能体下展开")], ['all', t("顶部全局")], ['target', t("顶部，仅当前智能体或群聊")]]} onChange={sessionScope => set({ sessionScope })} />
      <Choice label={t("最近会话数量")} value={prefs.recentLimit} options={[1, 3, 5, 8].map(value => [value, String(value)] as const)}
        onChange={recentLimit => set({ recentLimit })} />
      <Toggle label={t("紧凑列表")} value={prefs.compact} onChange={compact => set({ compact })} />
      <Toggle label={t("显示未读提示")} value={prefs.showUnread} onChange={showUnread => set({ showUnread })} />
    </SettingGroup>
  </>
}

export function InputOptions() {
  const prefs = useWorkbenchPreferences()
  const report = useContext(SaveReport)
  const set = (changes: Partial<WorkbenchPreferences>) => report(updatePreferences(changes))
  return <>
    <SettingGroup title={t("输入与发送")}>
      <Choice<WorkbenchPreferences['sendShortcut']> label={t("发送快捷键")} value={prefs.sendShortcut}
        hint={prefs.sendShortcut === 'enter' ? t("使用 Shift+Enter 换行。") : t("直接按 Enter 换行。")}
        options={[['enter', 'Enter'], ['modifier', 'Ctrl / ⌘ + Enter']]} onChange={sendShortcut => set({ sendShortcut })} />
      <Toggle label={t("输入时预览草稿标题")} hint={t("用正在输入的第一行作为新会话的标题。")} value={prefs.previewDraftTitle}
        onChange={previewDraftTitle => set({ previewDraftTitle })} />
    </SettingGroup>
    <SettingGroup title={t("开始工作")}>
      <Choice label={t("打开工作台时")} value={Number(prefs.startNewSession)}
        options={[[0, t("恢复上次会话")], [1, t("新建会话")]]} onChange={value => set({ startNewSession: Boolean(value) })} />
      <Toggle label={t("起始提示")} hint={t("空白会话里列出几条可以直接试的任务。")} value={prefs.showStarters}
        onChange={showStarters => set({ showStarters })} />
      <Choice<WorkbenchPreferences['defaultContextMode']> label={t("新会话默认上下文")} value={prefs.defaultContextMode}
        hint={t("新会话不会继承旧消息。全新上下文还会关闭长期记忆读写，共用的工作目录仍然相同。")}
        options={[['standard', t("标准")], ['clean', t("全新上下文")]]} onChange={defaultContextMode => set({ defaultContextMode })} />
    </SettingGroup>
  </>
}
