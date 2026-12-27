import { useId, useState } from 'react'
import type { AvailableModelInfo, CeteStatusSnapshot, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi } from '../api.ts'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { ModelControl, PickerMenu } from './ComposerControls.tsx'
import { LONG_MODEL_LIST, matchesModel, modelLabel, modelName } from './display.tsx'

/** Move between the search box and the models with the arrow keys. */
function step(from: HTMLElement, by: number) {
  const menu = from.closest('.cete_model_menu')
  const stops = Array.from(menu?.querySelectorAll<HTMLElement>('input[type=search], .cete_model_list button') ?? [])
  stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(from) + by))]?.focus()
}

/** Choose the model of one agent and the thinking level of the open session without leaving the conversation. */
export function AgentModelPicker({ bot, session, setSessionEffort, status, onSaved, onMore, onProviders }: {
  bot: PublicBotRecord
  /** The open session. Its strength wins over the default of the agent. */
  session?: { reasoningEffort?: string }
  setSessionEffort: (level: string) => Promise<void>
  status?: Pick<CeteStatusSnapshot, 'models' | 'defaultSelection'> | null
  onSaved: (bot: PublicBotRecord) => void
  /** Open the full model settings of this agent. */
  onMore: () => void
  /** Desktop only: connect providers and choose which models appear here. */
  onProviders?: () => void
}) {
  const config = bot.modelConfig
  const inherited = status?.defaultSelection
  const models = config.source === 'custom' ? [] : status?.models ?? []
  const find = (provider?: string, model?: string) => models.find(item => item.id === model && item.provider === provider)
  const reasoning = find(config.provider || inherited?.provider, config.model || inherited?.model)?.reasoning
  // The default model can change under an agent whose own level the new model does not have.
  const levels = reasoning?.efforts ?? []
  const standard = [config.reasoningEffort, !config.model && inherited?.reasoningEffort, reasoning?.defaultEffort]
    .map(level => levels.find(item => item.id === level)).find(Boolean)
  const own = levels.find(item => item.id === session?.reasoningEffort)
  const effort = own ?? standard
  const label = modelLabel(config.model || inherited?.model || t("默认模型"))
  const modelId = useId()
  const effortId = useId()
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [failed, setFailed] = useState<'model' | 'effort'>()
  const save = async (kind: 'model' | 'effort', change: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setFailed(undefined)
    try {
      await change()
      document.getElementById(kind === 'model' ? modelId : effortId)?.hidePopover()
    } catch {
      setFailed(kind)
    } finally {
      setBusy(false)
    }
  }
  const choose = (next?: AvailableModelInfo) => {
    const offered = (next ?? find(inherited?.provider, inherited?.model))?.reasoning?.efforts ?? []
    void save('model', async () => onSaved(await ceteApi.saveBot({ id: bot.id, name: bot.name, modelConfig: {
      provider: next?.provider ?? '', model: next?.id ?? '',
      // Another model may not have the level chosen for this one.
      ...(config.reasoningEffort && !offered.some(item => item.id === config.reasoningEffort) ? { reasoningEffort: '' } : {}),
    } })))
  }
  // Models without a key cannot answer. Keep the current one visible so the choice is never blank.
  const offered = models.filter(item => item.available || (item.id === config.model && item.provider === config.provider))
  const needle = query.trim()
  const shown = needle ? offered.filter(item => matchesModel(item, needle)) : offered
  const providers = [...new Set(shown.map(item => item.provider))]
  const option = (key: string, name: string, note: string, selected: boolean, pick: () => void) =>
    <button type="button" key={key} aria-pressed={selected} disabled={busy} onClick={pick}>
      <span>{name}{note && <small>{note}</small>}</span>{selected && <Icon name="check" size={15} />}
    </button>
  const hasMenu = offered.length > 0
  return <>
    <ModelControl model={label} deepSeek={label.startsWith('DeepSeek ')} scope={t("只用于「{name}」", { name: bot.name })}
      modelTarget={hasMenu ? modelId : undefined} onEdit={hasMenu ? undefined : onProviders ?? onMore}
      reasoning={effort ? {
        id: effortId, selected: effort.id, inherited: !own, standard: standard && t(standard.name), busy, error: failed === 'effort',
        options: levels.map(item => ({ id: item.id, name: t(item.name), ...(item.id === 'off' && { short: t("不推理") }) })),
        select: level => save('effort', () => setSessionEffort(level)), reset: () => void save('effort', () => setSessionEffort('')),
      } : undefined} />
    {hasMenu && <PickerMenu id={modelId} label={t("「{name}」使用的模型", { name: bot.name })} onDismiss={() => setQuery('')}>
      {offered.length > LONG_MODEL_LIST && <label className="cete_model_search">
        <Icon name="search" size={15} />
        <input type="search" value={query} aria-label={t("搜索模型")} placeholder={t("搜索模型")} spellCheck={false}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter' && needle && shown[0]) { event.preventDefault(); choose(shown[0]) }
            if (event.key === 'ArrowDown') { event.preventDefault(); step(event.currentTarget, 1) }
          }} />
      </label>}
      <div className="cete_model_list" onKeyDown={event => {
        const move = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (!move) return
        event.preventDefault()
        step(event.target as HTMLElement, move)
      }}>
        {!needle && option('', t("跟随默认"), inherited ? modelLabel(inherited.model) : '', !config.model, () => choose())}
        {providers.map(provider => {
          const group = shown.filter(item => item.provider === provider)
          return <div key={provider} role="group" aria-label={t(group[0]!.providerName)}>
            {(providers.length > 1 || needle) && <div className="cete_model_heading">{t(group[0]!.providerName)}</div>}
            {group.map(item => option(provider + item.id, modelName(item), item.available ? '' : t("未配置凭据"),
              item.id === config.model && provider === config.provider, () => choose(item)))}
          </div>
        })}
        {!shown.length && <p className="cete_model_empty">{t("没有匹配的模型")}</p>}
      </div>
      <button type="button" className="cete_model_settings" disabled={busy} onClick={() => {
        document.getElementById(modelId)?.hidePopover()
        ;(onProviders ?? onMore)()
      }}><Icon name="settings" size={15} /><span>{onProviders ? t("管理服务商与模型") : t("更多模型设置")}</span><Icon name="chevronRight" size={13} /></button>
      {failed === 'model' && <div role="alert">{t("设置未保存")}</div>}
    </PickerMenu>}
  </>
}
