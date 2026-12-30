import { settings } from '@cete/contracts/settings.ts'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { t } from '../../i18n/index.ts'
import { DesktopWorkspace } from './DesktopOptions.tsx'
import { SettingGroup, TextSetting, Toggle } from './rows.tsx'
import { useConfigForm } from './useConfigForm.ts'
import type { DesktopState } from './useDesktopSettings.ts'

export function AgentOptions({ form, desktop }: { form: ConfigPageForm; desktop: DesktopState }) {
  const { read, save, readOnly } = useConfigForm(form)
  const number = (key: 'defaultTimeoutSec' | 'maxHistoryMessages' | 'maxAttachmentMb', label: string, hint: string, unit: string) =>
    <TextSetting label={label} hint={hint} unit={unit} number={settings[key]} disabled={readOnly}
      value={String(read(key))} onSave={value => save(key, Number(value))} />
  return <>
    <SettingGroup title={t("Tools & workspace")} note={t("Each agent can override these in its own settings.")}>
      <Toggle label={t("Let agents use tools")} disabled={readOnly} value={read('enableAgentMode')}
        hint={t("Read and write files, run commands and use the web. The permission decides what asks you first.")}
        onChange={value => void save('enableAgentMode', value)} />
      <DesktopWorkspace desktop={desktop} />
    </SettingGroup>
    <SettingGroup title={t("Limits")}>
      {number('defaultTimeoutSec', t("No progress timeout"), t("Stop a reply that has nothing new for this long, from 10 to 1800 seconds."), t("sec"))}
      {number('maxHistoryMessages', t("Context messages"), t("Past messages sent with each request, from 4 to 200."), t("msgs"))}
      {number('maxAttachmentMb', t("Attachment size limit"), t("From 1 to 100 MiB."), 'MiB')}
    </SettingGroup>
  </>
}
