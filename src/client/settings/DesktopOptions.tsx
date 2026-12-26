import { useEffect, useRef, useState } from 'react'
import type { DesktopSettings, SettingsPatch } from '../../shared/desktop.ts'
import { official, providers, type ProviderId, validModel } from '../../shared/providers.ts'
import { deepSeekIcon } from './deepseek-icon.ts'
import { Icon } from '../icons.tsx'
import { t } from '../i18n.ts'
import { Options, Switch } from './WorkbenchOptions.tsx'

const models: Array<[DesktopSettings['model'], string]> = [
  ['deepseek-flash', 'DeepSeek Flash'], ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
]

function providerName(id: ProviderId) {
  if (id === 'qwen') return t("阿里云百炼（北京）")
  if (id === 'zhipu') return t("智谱 AI")
  if (id === 'siliconflow') return t("硅基流动")
  return providers[id].name
}

function efforts(): Array<[DesktopSettings['reasoningEffort'], string]> {
  return [['off', t("关闭推理")], ['high', t("高")], ['max', t("最高")]]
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

function Depth({ level }: { level: DesktopSettings['reasoningEffort'] }) {
  return <svg key={level} className="cete_depth" viewBox="0 0 18 18" width="16" height="16" aria-hidden="true"
    data-level={level} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <path d="M1.5 5q2 1.8 5 0t5.2 0 4.8 0" />
    <path d="M1.5 9q2 1.8 5 0t5.2 0 4.8 0" />
    <path d="M1.5 13q2 1.8 5 0t5.2 0 4.8 0" />
  </svg>
}

/** Only offer model changes when the agent follows the desktop defaults. */
export function DesktopModelPicker({ inherited, onConfigure }: { inherited: boolean; onConfigure?: () => void }) {
  const { settings, save, error, busy } = useDesktopSettings()
  if (!settings) return error ? <span role="alert" className="cete_hint">{t("无法读取桌面设置。")}</span> : null
  const scope = t("桌面默认值，适用于后续请求")
  const deepSeek = settings.provider === official
  const pro = settings.model === 'deepseek-v4-pro'
  const effort = efforts().find(([id]) => id === settings.reasoningEffort)?.[1]
  return <>
    {!settings.hasKey && onConfigure && <button type="button" className="cete_key_shortcut" onClick={onConfigure} aria-haspopup="dialog"
      aria-label={t("设置模型密钥")} title={t("设置模型密钥")}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.4 9a6.4 6.4 0 1 1 4.6 4.6L12.6 16H10v3H7v2H3v-4.6Z" />
        <circle cx="17.5" cy="6.5" r="1" />
      </svg>
      <span>{t("设置密钥")}</span>
    </button>}
    {error && <span className="cete_hint" role="alert">{t("设置未保存")}</span>}
    {inherited && <div className="cete_model_picker">
      {!deepSeek ? <button type="button" className="cete_model_edit" onClick={onConfigure}
        title={providerName(settings.provider) + ' · ' + settings.model}>
        <Icon name="layers" size={15} /><span>{settings.model}</span><Icon name="chevronDown" size={12} />
      </button> : <><label title={scope}>
        <img width="19" height="14" src={deepSeekIcon} alt="" />
        <span><span className="cete_provider_name">DeepSeek </span>{pro ? 'V4 Pro' : 'Flash'}</span>
        <Icon name="chevronDown" size={12} />
        <select aria-label={t("桌面默认模型")} value={settings.model} disabled={busy} onChange={event => {
          void save({ model: event.target.value as DesktopSettings['model'] })
        }}>
          {models.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label title={[t("推理强度"), effort, scope].join(' · ')}>
        <Depth level={settings.reasoningEffort} />
        <span>{effort}</span>
        <Icon name="chevronDown" size={12} />
        <select aria-label={t("桌面默认推理强度")} value={settings.reasoningEffort} disabled={busy} onChange={event => {
          void save({ reasoningEffort: event.target.value as DesktopSettings['reasoningEffort'] })
        }}>
          {efforts().map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label></>}
    </div>}
  </>
}

export function DesktopOptions({ section }: { section: 'provider' | 'desktop' }) {
  const { settings, save, error, busy } = useDesktopSettings()
  const [candidate, choose] = useState<ProviderId>()
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [removing, setRemoving] = useState(false)
  const [listed, setListed] = useState<string[]>([])
  const modelInput = useRef<HTMLInputElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  const bridge = window.ceteDesktop
  if (!bridge) return null
  if (!settings) return <div className="cete_hint" role="status">{error ? t("无法读取桌面设置。") : t("正在读取…")}</div>
  const current = providerName(settings.provider)
  const switching = candidate && candidate !== settings.provider
  const disabled = busy || pending
  const pickFolder = async () => {
    setPending(true)
    setNotice('')
    try {
      const folder = await bridge.chooseFolder()
      if (folder) await save({ defaultWorkspace: folder })
    } catch { setNotice(t("无法选择工作目录。")) }
    finally { setPending(false) }
  }
  const test = async () => {
    setNotice('')
    setPending(true)
    setListed([])
    try {
      const result = await bridge.testConnection()
      setListed(result.models ?? [])
      setNotice(result.status === 'listed' ? t("连接成功")
        : result.status === 'unlisted' ? t("已连接，列表中没有当前模型。请核对模型 ID。")
        : result.status === 'unsupported' ? t("此接口未提供模型列表，无法验证连接。可手动填写模型 ID。")
        : t("连接失败，请检查已保存的密钥和网络。"))
    } catch { setNotice(t("连接失败，请检查已保存的密钥和网络。")) }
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
  const source = {
    environment: t("当前使用环境变量中的密钥。"),
    session: t("密钥仅保留到退出应用。"),
    system: t("密钥已由系统安全存储保护。"),
    none: t("尚未设置密钥。"),
  }
  return <>
    {error && <div className="cete_modal_error" role="alert">{t("未能更新桌面设置。请检查输入后重试。")}</div>}
    {section === 'provider' ? <>
      <div className="cete_cfg_card">
        <Options label={t("模型服务商")} value={candidate ?? settings.provider} disabled={disabled}
          options={(Object.keys(providers) as ProviderId[]).map(id => [id, providerName(id)])}
          onChange={id => { choose(id); setListed([]); setNotice(''); setRemoving(false) }} />
        <div className="cete_hint">{providers[candidate ?? settings.provider].url}</div>
        {switching && <>
          <div className="cete_hint">{t("切换后，使用默认模型的对话、定时任务和后台请求会将上下文发送给新服务商。密钥分别保存。")}</div>
          <div className="cete_workspace_actions">
            <button type="button" className="cete_btn cete_btn_primary" disabled={disabled}
              onClick={async () => { if (await save({ provider: candidate })) choose(undefined) }}>{t("切换服务商")}</button>
            <button type="button" className="cete_btn" onClick={() => choose(undefined)} disabled={disabled}>{t("取消")}</button>
          </div>
        </>}
        {!switching && <>
        <div className="cete_hint">{source[settings.credentialStorage]}</div>
        <form className="cete_key_setup" onSubmit={event => { event.preventDefault(); void saveKey(false) }}>
          <input type="password" autoComplete="new-password" spellCheck={false} className="cete_input" required
            ref={keyInput} disabled={disabled} aria-label={current + " API Key"}
            placeholder={settings.hasKey ? t("输入新密钥以替换") : current + " API Key"} />
          <button type="submit" className="cete_btn cete_btn_primary" disabled={disabled}>{t("保存密钥")}</button>
        </form>
        <div className="cete_workspace_actions">
          <button type="button" className="cete_btn" disabled={disabled || !settings.hasKey} onClick={() => void test()}>
            {pending ? t("正在测试…") : t("测试连接")}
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
        </>}
      </div>
      {!switching && <div className="cete_cfg_card">
        {settings.provider === official ? <>
        <div className="cete_card_title">{t("模型与推理")}</div>
        <Options label={t("桌面默认模型")} value={settings.model} options={models} disabled={disabled}
          onChange={model => void save({ model })} />
        <Options label={t("推理强度")} value={settings.reasoningEffort} options={efforts()} disabled={disabled}
          onChange={reasoningEffort => void save({ reasoningEffort })} />
        <div className="cete_hint">{t("仅影响采用默认模型的后续请求。更强的推理可能增加用量与耗时。")}</div>
        </> : <>
        {listed.length > 0 && <Options label={t("服务商模型")} value="" disabled={disabled}
          options={[['', t("选择模型填入下方")], ...listed.map(id => [id, id] as [string, string])]}
          onChange={id => {
            if (modelInput.current && id) {
              modelInput.current.value = id
              modelInput.current.focus()
            }
          }} />}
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
      </div>}
    </> : <>
      <div className="cete_cfg_card">
        <div className="cete_card_title">{t("工作目录与工具")}</div>
        <div className="cete_hint">{t("默认目录仅用于新建的角色和频道，已有工作区不受影响。")}</div>
        <div className="cete_key_setup">
          <input readOnly className="cete_input" aria-label={t("默认工作目录")} value={settings.defaultWorkspace} placeholder={t("未指定")} />
          <button type="button" className="cete_btn" disabled={disabled} onClick={() => void pickFolder()}><Icon name="folder" size={14} />{t("选择目录")}</button>
          {settings.defaultWorkspace && <button type="button" className="cete_btn" disabled={disabled}
            onClick={() => void save({ defaultWorkspace: '' })}>{t("重置")}</button>}
        </div>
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
