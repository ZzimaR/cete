import { useMemo, useState, type ReactNode } from 'react'
import { effortNames } from '@cete/contracts/reasoning.ts'
import type { AvailableModelInfo, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi, type BotSavePayload } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { localize, t } from '../../i18n/index.ts'
import { ReasoningWaves } from '../conversation/ReasoningWaves.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'

const CUSTOM_EFFORTS = localize([
  { id: 'low', name: effortNames.low, description: t("轻量思考，响应更快") },
  { id: 'medium', name: effortNames.medium, description: '平衡思考深度与速度' },
  { id: 'high', name: effortNames.high, description: '深度推理，适合复杂问题' },
] as const)

interface ModelDraftOptions {
  desktop: boolean
  initial?: PublicBotRecord | null
  models: AvailableModelInfo[]
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
}

export function useModelDraft({ desktop, initial, models, defaultSelection }: ModelDraftOptions) {
  const [modelSource, setModelSource] = useState<'dsh' | 'custom'>(desktop ? 'dsh' : initial?.modelConfig.source ?? 'dsh')
  const initialRouteKey = initial?.modelConfig.provider && initial?.modelConfig.model
    ? `${initial.modelConfig.provider}::${initial.modelConfig.model}`
    : ''
  const [dshRouteKey, setDshRouteKey] = useState(initialRouteKey)
  const [reasoningEffort, setReasoningEffort] = useState(initial?.modelConfig.reasoningEffort ?? '')
  const [customBaseUrl, setCustomBaseUrl] = useState(initial?.modelConfig.baseUrl ?? '')
  const [customModel, setCustomModel] = useState(initial?.modelConfig.model ?? '')
  const [customApiKeyEnv, setCustomApiKeyEnv] = useState(initial?.modelConfig.apiKeyEnv ?? '')
  const [customApiKey, setCustomApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [customTesting, setCustomTesting] = useState(false)
  const [customModels, setCustomModels] = useState<string[]>([])
  const [customTestNotice, setCustomTestNotice] = useState('')
  const [temperature, setTemperature] = useState(
    initial?.modelConfig.temperature !== undefined ? String(initial.modelConfig.temperature) : '',
  )
  const [maxTokens, setMaxTokens] = useState(
    initial?.modelConfig.maxTokens !== undefined ? String(initial.modelConfig.maxTokens) : '',
  )

  const activeDshModel = useMemo(() => {
    if (dshRouteKey) {
      return models.find(m => `${m.provider}::${m.id}` === dshRouteKey) ?? null
    }
    if (defaultSelection) {
      return models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) ?? null
    }
    return null
  }, [dshRouteKey, models, defaultSelection])

  const effortOptions = modelSource === 'dsh'
    ? (activeDshModel?.reasoning?.efforts ?? [])
    : CUSTOM_EFFORTS

  const handleSelectDshRoute = (nextKey: string) => {
    setDshRouteKey(nextKey)
    if (!reasoningEffort) return
    const nextModel = nextKey
      ? models.find(m => `${m.provider}::${m.id}` === nextKey)
      : (defaultSelection ? models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) : undefined)
    const nextEfforts = nextModel?.reasoning?.efforts ?? []
    if (!nextEfforts.some(e => e.id === reasoningEffort)) {
      setReasoningEffort('')
    }
  }

  const testCustomModel = async () => {
    setCustomTesting(true)
    setCustomTestNotice('')
    try {
      const res = await ceteApi.testCustomModel({
        botId: initial?.id,
        baseUrl: customBaseUrl.trim(),
        apiKey: customApiKey.trim() || undefined,
        apiKeyEnv: customApiKeyEnv.trim() || undefined,
        model: customModel.trim() || undefined,
      })
      const list = res.models ?? []
      setCustomModels(list)
      if (!customModel.trim() && list[0]) setCustomModel(list[0])
      setCustomTestNotice(
        res.status === 'listed'
          ? t("连接成功，获取到 {count} 个模型", { count: list.length })
          : res.status === 'unlisted'
            ? t("已连接，获取到 {count} 个模型，可点击下方填入 Model ID。", { count: list.length })
            : t("此接口未提供 /models 列表，请手动填写模型 ID。"),
      )
    } catch (err) {
      setCustomModels([])
      setCustomTestNotice(err instanceof Error ? err.message : t("连接失败，请检查 Base URL、API Key 与网络。"))
    } finally {
      setCustomTesting(false)
    }
  }

  const toModelConfig = (): NonNullable<BotSavePayload['modelConfig']> => {
    let provider = ''
    let model = ''
    if (modelSource === 'dsh' && dshRouteKey) {
      const sep = dshRouteKey.indexOf('::')
      if (sep > 0) {
        provider = dshRouteKey.slice(0, sep)
        model = dshRouteKey.slice(sep + 2)
      }
    } else if (modelSource === 'custom') {
      model = customModel.trim()
    }

    const tempNum = temperature.trim() !== '' ? Number(temperature) : undefined
    const maxTokNum = maxTokens.trim() !== '' ? Number(maxTokens) : undefined

    return {
      source: modelSource,
      provider,
      model,
      ...(modelSource === 'custom' ? {
        baseUrl: customBaseUrl.trim(),
        apiKeyEnv: customApiKeyEnv.trim(),
        ...(customApiKey.trim() ? { apiKey: customApiKey.trim() } : {}),
        ...(clearApiKey ? { clearApiKey: true } : {}),
      } : {}),
      ...(tempNum !== undefined && Number.isFinite(tempNum) ? { temperature: tempNum } : {}),
      ...(maxTokNum !== undefined && Number.isFinite(maxTokNum) && maxTokNum > 0 ? { maxTokens: maxTokNum } : {}),
      reasoningEffort: effortOptions.some(e => e.id === reasoningEffort) ? reasoningEffort : '',
    }
  }

  return {
    modelSource, setModelSource, dshRouteKey, handleSelectDshRoute, temperature, setTemperature, maxTokens, setMaxTokens,
    customBaseUrl, setCustomBaseUrl, customModel, setCustomModel, customApiKeyEnv, setCustomApiKeyEnv,
    customApiKey, setCustomApiKey, clearApiKey, setClearApiKey, customModels, customTesting, customTestNotice, testCustomModel,
    reasoningEffort, setReasoningEffort, activeDshModel, effortOptions, hasApiKey: initial?.modelConfig.hasApiKey,
    hasModels: models.length > 0,
    customEndpointIncomplete: modelSource === 'custom' && (!customBaseUrl.trim() || !customModel.trim()),
    editedValues: [modelSource, dshRouteKey, reasoningEffort, customBaseUrl, customModel,
      customApiKeyEnv, customApiKey, clearApiKey, temperature, maxTokens],
    toModelConfig,
  }
}

