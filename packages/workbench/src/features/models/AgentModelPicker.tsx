import { Notice } from '../../components/ui/Notice.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { useId, useState } from 'react'
import { nearestEffort } from '@cete/contracts/reasoning.ts'
import type { AvailableModelInfo, CeteStatusSnapshot, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { ModelControl } from '../conversation/ComposerControls.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { ProviderMark } from './ProviderMark.tsx'
import { ProviderUsage } from './ProviderUsage.tsx'
import { matchesModel, modelLabel, modelName, newestFirst } from './modelLabels.ts'
import { ReasoningWaves } from '../conversation/ReasoningWaves.tsx'
import { PlanUsage } from './PlanUsage.tsx'
import { official } from '@cete/contracts/providers.ts'

const nearest = <T extends { id: string }>(levels: readonly T[], wanted?: string) => {
  const id = nearestEffort(levels.map(level => level.id), wanted)
  return levels.find(level => level.id === id)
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
  const current = find(config.provider || inherited?.provider, config.model || inherited?.model)
  const reasoning = current?.reasoning
  // A model without the chosen level uses the nearest one it has, as the request does.
  const levels = reasoning?.efforts ?? []
  const standard = [config.reasoningEffort, !config.model && inherited?.reasoningEffort, reasoning?.defaultEffort]
    .map(level => nearest(levels, level || undefined)).find(Boolean)
  const own = nearest(levels, session?.reasoningEffort)
  const effort = own ?? standard
  const label = current ? modelName(current) : modelLabel(config.model || inherited?.model || t("默认模型"))
  const modelId = useId()
  const effortId = useId()
  const [busy, setBusy] = useState(false)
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
      ...(config.reasoningEffort ? { reasoningEffort: nearest(offered, config.reasoningEffort)?.id ?? '' } : {}),
    } })))
  }
  // Models without a key cannot answer. Keep the current one visible so the choice is never blank.
  const offered = models.filter(item => item.available || (item.id === config.model && item.provider === config.provider))
  const hasMenu = offered.length > 0
  return <>
    <ModelControl model={label} deepSeek={label.startsWith('DeepSeek ')} scope={t("只用于「{name}」", { name: bot.name })}
      modelTarget={hasMenu ? modelId : undefined} onEdit={hasMenu ? undefined : onProviders ?? onMore}
      reasoning={effort ? {
        id: effortId, selected: effort.id, inherited: !own, standard: standard?.name, busy, error: failed === 'effort',
        options: levels.map(item => ({ id: item.id, name: item.name })),
        select: level => save('effort', () => setSessionEffort(level)), reset: () => void save('effort', () => setSessionEffort('')),
      } : undefined} />
    {hasMenu && <Popover id={modelId} side="above" align="end" className="cete_model_menu cete_model_browser"
      label={t("「{name}」使用的模型", { name: bot.name })} onChange={open => { if (!open) setFailed(undefined) }}>
      {() => <ModelList models={offered} selected={config.model ? current : undefined}
        followsDefault={!config.model} preferred={session?.reasoningEffort} agentEffort={config.reasoningEffort}
        fallback={find(inherited?.provider, inherited?.model)} busy={busy} choose={choose}
        settingsLabel={onProviders ? t("管理服务商与模型") : t("更多模型设置")}
        openSettings={() => { closePopover(modelId); (onProviders ?? onMore)() }} failed={failed === 'model'} />}
    </Popover>}
  </>
}

function ModelList({ models, selected, followsDefault, preferred, agentEffort, fallback, busy, failed, choose, settingsLabel, openSettings }: {
  models: AvailableModelInfo[]; selected?: AvailableModelInfo; followsDefault: boolean
  preferred?: string; agentEffort?: string; fallback?: AvailableModelInfo
  busy: boolean; failed: boolean; choose: (item?: AvailableModelInfo) => void
  settingsLabel: string; openSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const providers = new Map(models.map(item => [item.provider, t(item.providerName)]))
  const source = providers.has(filter) ? filter : ''
  const needle = query.trim()
  const shown = models.filter(item => (!source || item.provider === source) && (!needle || matchesModel(item, needle)))
  const groups = Map.groupBy(shown, item => item.provider)
  for (const [id, list] of groups) {
    if (id === 'chatgpt' || id === official) groups.set(id, newestFirst(list, item => item.id))
  }
  const row = (item?: AvailableModelInfo) => {
    const active = item ? item === selected : followsDefault
    const name = item ? modelName(item) : t("跟随默认")
    const reasoning = item?.reasoning
    const levels = reasoning?.efforts ?? []
    const level = nearest(levels, preferred) ?? nearest(levels, agentEffort) ?? nearest(levels, reasoning?.defaultEffort)
    return <button type="button" key={item?.id} className="cete_menu_row cete_model_option" aria-pressed={active}
      aria-label={name} data-scroll-target={active || undefined} title={item?.id === name ? undefined : item?.id}
      disabled={busy || (item && !item.available)} onClick={() => choose(item)}>
      {active ? <Icon name="check" size={16} /> : !item ? <Icon name="layers" size={16} /> : <i />}
      <span>{name}</span>
      {item ? !item.available ? <small>{t("未配置凭据")}</small> : level && <small className="cete_option_effort" title={t("推理强度")}>
        <ReasoningWaves level={level.id} levels={levels.map(option => option.id)} />{level.name}</small>
        : fallback && <small>{modelName(fallback)}</small>}
    </button>
  }
  return <>
    <label className="cete_model_search">
      <Icon name="search" size={16} />
      <input type="search" value={query} aria-label={t("搜索模型")} placeholder={t("搜索模型")} spellCheck={false}
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || busy) return
          const first = Array.from(groups.values()).flat().find(item => item.available)
          if (event.key === 'Enter' && needle && first) { event.preventDefault(); choose(first) }
          if (event.key === 'ArrowDown') {
            const option = event.currentTarget.closest('[popover]')?.querySelector<HTMLButtonElement>('.cete_model_option:enabled')
            if (option) { event.preventDefault(); option.focus() }
          }
        }} />
    </label>
    {providers.size > 1 && <Tabs label={t("服务商")} kind="choice" look="line" value={source} onChange={setFilter}
      items={[{ id: '', label: t("全部") }, ...Array.from(providers, ([id, name]) => ({ id, label: name, title: name }))]} />}
    <div className="cete_model_list" key={source}>
      {followsDefault && !needle && !source && row()}
      {Array.from(groups, ([id, items]) => {
        const name = providers.get(id)!
        return <div className="cete_model_group" key={id} role="group" aria-label={name}>
          <header><ProviderMark id={id} name={name} /><strong title={name}>
            {id === 'chatgpt' && items.some(m => m.available) ? t("ChatGPT 方案") : name}
          </strong>
            {items.some(m => m.available) && <ProviderUsage provider={id} />}
          </header>
          {items.map(row)}
        </div>
      })}
      {!shown.length && <Empty>{t("没有匹配的模型")}</Empty>}
      {!followsDefault && !needle && !source && row()}
    </div>
    <PlanUsage />
    <button type="button" className="cete_menu_row cete_model_settings" disabled={busy} onClick={openSettings}>
      <Icon name="settings" size={15} /><span>{settingsLabel}</span><Icon name="chevronRight" size={13} />
    </button>
    {failed && <Notice tone="error">{t("设置未保存")}</Notice>}
  </>
}
