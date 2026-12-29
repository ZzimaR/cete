import { useMemo, useState, type ReactNode } from 'react'
import { nearestEffort } from '@cete/contracts/reasoning.ts'
import type { AvailableModelInfo, ModelSelection, PublicBotRecord } from '@cete/contracts/types.ts'
import type { BotSavePayload } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'
import { ReasoningWaves } from '../conversation/ReasoningWaves.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'

interface ModelDraftOptions {
  initial?: PublicBotRecord | null
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
}

export function useModelDraft({ initial, models, defaultSelection }: ModelDraftOptions) {
  const initialRouteKey = initial?.modelConfig.provider && initial?.modelConfig.model
    ? `${initial.modelConfig.provider}::${initial.modelConfig.model}`
    : ''
  const [routeKey, setRouteKey] = useState(initialRouteKey)
  const [reasoningEffort, setReasoningEffort] = useState(initial?.modelConfig.reasoningEffort ?? '')
  const [temperature, setTemperature] = useState(
    initial?.modelConfig.temperature !== undefined ? String(initial.modelConfig.temperature) : '',
  )
  const [maxTokens, setMaxTokens] = useState(
    initial?.modelConfig.maxTokens !== undefined ? String(initial.modelConfig.maxTokens) : '',
  )

  const activeModel = useMemo(() => {
    if (routeKey) {
      return models.find(m => `${m.provider}::${m.id}` === routeKey) ?? null
    }
    if (defaultSelection) {
      return models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) ?? null
    }
    return null
  }, [routeKey, models, defaultSelection])

  const effortOptions = activeModel?.reasoning?.efforts ?? []

  const handleSelectRoute = (nextKey: string) => {
    setRouteKey(nextKey)
    if (!reasoningEffort) return
    const nextModel = nextKey
      ? models.find(m => `${m.provider}::${m.id}` === nextKey)
      : (defaultSelection ? models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) : undefined)
    const nextEfforts = nextModel?.reasoning?.efforts ?? []
    setReasoningEffort(nearestEffort(nextEfforts.map(e => e.id), reasoningEffort) ?? '')
  }

  const toModelConfig = (): NonNullable<BotSavePayload['modelConfig']> => {
    const sep = routeKey.indexOf('::')
    const [provider, model] = sep > 0 ? [routeKey.slice(0, sep), routeKey.slice(sep + 2)] : ['', '']
    const tempNum = temperature.trim() !== '' ? Number(temperature) : undefined
    const maxTokNum = maxTokens.trim() !== '' ? Number(maxTokens) : undefined

    return {
      source: 'dsh',
      provider,
      model,
      ...(tempNum !== undefined && Number.isFinite(tempNum) ? { temperature: tempNum } : {}),
      ...(maxTokNum !== undefined && Number.isFinite(maxTokNum) && maxTokNum > 0 ? { maxTokens: maxTokNum } : {}),
      reasoningEffort: effortOptions.some(e => e.id === reasoningEffort) ? reasoningEffort : '',
    }
  }

  return {
    routeKey, handleSelectRoute, temperature, setTemperature, maxTokens, setMaxTokens,
    reasoningEffort, setReasoningEffort, activeModel, effortOptions, hasModels: models.length > 0,
    editedValues: [routeKey, reasoningEffort, temperature, maxTokens],
    toModelConfig,
  }
}

export function ModelFields({ draft, picker }: { draft: ReturnType<typeof useModelDraft>; picker: ReactNode }) {
  const { reasoningEffort, setReasoningEffort, activeModel, effortOptions, hasModels } = draft
  const effortLevels = effortOptions.map(option => option.id)
  const standard = activeModel?.reasoning?.defaultEffort
  return (
    <>
      <div className="cete_field">
        <span className="cete_label">{t("模型")}</span>
        {picker}
      </div>

      {effortOptions.length > 0 ? (
        <div className="cete_field">
          <span className="cete_label cete_label_icon">
            <Icon name="brain" size={12} /> {t("默认推理强度")}
          </span>
          <Tabs kind="choice" label={t("默认推理强度")} value={reasoningEffort} onChange={setReasoningEffort} items={[
            { id: '', label: t("默认") },
            ...effortOptions.map(option => ({ id: option.id, label: option.name, title: option.description,
              lead: <ReasoningWaves level={option.id} levels={effortLevels} /> })),
          ]} />
          <span className="cete_hint">
            {effortOptions.find(option => option.id === reasoningEffort)?.description
              ?? (standard ? t("留空跟随模型默认（当前默认：{name}）。", { name: effortOptions.find(option => option.id === standard)?.name ?? standard })
                : t("控制模型的推理思考深度；更高程度通常更准确但耗时更长。"))}
          </span>
        </div>
      ) : hasModels ? (
        <div className="cete_hint">{t("当前所选模型没有可调节的推理强度。")}</div>
      ) : null}
    </>
  )
}