export function ModelFields({ draft, dshPicker }: { draft: ReturnType<typeof useModelDraft>; dshPicker: ReactNode }) {
  const { modelSource, customBaseUrl, setCustomBaseUrl, customModel, setCustomModel, customApiKeyEnv, setCustomApiKeyEnv,
    customApiKey, setCustomApiKey, clearApiKey, setClearApiKey, customModels, customTesting, customTestNotice, testCustomModel,
    reasoningEffort, setReasoningEffort, activeDshModel, effortOptions, hasApiKey, hasModels } = draft
  const effortLevels = effortOptions.map(option => option.id)
  return (
    <>
      {modelSource === 'dsh' ? (
        <div className="cete_field">
          <span className="cete_label">{t("模型")}</span>
          {dshPicker}
        </div>
      ) : (
        <>
          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">Base URL</span>
              <input className="cete_input" value={customBaseUrl} onChange={e => setCustomBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
            </label>
            <label className="cete_field">
              <span className="cete_label">Model ID</span>
              <input className="cete_input" value={customModel} onChange={e => setCustomModel(e.target.value)} placeholder="deepseek-chat" />
            </label>
          </div>
          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">{t("宿主授权的 API Key 环境变量")}</span>
              <input className="cete_input" value={customApiKeyEnv} onChange={e => setCustomApiKeyEnv(e.target.value)} placeholder="OPENAI_API_KEY" />
            </label>
            <label className="cete_field">
              <span className="cete_label">{t("或直接填写 Key")}{hasApiKey ? t("（服务地址不变时可留空）") : ''}</span>
              <input
                type="password"
                className="cete_input"
                value={customApiKey}
                onChange={e => { setCustomApiKey(e.target.value); setClearApiKey(false) }}
                placeholder="sk-..."
                autoComplete="new-password"
              />
            </label>
          </div>
          {hasApiKey ? (
            <label className="cete_member_row">
              <input type="checkbox" checked={clearApiKey} onChange={e => setClearApiKey(e.target.checked)} />
              <span>{t("清除已保存的本地 API Key")}</span>
            </label>
          ) : null}
          <div className="cete_workspace_actions">
            <button
              type="button"
              className="cete_btn"
              disabled={customTesting || !customBaseUrl.trim()}
              onClick={() => void testCustomModel()}
            >
              {customTesting ? t("正在测试…") : t("测试连接并获取模型")}
            </button>
          </div>
          {customTestNotice ? <div className="cete_hint" role="status">{customTestNotice}</div> : null}
          {customModels.length > 0 ? (
            <div className="cete_model_chips">
              {customModels.slice(0, 24).map(id => (
                <button
                  key={id}
                  type="button"
                  className="cete_model_chip"
                  data-active={customModel === id}
                  onClick={() => setCustomModel(id)}
                >
                  {id}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}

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
            {(() => {
              const picked = effortOptions.find(e => e.id === reasoningEffort)
              if (picked?.description) return picked.description
              if (modelSource === 'dsh' && activeDshModel?.reasoning?.defaultEffort) {
                const defName = effortOptions.find(e => e.id === activeDshModel.reasoning?.defaultEffort)?.name ?? activeDshModel.reasoning.defaultEffort
                return t("留空跟随模型默认（当前默认：{name}）。", { name: defName })
              }
              return modelSource === 'custom'
                ? t("通过 OpenAI 兼容参数 reasoning_effort 传递，默认不传。")
                : t("控制模型的推理思考深度；更高程度通常更准确但耗时更长。")
            })()}
          </span>
        </div>
      ) : modelSource === 'dsh' && hasModels ? (
        <div className="cete_hint">{t("当前所选模型没有可调节的推理强度。")}</div>
      ) : null}
    </>
  )
}
