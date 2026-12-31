import { isPlan } from '@cete/contracts/plans.ts'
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
  const standardName = t("Default")
  return <Dialog className="cete_model_tuning" label={t("Settings for {model}", { model: label })} onClose={onClose}>
    <DialogHead onClose={onClose} title={<>
      <span>{label}</span>
      <small>{provider}{label !== model && ' · ' + model}</small>
    </>}>
      <ProviderMark id={id} name={provider} url={settings.customProviders.find(item => item.id === id)?.baseUrl} />
    </DialogHead>
    <div className="cete_modal_body">
      {listed?.description && <p>{listed.description}</p>}
      {failed && <Notice tone="error">{t("Could not save. Try again.")}</Notice>}
      {levels.length > 0 && <SettingRow stacked label={t("Reasoning effort")}
        hint={t("For agents and sessions without a choice of their own. The default is {level}.", { level: effortNames[standard] })}>
        <Tabs<Effort | ''> kind="choice" fill label={t("Reasoning effort")} value={own.effort ?? ''}
          items={[{ id: '', label: standardName }, ...levels.map(level => ({ id: level, label: effortNames[level] }))]}
          onChange={effort => void change({ effort: effort || undefined })} />
      </SettingRow>}
      {fast && <Toggle label={t("Use fast mode by default")} hint={t("Quicker replies at a higher usage. A session can still turn it off.")}
        value={Boolean(own.fast)} onChange={on => void change({ fast: on || undefined })} />}
      <div className="cete_tuning_columns">
        <TextSetting stacked label={t("Context limit")} unit="K" placeholder={known.window ? String(Math.round(known.window / 1000)) : t("Automatic")}
          number={{ min: windowRange.min / 1000, max: windowRange.max / 1000, optional: true }}
          hint={known.window ? t("The provider states {size}. A lower limit saves usage.", { size: tokens(known.window) }) : t("Cete does not know how much this model holds. Enter what the provider states.")}
          value={own.contextWindow ? String(Math.round(own.contextWindow / 1000)) : ''}
          onSave={value => change({ contextWindow: value ? Number(value) * 1000 : undefined })} />
        <Choice stacked menu label={t("Summarize earlier messages")} value={own.compactAt ?? 0}
          hint={size && own.compactAt ? t("That is about {size}. Earlier messages become a summary.", { size: tokens(size * own.compactAt / 100) }) : t("Earlier messages become a summary when the context is almost full.")}
          options={[[0, standardName], ...compactChoices.map(at => [at, t("At {percent}%", { percent: at })] as const)]}
          onChange={at => void change({ compactAt: at || undefined })} />
        <TextSetting stacked label={t("Display name")} placeholder={own.name ? model : label} maxLength={60}
          hint={t("Only changes the name shown in Cete.")}
          value={own.name ?? ''} onSave={name => change({ name: name || undefined })} />
        <Choice<'' | 'yes' | 'no'> stacked menu label={t("Image input")} value={own.images === undefined ? '' : own.images ? 'yes' : 'no'}
          hint={t("Change this only if the provider's details are missing or wrong.")}
          options={[['', known.images === undefined ? t("Automatic") : known.images ? t("Default (supported)") : t("Default (not supported)")], ['yes', t("Supported")], ['no', t("Not supported")]]}
          onChange={value => void change({ images: value ? value === 'yes' : undefined })} />
        {levelsEditable(id) && <Choice<LevelRange | ''> stacked menu label={t("Available effort levels")} value={own.levels ?? ''}
          hint={t("Turn this on if the model accepts a reasoning effort that is not offered above.")}
          options={[['', t("Automatic")], ['none', t("None")], ...(['high', 'xhigh', 'max'] as const).map(level =>
            [level, t("{from} to {to}", { from: effortNames.low, to: effortNames[level] })] as const)]}
          onChange={range => void change({ levels: range || undefined })} />}
      </div>
      {!isPlan(id) && !isPluginProviderId(id) && <ModelPrice model={id + '/' + model} />}
    </div>
    <div className="cete_modal_foot">
      <button type="button" className="cete_text_action" disabled={!Object.keys(own).length} onClick={() => { latestOwn.current = {}; void report(onSave(null)) }}>{t("tuning::Restore defaults")}</button>
      {isDefault ? <span className="cete_tuning_default">{t("Current default model")}</span>
        : <button type="button" className="cete_btn" disabled={!offered} title={offered ? undefined : t("Turn this model on in the list first")}
          onClick={() => void report(onDefault())}>{t("Make default")}</button>}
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
  return <SettingRow stacked label={t("Price")} hint={t("USD per million tokens. Used to estimate future costs.")}>
    {state === 'loading' ? null : <PriceForm compact model={model} price={price} busy={state === 'busy'} onChange={change => void load(change)} />}
    {state === 'failed' && <Notice tone="error">{t("The price could not be read or saved. Please try again.")}</Notice>}
  </SettingRow>
}
