import { useId, useState } from 'react'
import { nearestEffort } from '@cete/contracts/reasoning.ts'
import type { AvailableModelInfo, CeteStatusSnapshot, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { ModelControl } from '../conversation/ComposerControls.tsx'
import { modelLabel, modelName } from './modelLabels.ts'
import { ModelBrowser } from './ModelBrowser.tsx'

const nearest = <T extends { id: string }>(levels: readonly T[], wanted?: string) => {
  const id = nearestEffort(levels.map(level => level.id), wanted)
  return levels.find(level => level.id === id)
}

/** Choose the model of one agent, and how the open session uses it, without leaving the conversation. */
export function AgentModelPicker({ bot, session, setSessionEffort, setSessionFast, status, onSaved, onMore, onProviders }: {
  bot: PublicBotRecord
  /** The open session. Its strength wins over the default of the agent. */
  session?: { reasoningEffort?: string; fast?: boolean }
  setSessionEffort: (level: string) => Promise<void>
  setSessionFast: (fast: boolean) => Promise<void>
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
  const fallback = find(inherited?.provider, inherited?.model)
  const current = find(config.provider || inherited?.provider, config.model || inherited?.model)
  const reasoning = current?.reasoning
  // A model without the chosen level uses the nearest one it has, as the request does.
  const levels = reasoning?.efforts ?? []
  const standard = [config.reasoningEffort, !config.model && inherited?.reasoningEffort, reasoning?.defaultEffort]
    .map(level => nearest(levels, level || undefined)).find(Boolean)
  const own = nearest(levels, session?.reasoningEffort)
  const effort = own ?? standard
  const fast = Boolean(session?.fast ?? current?.fastDefault)
  const label = current ? modelName(current) : modelLabel(config.model || inherited?.model || t("Default model"))
  const modelId = useId()
  const effortId = useId()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<'model' | 'effort'>()
  const save = async (kind: 'model' | 'effort', change: () => Promise<void>, stay = false) => {
    if (busy) return false
    setBusy(true)
    setFailed(undefined)
    try {
      await change()
      if (!stay) closePopover(kind === 'model' ? modelId : effortId)
      return true
    } catch {
      setFailed(kind)
      return false
    } finally {
      setBusy(false)
    }
  }
  const saveModel = async (next?: AvailableModelInfo) => {
    const offered = (next ?? fallback)?.reasoning?.efforts ?? []
    onSaved(await ceteApi.saveBot({ id: bot.id, name: bot.name, modelConfig: {
      provider: next?.provider ?? '', model: next?.id ?? '',
      ...(config.reasoningEffort ? { reasoningEffort: nearest(offered, config.reasoningEffort)?.id ?? '' } : {}),
    } }))
  }
  const choose = async (next?: AvailableModelInfo, level?: string) => {
    // A new strength for the model in use leaves the list open and the agent as it is.
    const same = Boolean(level && next === current)
    await save('model', async () => {
      if (!same) await saveModel(next)
      if (level) await setSessionEffort(level)
    }, same)
  }
  // Models without a key cannot answer. Keep the current one visible so the choice is never blank.
  const offered = models.filter(item => item.available || (item.id === config.model && item.provider === config.provider))
  const hasMenu = offered.length > 0
  return <>
    <ModelControl model={label} provider={config.source === 'custom' ? undefined : config.provider || inherited?.provider} scope={t("Only for {name}", { name: bot.name })}
      modelTarget={hasMenu ? modelId : undefined} onEdit={hasMenu ? undefined : onProviders ?? onMore}
      effortId={effortId} busy={busy} failed={failed === 'effort'}
      speed={current?.fast ? { fast, set: fast => void save('effort', () => setSessionFast(fast), true) } : undefined}
      reasoning={effort ? {
        selected: effort.id, inherited: !own, standard: standard?.name,
        options: levels.map(item => ({ id: item.id, name: item.name })),
        select: async level => { await save('effort', () => setSessionEffort(level), true) }, reset: () => void save('effort', () => setSessionEffort(''), true),
      } : undefined} />
    {hasMenu && <Popover id={modelId} side="above" align="end" className="cete_model_menu cete_model_browser"
      label={t("Model for {name}", { name: bot.name })} onChange={open => { if (!open) setFailed(undefined) }}>
      {() => <ModelBrowser models={offered} current={current} followsDefault={!config.model} fallback={fallback}
        fast={fast} failed={failed === 'model'}
        choice={{ busy, choose, levelOf: item => {
          const own = item.reasoning?.efforts ?? []
          return (nearest(own, session?.reasoningEffort) ?? nearest(own, config.reasoningEffort) ?? nearest(own, item.reasoning?.defaultEffort))?.id
        } }}
        settingsLabel={onProviders ? t("Manage providers and models") : t("More model settings")}
        openSettings={() => { closePopover(modelId); (onProviders ?? onMore)() }} />}
    </Popover>}
  </>
}
