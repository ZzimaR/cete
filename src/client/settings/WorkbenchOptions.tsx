import { useState } from 'react'
import { BotAvatar } from '../avatars.tsx'
import { getLocale, setDesktopLocale, t } from '../i18n.ts'
import { defaults, updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../workbenchPreferences.ts'

export function Switch({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean
}) {
  return <label className="cete_member_row">
    <input type="checkbox" checked={value} onChange={event => onChange(event.target.checked)} disabled={disabled} />
    <span>{label}</span>
  </label>
}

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

export function WorkbenchOptions({ section }: { section: 'appearance' | 'sessions' }) {
  const prefs = useWorkbenchPreferences()
  const [temporaryLocale, setTemporaryLocale] = useState(false)
  const appearance = section === 'appearance'
  return <>
    {appearance ? <div className="cete_cfg_card">
      <div className="cete_look_preview">
        <BotAvatar preset="sperm-whale" seed="bot-architect" color="#3b5bdb" letter="M" size={42} animate />
        <div><strong>Moby</strong><div>{t("我会在这里汇报评审结果。")}</div></div>
      </div>
      <Options<WorkbenchPreferences['theme']> label={t("主题")} value={prefs.theme}
        options={[[ 'system', window.ceteDesktop ? t("跟随系统") : t("跟随宿主") ], ['light', t("浅色")], ['dark', t("深色")]]}
        onChange={theme => updatePreferences({ theme })} />
      <Options<WorkbenchPreferences['fontSize']> label={t("消息字号")} value={prefs.fontSize}
        options={[['small', t("较小")], ['default', t("默认")], ['large', t("较大")]]}
        onChange={fontSize => updatePreferences({ fontSize })} />
      {window.ceteDesktop && <Options<'zh' | 'en'> label={t("界面语言")} value={getLocale()}
        options={[['zh', '简体中文'], ['en', 'English']]} onChange={language => setTemporaryLocale(!setDesktopLocale(language))} />}
      <Switch label={t("减少动效")} value={prefs.reduceMotion} onChange={reduceMotion => updatePreferences({ reduceMotion })} />
      <div className="cete_hint">{t("系统已开启减少动效时，角色和界面将保持静止。")}</div>
      <div className="cete_card_title">{t("侧栏导航")}</div>
      <Options<WorkbenchPreferences['sidebarLayout']> label={t("侧栏布局")} value={prefs.sidebarLayout}
        options={[['sections', t("分区列表")], ['rail', t("群组分栏")], ['project', t("项目筛选")]]}
        onChange={sidebarLayout => updatePreferences({ sidebarLayout })} />
      <Options label={t("最近会话数量")} value={prefs.recentLimit} options={[1, 3, 5, 8].map(value => [value, String(value)])}
        onChange={recentLimit => updatePreferences({ recentLimit })} />
      <Switch label={t("紧凑列表")} value={prefs.compact} onChange={compact => updatePreferences({ compact })} />
      <Switch label={t("显示未读提示")} value={prefs.showUnread} onChange={showUnread => updatePreferences({ showUnread })} />
    </div> : <div className="cete_cfg_card">
      <div className="cete_card_title">{t("开始工作")}</div>
      <Options label={t("打开工作台时")} value={Number(prefs.startNewSession)}
        options={[[0, t("恢复上次会话")], [1, t("新建会话")]]}
        onChange={value => updatePreferences({ startNewSession: Boolean(value) })} />
      <Options<WorkbenchPreferences['defaultContextMode']> label={t("新会话默认上下文")} value={prefs.defaultContextMode}
        options={[['standard', t("标准")], ['clean', t("全新上下文")]]}
        onChange={defaultContextMode => updatePreferences({ defaultContextMode })} />
      <div className="cete_hint">{t("新会话不会继承旧消息。全新上下文还会关闭长期记忆读写，共用的工作目录仍然相同。")}</div>
      <div className="cete_card_title">{t("输入与发送")}</div>
      <Switch label={t("输入时预览草稿标题")} value={prefs.previewDraftTitle}
        onChange={previewDraftTitle => updatePreferences({ previewDraftTitle })} />
      <Options<WorkbenchPreferences['sendShortcut']> label={t("发送快捷键")} value={prefs.sendShortcut}
        options={[['enter', 'Enter'], ['modifier', 'Ctrl / ⌘ + Enter']]} onChange={sendShortcut => updatePreferences({ sendShortcut })} />
      <div className="cete_hint">{prefs.sendShortcut === 'enter' ? t("使用 Shift+Enter 换行。") : t("直接按 Enter 换行。")}</div>
    </div>}
    <div className="cete_cfg_head">
      <span className="cete_hint" role="status">
        {prefs.temporary || temporaryLocale ? t("浏览器禁止保存，仅本次有效。") : t("偏好自动保存在此设备。")}
      </span>
      <button type="button" className="cete_btn" onClick={() => updatePreferences(appearance ? {
        theme: defaults.theme, fontSize: defaults.fontSize, reduceMotion: defaults.reduceMotion,
        compact: defaults.compact, showUnread: defaults.showUnread, recentLimit: defaults.recentLimit, sidebarLayout: defaults.sidebarLayout,
        sessionSort: defaults.sessionSort, sessionPreview: defaults.sessionPreview,
      } : {
        startNewSession: defaults.startNewSession, defaultContextMode: defaults.defaultContextMode,
        sendShortcut: defaults.sendShortcut, previewDraftTitle: defaults.previewDraftTitle,
      })}>{appearance ? t("重置外观与侧栏") : t("重置会话偏好")}</button>
    </div>
  </>
}
