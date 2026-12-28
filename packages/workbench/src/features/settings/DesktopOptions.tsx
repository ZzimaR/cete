import { useState } from 'react'
import type { SettingsPatch } from '@cete/contracts/desktop.ts'
import { MAX_TOOL_STEPS } from '@cete/contracts/tools.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { Choice, SettingGroup, TextSetting, Toggle, useReported } from './rows.tsx'
import type { DesktopState } from './useDesktopSettings.ts'

/** Workspace and step limit for new agents. */
export function DesktopWorkspace({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const [picking, setPicking] = useState(false)
  const settings = desktop.settings
  if (!settings) return null
  const disabled = desktop.busy || picking
  const pick = async () => {
    setPicking(true)
    try {
      const folder = await window.ceteDesktop!.chooseFolder()
      if (folder) await report(desktop.save({ defaultWorkspace: folder }))
    } catch { await report(Promise.resolve(false)) } finally { setPicking(false) }
  }
  return <>
    <TextSetting stacked label={t("默认工作目录")} hint={t("仅用于新建的智能体和群聊，已有工作区不受影响。")} value={settings.defaultWorkspace}
      disabled={disabled} placeholder={t("输入绝对路径或点击右侧选择目录")} onSave={folder => report(desktop.save({ defaultWorkspace: folder }))}>
      <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pick()}><Icon name="folder" size={14} />{t("选择目录")}</button>
      {settings.defaultWorkspace && <button type="button" className="cete_btn" disabled={disabled}
        onClick={() => void report(desktop.save({ defaultWorkspace: '' }))}>{t("重置")}</button>}
    </TextSetting>
    <Choice label={t("每轮最大工具步数")} hint={t("一次回复中最多连续使用多少次工具。")} value={settings.maxToolSteps} disabled={disabled}
      options={Array.from({ length: MAX_TOOL_STEPS }, (_, index) => [index + 1, String(index + 1)] as const)}
      onChange={maxToolSteps => void report(desktop.save({ maxToolSteps }))} />
  </>
}

export function DesktopWindow({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  if (!settings) return null
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  return <SettingGroup title={t("窗口与通知")}>
    <Toggle label={t("桌面通知")} hint={t("回复完成、失败或等你批准时提醒。")} value={settings.notifications} disabled={desktop.busy} onChange={notifications => set({ notifications })} />
    <Toggle label={t("开机时启动 Cete")} value={settings.startAtLogin} disabled={desktop.busy} onChange={startAtLogin => set({ startAtLogin })} />
    <Toggle label={t("关闭窗口时最小化到托盘")} hint={t("定时任务和正在进行的回复会继续运行。")} value={settings.closeToTray} disabled={desktop.busy} onChange={closeToTray => set({ closeToTray })} />
  </SettingGroup>
}
