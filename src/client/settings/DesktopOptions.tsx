import { useId, useMemo, useRef, useState } from 'react'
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
import { keyProblem, providerName, testNote } from './connection.ts'
import { Choice, SettingGroup, SettingRow, TextSetting, Toggle, useReported } from './rows.tsx'
import { useDesktopSettings, type DesktopState } from './useDesktopSettings.ts'

const models: Array<[DesktopSettings['model'], string]> = [
  ['deepseek-flash', 'DeepSeek Flash'], ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
]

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

export function DesktopModels({ desktop }: { desktop: DesktopState }) {
  const { settings, busy, clearError } = desktop
  const report = useReported()
  const save = (patch: SettingsPatch) => report(desktop.save(patch))
  const error = desktop.error
  const [candidate, choose] = useState<ProviderId>()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(false)
  const [deletingCustom, setDeletingCustom] = useState<CustomProviderId | null>(null)
  const [listed, setListed] = useState<string[]>([])
  const [modelFilter, setModelFilter] = useState('')
  const [customForm, setCustomForm] = useState<CustomDraft | null>(null)
  const [customTesting, setCustomTesting] = useState(false)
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
      setNotice(testNote(result))
    } catch { setNotice(t("连接失败，请检查接口地址、密钥和网络。")) }
    finally { setPending(false) }
  }
  const saveKey = async (clear: boolean) => {
    const input = keyInput.current
    if (!input) return
    const apiKey = clear ? '' : input.value.trim()
    if (!clear && !apiKey) { input.focus(); return }
    const problem = keyProblem(settings.provider, apiKey)
    setNotice(problem)
    if (problem) { input.focus(); return }
    if (await save({ apiKey, expectedProvider: settings.provider })) {
      input.value = ''
      setListed([])
      setRemoving(false)
      setNotice(clear ? t("已移除本地密钥") : t("已更新密钥"))
      if (!clear) await test()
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
              : result.status === 'rejected' ? testNote(result) : t("连接失败，请检查 Base URL、API Key 与网络。")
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
    <SettingGroup title={t("模型服务商")} note={t("密钥按服务商分别保存。绿点表示已设置。")} action={!customForm && (
      <button type="button" className="cete_btn cete_btn_sm" disabled={disabled} onClick={openAddCustom}>
        <Icon name="plus" size={14} />{t("添加自定义服务商")}
      </button>)}>
      <div className="cete_set_block">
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
                  clearError()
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
            {error && <div className="cete_modal_error" role="alert">{t("未能更新桌面设置。请检查输入后重试。")}</div>}
          </>
        )}
      </div>
      {!customForm && <>
        <SettingRow label={t("接口地址")} hint={<code className="cete_endpoint_url">{viewedInfo?.url}</code>}>
          {viewedCustom && <>
            <button type="button" className="cete_btn" disabled={disabled} onClick={() => openEditCustom(viewedCustom)}>{t("编辑")}</button>
            {deletingCustom === viewedCustom.id ? <>
              <button type="button" className="cete_btn cete_btn_danger" disabled={disabled}
                onClick={() => void confirmDeleteCustom(viewedCustom.id)}>{t("确认删除")}</button>
              <button type="button" className="cete_btn" disabled={disabled} onClick={() => setDeletingCustom(null)}>{t("取消")}</button>
            </> : <button type="button" className="cete_btn" disabled={disabled} onClick={() => setDeletingCustom(viewedCustom.id)}>{t("删除")}</button>}
          </>}
        </SettingRow>
        {switching ? <SettingRow label={t("切换到 {name}", { name: providerName(viewedId, customProviders) })}
          hint={t("切换后，使用默认模型的对话、定时任务和后台请求会将上下文发送给新服务商。密钥分别保存。")}>
          <button type="button" className="cete_btn" onClick={() => choose(undefined)} disabled={disabled}>{t("取消")}</button>
          <button type="button" className="cete_btn cete_btn_primary" disabled={disabled}
            onClick={async () => { if (await save({ provider: viewedId })) choose(undefined) }}>{t("切换服务商")}</button>
        </SettingRow> : <>
          <SettingRow label={t("API 密钥")} hint={source[settings.credentialStorage]}>
            <form className="cete_key_setup" onSubmit={event => { event.preventDefault(); void saveKey(false) }}>
              <input type="password" autoComplete="new-password" spellCheck={false} className="cete_input" required
                ref={keyInput} disabled={disabled} aria-label={current + " API Key"}
                placeholder={settings.hasKey ? t("输入新密钥以替换") : current + " API Key"} />
              <button type="submit" className="cete_btn cete_btn_primary" disabled={disabled}>{t("保存密钥")}</button>
            </form>
          </SettingRow>
          <SettingRow label={t("连接")} hint={<span role="status">{notice || t("测试只使用当前服务商的密钥查询模型列表。")}</span>}>
            {settings.hasKey && settings.credentialStorage !== 'environment' && (removing ? <>
              <button type="button" className="cete_btn cete_btn_danger" disabled={disabled} onClick={() => void saveKey(true)}>{t("确认移除密钥")}</button>
              <button type="button" className="cete_btn" disabled={disabled} onClick={() => setRemoving(false)}>{t("取消")}</button>
            </> : <button type="button" className="cete_btn" disabled={disabled} onClick={() => setRemoving(true)}>{t("移除密钥")}</button>)}
            <button type="button" className="cete_btn" disabled={disabled || (!activeIsCustom && !settings.hasKey)} onClick={() => void test()}>
              {pending ? t("正在测试…") : t("测试连接并获取模型")}
            </button>
          </SettingRow>
        </>}
      </>}
    </SettingGroup>

    {!switching && !customForm && <SettingGroup title={t("默认模型")} note={t("用于没有单独指定模型的智能体和后台任务。")}>
      {settings.provider === official
        ? <Choice label={t("模型")} value={settings.model} options={models} disabled={disabled} onChange={model => void save({ model })} />
        : <>
          {activeListed.length > 0 && <div className="cete_set_block">
            {activeListed.length > 10 && <input className="cete_input" type="search" value={modelFilter}
              aria-label={t("筛选已获取的 {count} 个模型…", { count: activeListed.length })}
              placeholder={t("筛选已获取的 {count} 个模型…", { count: activeListed.length })} onChange={e => setModelFilter(e.target.value)} />}
            <div className="cete_model_chips">
              {filteredModels.slice(0, 30).map(id => <button key={id} type="button" className="cete_model_chip"
                data-active={settings.model === id} disabled={disabled}
                onClick={() => void save({ model: id, expectedProvider: settings.provider })}>{id}</button>)}
            </div>
          </div>}
          <TextSetting key={settings.provider} label={t("模型 ID")} hint={t("从上方选择，或填写服务商提供的名称。")} value={settings.model} disabled={disabled}
            onSave={async model => validModel(settings.provider, model) && await save({ model, expectedProvider: settings.provider })} />
        </>}
      {levels.length > 0 && <Choice<Effort> menu label={t("推理强度")} value={settings.reasoningEffort} disabled={disabled}
        hint={t("仅影响采用默认模型的后续请求。更强的推理可能增加用量与耗时。")}
        options={levels.map(id => [id, t(effortNames[id])])} onChange={reasoningEffort => void save({ reasoningEffort })} />}
    </SettingGroup>}
  </>
}

