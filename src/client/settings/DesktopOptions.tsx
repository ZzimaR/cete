import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { DesktopSettings, SettingsPatch, TestConnectionResult } from '../../shared/desktop.ts'
import {
  isBuiltInProvider,
  isCustomProviderId,
  normalizeProviderBaseUrl,
  official,
  providers,
  resolveProviderInfo,
  validModel,
  type BuiltInProviderId,
  type CustomProvider,
  type CustomProviderId,
  type ProviderId,
} from '../../shared/providers.ts'
import { effortNames, supportedEfforts, type Effort } from '../../shared/reasoning.ts'
import { ModelControl, PickerMenu } from '../workbench/ComposerControls.tsx'
import { Icon } from '../icons.tsx'
import { getLocale, t } from '../i18n.ts'
import { Options, Switch } from './WorkbenchOptions.tsx'

const models: Array<[DesktopSettings['model'], string]> = [
  ['deepseek-flash', 'DeepSeek Flash'], ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
]

function providerName(id: ProviderId, customProviders?: readonly CustomProvider[]) {
  if (id === 'qwen') return t("阿里云百炼（北京）")
  if (id === 'zhipu') return t("智谱 AI")
  if (id === 'siliconflow') return t("硅基流动")
  if (isBuiltInProvider(id)) return providers[id].name
  return customProviders?.find(item => item.id === id)?.name ?? id
}

function useDesktopSettings() {
  const [settings, setSettings] = useState<DesktopSettings>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    const bridge = window.ceteDesktop
    if (!bridge) return
    let pending = true
    const off = bridge.onSettings(value => {
      pending = false
      setSettings(value)
      setError(false)
    })
    void bridge.getSettings().then(value => {
      if (pending) setSettings(value)
    }).catch(() => { if (pending) setError(true) })
    return () => { pending = false; off() }
  }, [])
  const save = async (patch: SettingsPatch) => {
    if (busy || !window.ceteDesktop) return false
    setBusy(true)
    setError(false)
    try {
      setSettings(await window.ceteDesktop.saveSettings({ expectedProvider: settings?.provider, ...patch }))
      return true
    } catch {
      // Never echo native exception text or credentials in the UI.
      setError(true)
      return false
    } finally { setBusy(false) }
  }
  return { settings, busy, save, error }
}

/** Only offer model changes when the agent follows the desktop defaults. */
export function DesktopModelPicker({ onConfigure }: { onConfigure: () => void }) {
  const { settings, save, error, busy } = useDesktopSettings()
  const modelId = useId()
  const effortId = useId()
  if (!settings) return error ? <span role="alert" className="cete_hint">{t("无法读取桌面设置。")}</span> : null
  const deepSeek = settings.provider === official
  const levels = supportedEfforts(settings.provider, settings.model)
  const effort = settings.reasoningEffort
  const model = models.find(([value]) => deepSeek && value === settings.model)?.[1] ?? settings.model
  const cachedModels = settings.providerModels?.[settings.provider] ?? []
  const menuModels: Array<[string, string]> = deepSeek
    ? models
    : [...new Set([settings.model, ...cachedModels])].slice(0, 30).map(id => [id, id])
  const hasMenu = deepSeek || menuModels.length > 1
  const choose = async (id: string, patch: SettingsPatch) => {
    if (await save(patch)) document.getElementById(id)?.hidePopover()
  }
  const configure = () => {
    document.getElementById(modelId)?.hidePopover()
    onConfigure()
  }
  const shortName = (value: Effort) => value === 'off' ? t("不推理")
    : value === 'max' && getLocale() === 'en' ? t("最高档") : t(effortNames[value])
  const failure = error && <div role="alert">{t("设置未保存")}</div>
  return <>
    <ModelControl model={model} deepSeek={deepSeek} scope={t("桌面默认值，适用于后续请求")}
      modelTarget={hasMenu ? modelId : undefined} onEdit={hasMenu ? undefined : configure}
      reasoning={levels.length ? {
        id: effortId, selected: effort, busy, error,
        options: levels.map(value => ({ id: value, name: t(effortNames[value]), short: shortName(value) })),
        select: value => choose(effortId, { reasoningEffort: value }),
      } : undefined} />
    {hasMenu && <PickerMenu id={modelId} label={deepSeek ? t("桌面默认模型") : providerName(settings.provider, settings.customProviders)}>
      {menuModels.map(([value, name]) =>
        <button type="button" key={value} aria-pressed={settings.model === value} disabled={busy}
          onClick={() => void choose(modelId, { model: value })}>
          <span>{name}</span>{settings.model === value && <Icon name="check" size={15} />}
        </button>)}
      <button type="button" className="cete_model_settings" disabled={busy} onClick={configure}>
        <Icon name="settings" size={15} /><span>{t("模型与连接")}</span><Icon name="chevronRight" size={13} />
      </button>
      {failure}
    </PickerMenu>}
  </>
}

