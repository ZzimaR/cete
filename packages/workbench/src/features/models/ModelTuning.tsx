import { useEffect, useRef, useState } from 'react'
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import { compactChoices, describeModel, windowRange, type ModelOptions } from '@cete/contracts/model-options.ts'
import { isPluginProviderId, type ProviderId } from '@cete/contracts/providers.ts'
import { effortNames, levelsEditable, type Effort, type LevelRange } from '@cete/contracts/reasoning.ts'
import type { Price } from '@cete/contracts/usage.ts'
import { ceteApi } from '../../api/index.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import { Choice, SettingRow, TextSetting, Toggle } from '../settings/rows.tsx'
import { PriceForm } from '../usage/PriceForm.tsx'
import { providerName } from './connection.ts'
import { ProviderMark } from './ProviderMark.tsx'

/** 272000 is written as 272K, because that is how providers state it. */
export function tokens(count: number) {
  return count >= 1_000_000 ? Number((count / 1_000_000).toFixed(1)) + 'M' : Math.round(count / 1000) + 'K'
}

/** Everything about one model that can differ from what its provider says. Every change is saved at once. */
export function ModelTuning({ id, model, label, settings, offered, onSave, onDefault, onClose }: {
  id: ProviderId; model: string; label: string; settings: DesktopSettings
  /** Agents can choose it. Only such a model can become the default. */
  offered: boolean
  onSave: (options: ModelOptions | null) => Promise<boolean>
  onDefault: () => Promise<boolean>; onClose: () => void
}) {
  const [failed, setFailed] = useState(false)
  const { own, listed, levels, known, standard, window: size, fast } = describeModel(settings, id, model)
  const latestOwn = useRef(own)
  useEffect(() => { latestOwn.current = own }, [own])
  const provider = providerName(id, settings.customProviders, settings.pluginHarnesses)
  const report = async (work: Promise<boolean>) => {
    const saved = await work
    setFailed(!saved)
    return saved
  }
  const change = (patch: { [Key in keyof ModelOptions]: ModelOptions[Key] | undefined }) => {
    const next = { ...latestOwn.current, ...patch }
    latestOwn.current = next
    return report(onSave(next))
  }
  const isDefault = id === settings.provider && model === settings.model
  const standardName = t("默认")
  return <Dialog className="cete_model_tuning" label={t("{model} 的设置", { model: label })} onClose={onClose}>
    <DialogHead onClose={onClose} title={<>
      <span>{label}</span>
      <small>{provider}{label !== model && ' · ' + model}</small>
    </>}>
      <ProviderMark id={id} name={provider} url={settings.customProviders.find(item => item.id === id)?.baseUrl} />
    </DialogHead>
    <div className="cete_modal_body">
      {listed?.description && <p>{listed.description}</p>}
      {failed && <Notice tone="error">{t("未能保存，请重试。")}</Notice>}
      {levels.length > 0 && <SettingRow stacked label={t("推理强度")}
        hint={t("用于没有单独选择强度的智能体和会话。默认是 {level}。", { level: effortNames[standard] })}>
        <Tabs<Effort | ''> kind="choice" fill label={t("推理强度")} value={own.effort ?? ''}
          items={[{ id: '', label: standardName }, ...levels.map(level => ({ id: level, label: effortNames[level] }))]}
          onChange={effort => void change({ effort: effort || undefined })} />
      </SettingRow>}
      {fast && <Toggle label={t("默认使用快速模式")} hint={t("回复更快，用量也更高。会话里仍可单独关闭。")}
        value={Boolean(own.fast)} onChange={on => void change({ fast: on || undefined })} />}
      <div className="cete_tuning_columns">
        <TextSetting stacked label={t("上下文上限")} unit="K" placeholder={known.window ? String(Math.round(known.window / 1000)) : t("自动")}
          number={{ min: windowRange.min / 1000, max: windowRange.max / 1000, optional: true }}
          hint={known.window ? t("服务商给出的是 {size}。填小一些可以节省用量。", { size: tokens(known.window) }) : t("还不知道这个模型能容纳多少。可以按服务商的说明填写。")}
          value={own.contextWindow ? String(Math.round(own.contextWindow / 1000)) : ''}
          onSave={value => change({ contextWindow: value ? Number(value) * 1000 : undefined })} />
        <Choice stacked menu label={t("整理较早的内容")} value={own.compactAt ?? 0}
          hint={size && own.compactAt ? t("也就是约 {size}。较早的内容会变成摘要。", { size: tokens(size * own.compactAt / 100) }) : t("上下文快用完时，较早的内容会变成摘要。")}
          options={[[0, standardName], ...compactChoices.map(at => [at, t("用到 {percent}% 时", { percent: at })] as const)]}
          onChange={at => void change({ compactAt: at || undefined })} />
        <TextSetting stacked label={t("显示名称")} placeholder={own.name ? model : label} maxLength={60}
          hint={t("只改变 Cete 里显示的名字。")}
          value={own.name ?? ''} onSave={name => change({ name: name || undefined })} />
        <Choice<'' | 'yes' | 'no'> stacked menu label={t("图片输入")} value={own.images === undefined ? '' : own.images ? 'yes' : 'no'}
          hint={t("服务商没有说明或说明有误时再改。")}
          options={[['', known.images === undefined ? t("自动") : known.images ? t("默认（支持）") : t("默认（不支持）")], ['yes', t("支持")], ['no', t("不支持")]]}
          onChange={value => void change({ images: value ? value === 'yes' : undefined })} />
        {levelsEditable(id) && <Choice<LevelRange | ''> stacked menu label={t("可用的推理强度")} value={own.levels ?? ''}
          hint={t("模型支持调节推理强度，但上面没有出现时，在这里打开。")}
          options={[['', t("自动")], ['none', t("不调节")], ...(['high', 'xhigh', 'max'] as const).map(level =>
            [level, t("{from} 到 {to}", { from: effortNames.low, to: effortNames[level] })] as const)]}
          onChange={range => void change({ levels: range || undefined })} />}
      </div>
      {id !== 'chatgpt' && id !== 'antigravity' && !isPluginProviderId(id) && <ModelPrice model={id + '/' + model} />}
    </div>
    <div className="cete_modal_foot">
      <button type="button" className="cete_text_action" disabled={!Object.keys(own).length} onClick={() => { latestOwn.current = {}; void report(onSave(null)) }}>{t("恢复默认设置")}</button>
      {isDefault ? <span className="cete_tuning_default">{t("当前的默认模型")}</span>
        : <button type="button" className="cete_btn" disabled={!offered} title={offered ? undefined : t("先在列表里打开这个模型")}
          onClick={() => void report(onDefault())}>{t("设为默认模型")}</button>}
    </div>
  </Dialog>
}

/** The same price as on the usage page. */
function ModelPrice({ model }: { model: string }) {
  const [price, setPrice] = useState<Price>()
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'failed'>('loading')
  const load = async (change?: Parameters<typeof ceteApi.usage>[1]) => {
    if (change) setState('busy')
    try {
      const { prices } = await ceteApi.usage('today', change)
      setPrice(prices.find(item => item.model === model))
      setState('ready')
    } catch { setState('failed') }
  }
  useEffect(() => { void load() }, [])
  return <SettingRow stacked label={t("价格")} hint={t("每百万 token 的美元价格，用来估算之后的费用。")}>
    {state === 'loading' ? null : <PriceForm compact model={model} price={price} busy={state === 'busy'} onChange={change => void load(change)} />}
    {state === 'failed' && <Notice tone="error">{t("未能读取或保存价格，请重试。")}</Notice>}
  </SettingRow>
}
