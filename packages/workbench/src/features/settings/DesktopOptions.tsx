import { useContext, useState } from 'react'
import { standingPolicies, type SettingsPatch } from '@cete/contracts/desktop.ts'
import { onMac } from '../../components/ui/shortcuts.ts'
import { subagentChoices, toolStepChoices } from '@cete/contracts/tools.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { permissionOptions } from '../agents/permissionOptions.ts'
import { playChime } from '../attention/chime.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { Choice, SaveReport, SettingGroup, Slider, TextSetting, Toggle, useReported } from './rows.tsx'
import type { DesktopState } from './useDesktopSettings.ts'

/** What agents follow until they have a setting of their own. */
export function DesktopWorkspace({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const [picking, setPicking] = useState(false)
  const settings = desktop.settings
  if (!settings) return null
  const disabled = desktop.busy || picking
  const pick = async () => {
    setPicking(true)
    try {
      const folder = await window.ceteDesktop.chooseFolder()
      if (folder) await report(desktop.save({ defaultWorkspace: folder }))
    } catch { await report(Promise.resolve(false)) } finally { setPicking(false) }
  }
  return <>
    <Choice label={t("默认权限")} hint={t("没有单独设置权限的智能体都按这一项。除了查看，运行命令始终先问你。")} value={settings.defaultPermission} disabled={disabled}
      options={standingPolicies.map(policy => [policy, permissionOptions[policy].title] as const)}
      onChange={defaultPermission => void report(desktop.save({ defaultPermission }))} />
    <TextSetting stacked label={t("默认工作目录")} hint={t("仅用于新建的智能体和群聊，已有工作区不受影响。")} value={settings.defaultWorkspace}
      disabled={disabled} placeholder={t("输入绝对路径或点击右侧选择目录")} onSave={folder => report(desktop.save({ defaultWorkspace: folder }))}>
      <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pick()}><Icon name="folder" size={14} />{t("选择目录")}</button>
      {settings.defaultWorkspace && <button type="button" className="cete_btn" disabled={disabled}
        onClick={() => void report(desktop.save({ defaultWorkspace: '' }))}>{t("重置")}</button>}
    </TextSetting>
    <Choice label={t("每轮最大工具步数")} hint={t("一次回复里最多连续工作多少步。到了上限，智能体会说明做到哪里，你可以让它继续。")} value={settings.maxToolSteps} disabled={disabled}
      options={toolStepChoices.map(steps => [steps, String(steps)] as const)}
      onChange={maxToolSteps => void report(desktop.save({ maxToolSteps }))} />
    <Choice label={t("同时运行的子智能体")} hint={t("每条回复单独计数，超出的子任务按顺序排队。")} value={settings.maxSubagents} disabled={disabled}
      options={subagentChoices.map(count => [count, String(count)] as const)}
      onChange={maxSubagents => void report(desktop.save({ maxSubagents }))} />
  </>
}

export function DesktopStartup({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  if (!settings) return null
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  return <SettingGroup title={t("桌面与窗口")}>
    <Toggle label={t("开机时启动 Cete")} value={settings.startAtLogin} disabled={desktop.busy} onChange={startAtLogin => set({ startAtLogin })} />
    {!onMac() && <Toggle label={t("关闭窗口时最小化到托盘")} hint={t("定时任务和正在进行的回复会继续运行。")} value={settings.closeToTray} disabled={desktop.busy} onChange={closeToTray => set({ closeToTray })} />}
  </SettingGroup>
}

export function NotificationOptions({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  const { sound, soundVolume } = useWorkbenchPreferences()
  const saved = useContext(SaveReport)
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  const change = (patch: { sound?: boolean; soundVolume?: number }) => {
    saved(updatePreferences(patch))
    playChime('done')
  }
  return <>
    <SettingGroup title={t("提示音")}>
      <Toggle label={t("提示音")} hint={t("回复完成、失败或等你批准时响一声。设为免打扰的会话完成时不响。")} value={sound} onChange={value => change({ sound: value })} />
      {sound && <Slider label={t("音量")} value={soundVolume} onChange={value => change({ soundVolume: value })} />}
    </SettingGroup>
    {settings && <SettingGroup title={t("系统通知")}>
      <Toggle label={t("系统通知")} hint={t("Cete 不在前台时，回复完成或等你批准会弹出系统通知。")} value={settings.notifications} disabled={desktop.busy} onChange={notifications => set({ notifications })} />
    </SettingGroup>}
  </>
}

export function DesktopWindow({ desktop }: { desktop: DesktopState }) {
  return <><NotificationOptions desktop={desktop} /><DesktopStartup desktop={desktop} /></>
}