interface CustomDraft {
  id?: CustomProviderId
  name: string
  baseUrl: string
  apiKey: string
  model: string
  models: string[]
  testStatus?: TestConnectionResult['status']
  testNote?: string
}

function emptyCustomDraft(): CustomDraft {
  return { name: '', baseUrl: '', apiKey: '', model: '', models: [] }
}

export function DesktopOptions({ section }: { section: 'provider' | 'desktop' }) {
  const { settings, save, error, busy } = useDesktopSettings()
  const [candidate, choose] = useState<ProviderId>()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(false)
  const [deletingCustom, setDeletingCustom] = useState<CustomProviderId | null>(null)
  const [listed, setListed] = useState<string[]>([])
  const [modelFilter, setModelFilter] = useState('')
  const [customForm, setCustomForm] = useState<CustomDraft | null>(null)
  const [customTesting, setCustomTesting] = useState(false)
  const [workspaceDraft, setWorkspaceDraft] = useState<string | null>(null)
  const modelInput = useRef<HTMLInputElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  const bridge = window.ceteDesktop

  const activeListed = useMemo(() => {
    if (!settings) return []
    const cached = settings.providerModels?.[settings.provider] ?? []
    return listed.length > 0 ? listed : cached
  }, [listed, settings])

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase()
    if (!q) return activeListed
    return activeListed.filter(id => id.toLowerCase().includes(q))
  }, [activeListed, modelFilter])

  if (!bridge) return null
  if (!settings) return <div className="cete_hint" role="status">{error ? t("无法读取桌面设置。") : t("正在读取…")}</div>

  const customProviders = settings.customProviders ?? []
  const viewedId: ProviderId = candidate && (isBuiltInProvider(candidate) || customProviders.some(p => p.id === candidate))
    ? candidate
    : settings.provider
  const viewedInfo = resolveProviderInfo(viewedId, customProviders)
  const viewedCustom = isCustomProviderId(viewedId) ? customProviders.find(p => p.id === viewedId) : undefined
  const activeIsCustom = isCustomProviderId(settings.provider)
  const current = providerName(settings.provider, customProviders)
  const levels = supportedEfforts(settings.provider, settings.model)
  const switching = viewedId !== settings.provider
  const disabled = busy || pending || customTesting

  const pickFolder = async () => {
    setPending(true)
    setNotice('')
    try {
      const folder = await bridge.chooseFolder()
      if (folder && await save({ defaultWorkspace: folder })) {
        setWorkspaceDraft(null)
        setNotice(t("已保存默认目录"))
      }
    } catch { setNotice(t("无法选择工作目录。")) }
    finally { setPending(false) }
  }
  const saveWorkspacePath = async (raw: string) => {
    const next = raw.trim()
    setNotice('')
    if (next === settings.defaultWorkspace) {
      setWorkspaceDraft(null)
      return
    }
    if (await save({ defaultWorkspace: next })) {
      setWorkspaceDraft(null)
      setNotice(next ? t("已保存默认目录") : t("已重置默认目录"))
    } else {
      setNotice(t("请输入有效的本地目录路径。"))
    }
  }
  const test = async () => {
    setNotice('')
    setPending(true)
    try {
      const result = await bridge.testConnection()
      const fetched = result.models ?? []
      setListed(fetched)
      if (fetched.length > 0) {
        await save({ models: fetched, expectedProvider: settings.provider })
      }
      setNotice(result.status === 'listed'
        ? t("连接成功，获取到 {count} 个模型", { count: fetched.length })
        : result.status === 'unlisted'
          ? t("已连接（{count} 个可用模型），列表中没有当前模型，请在下方选择或核对模型 ID。", { count: fetched.length })
          : result.status === 'unsupported'
            ? t("此接口未提供模型列表，无法验证连接。可手动填写模型 ID。")
            : t("连接失败，请检查接口地址、密钥和网络。"))
    } catch { setNotice(t("连接失败，请检查接口地址、密钥和网络。")) }
    finally { setPending(false) }
  }
  const saveKey = async (clear: boolean) => {
    const input = keyInput.current
    if (!input) return
    const apiKey = clear ? '' : input.value.trim()
    if (!clear && !apiKey) { input.focus(); return }
    setNotice('')
    if (await save({ apiKey, expectedProvider: settings.provider })) {
      input.value = ''
      setListed([])
      setRemoving(false)
      setNotice(clear ? t("已移除本地密钥") : t("已更新密钥"))
    }
  }

  const openAddCustom = () => {
    setCustomForm(emptyCustomDraft())
    setDeletingCustom(null)
    setNotice('')
  }
  const openEditCustom = (item: CustomProvider) => {
    setCustomForm({
      id: item.id,
      name: item.name,
      baseUrl: item.baseUrl,
      apiKey: '',
      model: item.model,
      models: settings.providerModels?.[item.id] ?? [],
    })
    setDeletingCustom(null)
    setNotice('')
  }
  const testCustomDraft = async () => {
    if (!customForm) return
    const normalized = normalizeProviderBaseUrl(customForm.baseUrl)
    if (!normalized) {
      setCustomForm(prev => prev ? { ...prev, testStatus: 'failed', testNote: t("请输入有效的 http(s) 接口地址，例如 https://api.example.com/v1") } : prev)
      return
    }
    setCustomTesting(true)
    setCustomForm(prev => prev ? { ...prev, testNote: '' } : prev)
    try {
      const result = await bridge.testConnection({
        provider: customForm.id,
        baseUrl: normalized,
        apiKey: customForm.apiKey.trim() || undefined,
        model: customForm.model.trim() || undefined,
      })
      const fetched = result.models ?? []
      setCustomForm(prev => {
        if (!prev) return prev
        const nextModel = prev.model.trim() || fetched[0] || ''
        const note = result.status === 'listed'
          ? t("连接成功，获取到 {count} 个模型", { count: fetched.length })
          : result.status === 'unlisted'
            ? (fetched.length > 0
              ? t("连接成功，获取到 {count} 个模型，点击下方模型可快速填入", { count: fetched.length })
              : t("连接成功，未返回可用模型 ID，请手动填写。"))
            : result.status === 'unsupported'
              ? t("此接口未提供 /models 列表，请手动填写模型 ID。")
              : t("连接失败，请检查 Base URL、API Key 与网络。")
        return { ...prev, model: nextModel, models: fetched, testStatus: result.status, testNote: note }
      })
    } catch {
      setCustomForm(prev => prev ? { ...prev, testStatus: 'failed', testNote: t("连接失败，请检查 Base URL、API Key 与网络。") } : prev)
    } finally {
      setCustomTesting(false)
    }
  }
  const submitCustomDraft = async (activate: boolean) => {
    if (!customForm) return
    const name = customForm.name.trim()
    const baseUrl = normalizeProviderBaseUrl(customForm.baseUrl)
    const model = customForm.model.trim()
    if (!name) { setCustomForm(prev => prev ? { ...prev, testNote: t("请填写服务商名称。") } : prev); return }
    if (!baseUrl) { setCustomForm(prev => prev ? { ...prev, testNote: t("请输入有效的 http(s) 接口地址，例如 https://api.example.com/v1") } : prev); return }
    if (!validModel(customForm.id ?? 'custom:check', model)) {
      setCustomForm(prev => prev ? { ...prev, testNote: t("请检查模型 ID") } : prev)
      return
    }
    const ok = await save({
      upsertCustomProvider: {
        ...(customForm.id ? { id: customForm.id } : {}),
        name,
        baseUrl,
        model,
        ...(customForm.models.length > 0 ? { models: customForm.models } : {}),
        ...(customForm.apiKey.trim() ? { apiKey: customForm.apiKey.trim() } : {}),
      },
      activateCustomProvider: activate,
    })
    if (ok) {
      setCustomForm(null)
      choose(undefined)
      setListed([])
      setNotice(activate ? t("已保存并启用自定义服务商") : t("已保存自定义服务商"))
    }
  }
  const confirmDeleteCustom = async (id: CustomProviderId) => {
    setNotice('')
    if (await save({ deleteCustomProvider: id })) {
      setDeletingCustom(null)
      if (candidate === id) choose(undefined)
      setListed([])
      setNotice(t("已删除自定义服务商"))
    }
  }

  const source = {
    environment: t("当前使用环境变量中的密钥。"),
    session: t("密钥仅保留到退出应用。"),
    system: t("密钥已由系统安全存储保护。"),
    none: activeIsCustom
      ? t("尚未设置密钥（本地 Ollama / LM Studio 等免鉴权接口可直接留空）。")
      : t("尚未设置密钥。"),
  }
  const builtInIds = Object.keys(providers) as BuiltInProviderId[]
  const allProviderIds: ProviderId[] = [...builtInIds, ...customProviders.map(item => item.id)]

  return <>
    {error && <div className="cete_modal_error" role="alert">{t("未能更新桌面设置。请检查输入后重试。")}</div>}
    {section === 'provider' ? <>
      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div className="cete_card_title">{t("模型服务商")}</div>
          {!customForm && (
            <button type="button" className="cete_btn" disabled={disabled} onClick={openAddCustom}>
              <Icon name="plus" size={14} />{t("添加自定义服务商")}
            </button>
          )}
        </div>

        <div className="cete_provider_grid" role="radiogroup" aria-label={t("模型服务商")}>
          {allProviderIds.map(id => {
            const isActive = id === settings.provider
            const isViewed = id === viewedId && !customForm
            const isCustom = isCustomProviderId(id)
            const configured = Boolean(settings.configuredProviders?.[id]) || isCustom
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={isViewed}
                className="cete_provider_chip"
                data-active={isActive}
                data-viewed={isViewed}
                disabled={disabled}
                onClick={() => {
                  setCustomForm(null)
                  setDeletingCustom(null)
                  choose(id === settings.provider ? undefined : id)
                  setListed([])
                  setNotice('')
                  setRemoving(false)
                }}
              >
                <span className="cete_provider_dot" data-ready={configured} />
                <span className="cete_provider_chip_name">{providerName(id, customProviders)}</span>
                {isCustom && <span className="cete_provider_badge">{t("自定义")}</span>}
                {isActive && <Icon name="check" size={13} className="cete_provider_check" />}
              </button>
            )
          })}
        </div>

        {customForm ? (
          <div className="cete_custom_provider_form">
            <div className="cete_cfg_head">
              <strong className="cete_custom_provider_title">
                {customForm.id ? t("编辑自定义服务商") : t("添加自定义 OpenAI 兼容服务商")}
              </strong>
              <button type="button" className="cete_icon_btn" aria-label={t("取消")} onClick={() => setCustomForm(null)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            <div className="cete_custom_provider_fields">
              <label className="cete_field">
                <span className="cete_label">{t("服务商名称")}</span>
                <input
                  className="cete_input"
                  value={customForm.name}
                  maxLength={60}
                  disabled={disabled}
                  placeholder={t("例如 Ollama、OneAPI、公司内网模型")}
                  onChange={e => setCustomForm(prev => prev ? { ...prev, name: e.target.value } : prev)}
                />
              </label>
              <label className="cete_field">
                <span className="cete_label">Base URL</span>
                <input
                  className="cete_input"
                  spellCheck={false}
                  value={customForm.baseUrl}
                  disabled={disabled}
                  placeholder="https://api.example.com/v1"
                  onChange={e => setCustomForm(prev => prev ? { ...prev, baseUrl: e.target.value } : prev)}
                />
              </label>
              <label className="cete_field">
                <span className="cete_label">{t("API Key（本地免鉴权接口可留空）")}</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  className="cete_input"
                  value={customForm.apiKey}
                  disabled={disabled}
                  placeholder={customForm.id && settings.configuredProviders?.[customForm.id]
                    ? t("已保存密钥，留空保持不变（修改地址需重新填写）")
                    : "sk-..."}
                  onChange={e => setCustomForm(prev => prev ? { ...prev, apiKey: e.target.value } : prev)}
                />
              </label>
              <label className="cete_field">
                <span className="cete_label">{t("默认模型 ID")}</span>
                <input
                  className="cete_input"
                  spellCheck={false}
                  maxLength={128}
                  value={customForm.model}
                  disabled={disabled}
                  placeholder="qwen2.5:14b / gpt-4.1-mini"
                  onChange={e => setCustomForm(prev => prev ? { ...prev, model: e.target.value } : prev)}
                />
              </label>
            </div>
            <div className="cete_workspace_actions">
              <button type="button" className="cete_btn" disabled={disabled || !customForm.baseUrl.trim()} onClick={() => void testCustomDraft()}>
                {customTesting ? t("正在测试…") : t("测试连接并获取模型")}
              </button>
              <button type="button" className="cete_btn cete_btn_primary" disabled={disabled} onClick={() => void submitCustomDraft(true)}>
                {t("保存并启用")}
              </button>
              {!customForm.id && (
                <button type="button" className="cete_btn" disabled={disabled} onClick={() => void submitCustomDraft(false)}>
                  {t("仅保存")}
                </button>
              )}
              <button type="button" className="cete_btn" disabled={disabled} onClick={() => setCustomForm(null)}>
                {t("取消")}
              </button>
            </div>
            {customForm.testNote && (
              <div className="cete_hint" role="status" data-status={customForm.testStatus}>{customForm.testNote}</div>
            )}
            {customForm.models.length > 0 && (
              <div className="cete_fetched_models">
                <div className="cete_hint">{t("点击模型填入默认模型 ID（共 {count} 个）：", { count: customForm.models.length })}</div>
                <div className="cete_model_chips">
                  {customForm.models.slice(0, 24).map(id => (
                    <button
                      key={id}
                      type="button"
                      className="cete_model_chip"
                      data-active={customForm.model === id}
                      onClick={() => setCustomForm(prev => prev ? { ...prev, model: id } : prev)}
                    >
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="cete_provider_endpoint_row">
              <code className="cete_endpoint_url">{viewedInfo?.url}</code>
              {viewedCustom && (
                <div className="cete_provider_inline_acts">
                  <button type="button" className="cete_btn" disabled={disabled} onClick={() => openEditCustom(viewedCustom)}>
                    <Icon name="edit" size={13} />{t("编辑")}
                  </button>
                  {deletingCustom === viewedCustom.id ? (
                    <>
                      <button type="button" className="cete_btn cete_btn_danger" disabled={disabled}
                        onClick={() => void confirmDeleteCustom(viewedCustom.id)}>{t("确认删除")}</button>
                      <button type="button" className="cete_btn" disabled={disabled}
                        onClick={() => setDeletingCustom(null)}>{t("取消")}</button>
                    </>
                  ) : (
                    <button type="button" className="cete_btn" disabled={disabled} onClick={() => setDeletingCustom(viewedCustom.id)}>
                      <Icon name="trash" size={13} />{t("删除")}
                    </button>
                  )}
                </div>
              )}
            </div>

            {switching ? (
              <>
                <div className="cete_hint">{t("切换后，使用默认模型的对话、定时任务和后台请求会将上下文发送给新服务商。密钥分别保存。")}</div>
                <div className="cete_workspace_actions">
                  <button type="button" className="cete_btn cete_btn_primary" disabled={disabled}
                    onClick={async () => { if (await save({ provider: viewedId })) choose(undefined) }}>{t("切换服务商")}</button>
                  <button type="button" className="cete_btn" onClick={() => choose(undefined)} disabled={disabled}>{t("取消")}</button>
                </div>
              </>
            ) : (
              <>
                <div className="cete_hint">{source[settings.credentialStorage]}</div>
                <form className="cete_key_setup" onSubmit={event => { event.preventDefault(); void saveKey(false) }}>
                  <input type="password" autoComplete="new-password" spellCheck={false} className="cete_input" required
                    ref={keyInput} disabled={disabled} aria-label={current + " API Key"}
                    placeholder={settings.hasKey ? t("输入新密钥以替换") : current + " API Key"} />
                  <button type="submit" className="cete_btn cete_btn_primary" disabled={disabled}>{t("保存密钥")}</button>
                </form>
                <div className="cete_workspace_actions">
                  <button type="button" className="cete_btn" disabled={disabled || (!activeIsCustom && !settings.hasKey)} onClick={() => void test()}>
                    {pending ? t("正在测试…") : t("测试连接并获取模型")}
                  </button>
                  {settings.hasKey && settings.credentialStorage !== 'environment' && (
                    removing ? <>
                      <button type="button" className="cete_btn cete_btn_danger" disabled={disabled} onClick={() => void saveKey(true)}>{t("确认移除密钥")}</button>
                      <button type="button" className="cete_btn" disabled={disabled} onClick={() => setRemoving(false)}>{t("取消")}</button>
                    </> : <button type="button" className="cete_btn" disabled={disabled} onClick={() => setRemoving(true)}>{t("移除密钥")}</button>
                  )}
                </div>
                <div className="cete_hint">{t("测试只使用当前服务商的密钥查询模型列表。")}</div>
                {notice && <span role="status" className="cete_hint">{notice}</span>}
              </>
            )}
          </>
        )}
      </div>

      {!switching && !customForm && <div className="cete_cfg_card">
        <div className="cete_card_title">{levels.length ? t("模型与推理") : t("模型 ID")}</div>
        {settings.provider === official ? <>
          <Options label={t("桌面默认模型")} value={settings.model} options={models} disabled={disabled}
            onChange={model => void save({ model })} />
        </> : <>
          {activeListed.length > 0 && (
            <div className="cete_fetched_models">
              {activeListed.length > 10 && (
                <input
                  className="cete_input"
                  value={modelFilter}
                  placeholder={t("筛选已获取的 {count} 个模型…", { count: activeListed.length })}
                  onChange={e => setModelFilter(e.target.value)}
                />
              )}
              <div className="cete_model_chips">
                {filteredModels.slice(0, 30).map(id => (
                  <button
                    key={id}
                    type="button"
                    className="cete_model_chip"
                    data-active={settings.model === id}
                    disabled={disabled}
                    onClick={() => {
                      if (modelInput.current) modelInput.current.value = id
                      setNotice('')
                      void save({ model: id, expectedProvider: settings.provider }).then(ok => { if (ok) setNotice(t("已切换模型")) })
                    }}
                  >
                    {id}
                  </button>
                ))}
              </div>
            </div>
          )}
          <form className="cete_key_setup" key={settings.provider + settings.model} onSubmit={event => {
            event.preventDefault()
            const model = String(new FormData(event.currentTarget).get('model')).trim()
            if (validModel(settings.provider, model)) {
              setNotice('')
              void save({ model, expectedProvider: settings.provider }).then(ok => { if (ok) setNotice(t("已保存模型")) })
            } else setNotice(t("请检查模型 ID"))
          }}>
            <input ref={modelInput} className="cete_input" aria-label={t("模型 ID")} name="model" required maxLength={128}
              spellCheck={false} defaultValue={settings.model} disabled={disabled} />
            <button type="submit" className="cete_btn" disabled={disabled}>{t("保存模型")}</button>
          </form>
        </>}
        {levels.length > 0 && <>
          <Options<Effort> label={t("推理强度")} value={settings.reasoningEffort} disabled={disabled}
            options={levels.map(id => [id, t(effortNames[id])])} onChange={reasoningEffort => void save({ reasoningEffort })} />
          <div className="cete_hint">{t("仅影响采用默认模型的后续请求。更强的推理可能增加用量与耗时。")}</div>
        </>}
      </div>}
    </> : <>
      <div className="cete_cfg_card">
        <div className="cete_card_title">{t("工作目录与工具")}</div>
        <div className="cete_hint">{t("默认目录仅用于新建的角色和频道，已有工作区不受影响。")}</div>
        <form className="cete_key_setup" onSubmit={event => {
          event.preventDefault()
          void saveWorkspacePath(workspaceDraft ?? settings.defaultWorkspace)
        }}>
          <input
            className="cete_input"
            aria-label={t("默认工作目录")}
            spellCheck={false}
            disabled={disabled}
            value={workspaceDraft ?? settings.defaultWorkspace}
            onChange={e => { setWorkspaceDraft(e.target.value); setNotice('') }}
            placeholder={t("输入绝对路径或点击右侧选择目录")}
          />
          {workspaceDraft !== null && workspaceDraft.trim() !== settings.defaultWorkspace && (
            <button type="submit" className="cete_btn cete_btn_primary" disabled={disabled}>{t("保存")}</button>
          )}
          <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pickFolder()}><Icon name="folder" size={14} />{t("选择目录")}</button>
          {(settings.defaultWorkspace || workspaceDraft) && <button type="button" className="cete_btn" disabled={disabled}
            onClick={() => { setWorkspaceDraft(null); void saveWorkspacePath('') }}>{t("重置")}</button>}
        </form>
        {notice && <span role="status" className="cete_hint">{notice}</span>}
        <Options label={t("每轮最大工具步数")} value={settings.maxToolSteps} disabled={disabled}
          options={Array.from({ length: 32 }, (_, index) => [index + 1, String(index + 1)])}
          onChange={maxToolSteps => void save({ maxToolSteps })} />
      </div>
      <div className="cete_cfg_card">
        <div className="cete_card_title">{t("窗口与通知")}</div>
        <Switch label={t("开机时启动 Cete")} value={settings.startAtLogin} disabled={disabled} onChange={startAtLogin => void save({ startAtLogin })} />
        <Switch label={t("关闭窗口时最小化到托盘")} value={settings.closeToTray} disabled={disabled} onChange={closeToTray => void save({ closeToTray })} />
        <Switch label={t("桌面通知")} value={settings.notifications} disabled={disabled} onChange={notifications => void save({ notifications })} />
      </div>
    </>}
  </>
}
