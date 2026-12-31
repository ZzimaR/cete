import { useContext, useState } from 'react'
import { standingPolicies, type SettingsPatch } from '@cete/contracts/desktop.ts'
import { onMac } from '../../components/ui/shortcuts.ts'
import { subagentChoices, toolStepChoices } from '@cete/contracts/tools.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { permissionOptions } from '../agents/permissionOptions.ts'
import { playChime } from '../attention/chime.ts'
import { completionSounds, preferenceChoices, updatePreferences, useWorkbenchPreferences, type WorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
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
    <Choice label={t("Default access")} hint={t("Agents without a setting of their own follow this. Commands always ask first, except those that only look.")} value={settings.defaultPermission} disabled={disabled}
      options={standingPolicies.map(policy => [policy, permissionOptions[policy].title] as const)}
      onChange={defaultPermission => void report(desktop.save({ defaultPermission }))} />
    <TextSetting stacked label={t("Default working directory")} hint={t("For new agents and rooms. Existing workspaces stay where they are.")} value={settings.defaultWorkspace}
      disabled={disabled} placeholder={t("Enter an absolute path or choose a folder")} onSave={folder => report(desktop.save({ defaultWorkspace: folder }))}>
      <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pick()}><Icon name="folder" size={14} />{t("Choose folder")}</button>
      {settings.defaultWorkspace && <button type="button" className="cete_btn" disabled={disabled}
        onClick={() => void report(desktop.save({ defaultWorkspace: '' }))}>{t("Reset")}</button>}
    </TextSetting>
    <Choice label={t("Max tool steps per turn")} hint={t("How many steps an agent may take in one reply. At the limit it reports how far it got, and you can tell it to go on.")} value={settings.maxToolSteps} disabled={disabled}
      options={toolStepChoices.map(steps => [steps, String(steps)] as const)}
      onChange={maxToolSteps => void report(desktop.save({ maxToolSteps }))} />
    <Choice label={t("Concurrent subagents")} hint={t("The limit applies to each reply. Extra tasks wait in the order they arrive.")} value={settings.maxSubagents} disabled={disabled}
      options={subagentChoices.map(count => [count, String(count)] as const)}
      onChange={maxSubagents => void report(desktop.save({ maxSubagents }))} />
  </>
}

export function DesktopStartup({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  if (!settings) return null
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  return <SettingGroup title={t("Desktop & window")}>
    <Toggle label={t("Launch Cete on login")} value={settings.startAtLogin} disabled={desktop.busy} onChange={startAtLogin => set({ startAtLogin })} />
    {!onMac() && <Toggle label={t("Minimize to tray on close")} hint={t("Scheduled tasks and replies in progress keep running.")} value={settings.closeToTray} disabled={desktop.busy} onChange={closeToTray => set({ closeToTray })} />}
  </SettingGroup>
}

export function NotificationOptions({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  const { sound, soundVolume, completionSound } = useWorkbenchPreferences()
  const saved = useContext(SaveReport)
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  const change = (patch: Partial<Pick<WorkbenchPreferences, 'sound' | 'soundVolume' | 'completionSound'>>) => {
    saved(updatePreferences(patch))
    playChime('done')
  }
  return <>
    <SettingGroup title={t("Sound")} action={sound && <button type="button" className="cete_btn cete_btn_sm"
      disabled={!soundVolume} onClick={() => playChime('done')}>{t("Preview sound")}</button>}>
      <Toggle label={t("Sound")} hint={t("Plays when a reply finishes, fails or needs your approval. Muted sessions finish quietly.")} value={sound} onChange={value => change({ sound: value })} />
      {sound && <>
        <Choice label={t("Completion sound")} value={completionSound} options={preferenceChoices(completionSounds)}
          onChange={value => change({ completionSound: value })} />
        <Slider label={t("Volume")} value={soundVolume} onChange={value => change({ soundVolume: value })} />
      </>}
    </SettingGroup>
    {settings && <SettingGroup title={t("System notifications")}>
      <Toggle label={t("System notifications")} hint={t("Shows a system notification when Cete is in the background and a reply finishes or needs your approval.")} value={settings.notifications} disabled={desktop.busy} onChange={notifications => set({ notifications })} />
    </SettingGroup>}
  </>
}

export function DesktopWindow({ desktop }: { desktop: DesktopState }) {
  return <><NotificationOptions desktop={desktop} /><DesktopStartup desktop={desktop} /></>
}