/** Workspace and step limit for new agents. */
export function DesktopWorkspace({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const [picking, setPicking] = useState(false)
  const settings = desktop.settings
  if (!settings) return null
  const disabled = desktop.busy || picking
  const pick = async () => {
    setPicking(true)
    try {
      const folder = await window.ceteDesktop!.chooseFolder()
      if (folder) await report(desktop.save({ defaultWorkspace: folder }))
    } catch { await report(Promise.resolve(false)) } finally { setPicking(false) }
  }
  return <>
    <TextSetting stacked label={t("默认工作目录")} hint={t("仅用于新建的智能体和群聊，已有工作区不受影响。")} value={settings.defaultWorkspace}
      disabled={disabled} placeholder={t("输入绝对路径或点击右侧选择目录")} onSave={folder => report(desktop.save({ defaultWorkspace: folder }))}>
      <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pick()}><Icon name="folder" size={14} />{t("选择目录")}</button>
      {settings.defaultWorkspace && <button type="button" className="cete_btn" disabled={disabled}
        onClick={() => void report(desktop.save({ defaultWorkspace: '' }))}>{t("重置")}</button>}
    </TextSetting>
    <Choice label={t("每轮最大工具步数")} hint={t("一次回复中最多连续使用多少次工具。")} value={settings.maxToolSteps} disabled={disabled}
      options={Array.from({ length: 32 }, (_, index) => [index + 1, String(index + 1)] as const)}
      onChange={maxToolSteps => void report(desktop.save({ maxToolSteps }))} />
  </>
}

export function DesktopWindow({ desktop }: { desktop: DesktopState }) {
  const report = useReported()
  const settings = desktop.settings
  if (!settings) return null
  const set = (patch: SettingsPatch) => void report(desktop.save(patch))
  return <SettingGroup title={t("窗口与通知")}>
    <Toggle label={t("桌面通知")} hint={t("回复完成、失败或等你批准时提醒。")} value={settings.notifications} disabled={desktop.busy} onChange={notifications => set({ notifications })} />
    <Toggle label={t("开机时启动 Cete")} value={settings.startAtLogin} disabled={desktop.busy} onChange={startAtLogin => set({ startAtLogin })} />
    <Toggle label={t("关闭窗口时最小化到托盘")} hint={t("定时任务和正在进行的回复会继续运行。")} value={settings.closeToTray} disabled={desktop.busy} onChange={closeToTray => set({ closeToTray })} />
  </SettingGroup>
}
