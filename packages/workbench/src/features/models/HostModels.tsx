import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import type { ConfigPageForm } from '../settings/ConfigPage.tsx'
import { t } from '../../i18n/index.ts'
import { modelLabel, modelName } from './modelLabels.ts'
import { Choice, SettingGroup, SettingRow } from '../settings/rows.tsx'
import { useConfigForm } from '../settings/useConfigForm.ts'

/** Whether DSH lists models but none of them can be used yet. */
export function modelsUnavailable(status: CeteStatusSnapshot | null | undefined) {
  return Boolean(status?.models.length && status.models.every(model => model.available === false))
}

/** In DSH the host owns providers and keys. Cete only chooses which model to use by default. */
export function HostModels({ form, status }: { form?: ConfigPageForm; status?: CeteStatusSnapshot }) {
  const { read, saveAll, readOnly, missing } = useConfigForm(form)
  const disconnected = modelsUnavailable(status)
  const reason = status?.models.find(model => model.unavailableReason)?.unavailableReason
  const provider = read('defaultProvider', '')
  const model = read('defaultModel', '')
  const saved = provider || model ? JSON.stringify([provider, model]) : ''
  const known = (status?.models ?? []).filter(item => item.available || (item.provider === provider && item.id === model))
  const several = new Set(known.map(item => item.provider)).size > 1
  const options: [string, string][] = [['', t("跟随 DSH")], ...known.map((item): [string, string] =>
    [JSON.stringify([item.provider, item.id]), several ? modelName(item) + ' · ' + t(item.providerName) : modelName(item)])]
  // Keep a value that was typed by hand, or belongs to a provider that is gone.
  if (!options.some(([value]) => value === saved)) options.push([saved, [model || t("默认模型"), provider].filter(Boolean).join(' · ')])
  const choose = (value: string) => {
    const [defaultProvider, defaultModel] = value ? JSON.parse(value) as [string, string] : ['', '']
    return saveAll({ defaultProvider, defaultModel })
  }
  return <>
    <SettingGroup title={t("连接")} note={t("服务商、密钥和账号由 DSH 统一管理，请前往 DSH 的「设置 → 模型」修改。")}>
      <SettingRow label={t("当前模型")} hint={disconnected ? t(reason ?? '') || t("还没有可用的模型。") : undefined}>
        <span className="cete_set_value" data-ok={status ? !disconnected : undefined}>{!status ? t("正在读取…")
          : disconnected ? t("未连接") : status.defaultSelection ? modelLabel(status.defaultSelection.model) : t("未设置")}</span>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title={t("默认模型")} note={t("用于没有单独指定模型的智能体和后台任务。")}>
      {missing ? <div className="cete_set_block"><div className="cete_hint">{t("当前视图未挂载可写配置表单，请在 DSH 插件设置页中调整默认参数。")}</div></div> : <>
        <Choice menu label={t("默认模型")} value={saved} options={options} disabled={readOnly} onChange={value => void choose(value)} />
      </>}
    </SettingGroup>
  </>
}
