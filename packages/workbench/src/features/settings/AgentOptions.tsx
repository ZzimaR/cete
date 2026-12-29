import { settings } from '@cete/contracts/settings.ts'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { t } from '../../i18n/index.ts'
import { DesktopWorkspace } from './DesktopOptions.tsx'
import { SettingGroup, TextSetting, Toggle } from './rows.tsx'
import { FormReady } from './FormReady.tsx'
import { useConfigForm } from './useConfigForm.ts'
import type { DesktopState } from './useDesktopSettings.ts'

export function AgentOptions({ form, desktop }: { form?: ConfigPageForm; desktop?: DesktopState }) {
  return <FormReady form={form}>{ready => <Options form={ready} desktop={desktop} />}</FormReady>
}

function Options({ form, desktop }: { form: ConfigPageForm; desktop?: DesktopState }) {
  const { read, save, readOnly } = useConfigForm(form)
  const number = (key: 'defaultTimeoutSec' | 'maxHistoryMessages' | 'maxAttachmentMb', label: string, hint: string, unit: string) =>
    <TextSetting label={label} hint={hint} unit={unit} number={settings[key]} disabled={readOnly}
      value={String(read(key))} onSave={value => save(key, Number(value))} />
  return <>
    <SettingGroup title={t("工具与工作目录")} note={t("单个智能体可以在自己的设置里另外指定。")}>
      <Toggle label={t("允许智能体使用工具")} disabled={readOnly} value={read('enableAgentMode')}
        hint={desktop ? t("读写文件、运行命令和联网。哪些操作先问你，由执行权限决定。") : t("调用 DSH 的工具和文件，遵循会话的权限与审批设置。")}
        onChange={value => void save('enableAgentMode', value)} />
      {desktop && <DesktopWorkspace desktop={desktop} />}
    </SettingGroup>
    <SettingGroup title={t("限制")}>
      {number('defaultTimeoutSec', t("无进展超时"), t("回复连续这么久没有新内容时停止，10 到 1800 秒。"), t("秒"))}
      {number('maxHistoryMessages', t("上下文条数上限"), t("每次请求最多携带的历史消息，4 到 200 条。"), t("条"))}
      {number('maxAttachmentMb', t("单个附件上限"), t("1 到 100 MiB。"), 'MiB')}
    </SettingGroup>
  </>
}
