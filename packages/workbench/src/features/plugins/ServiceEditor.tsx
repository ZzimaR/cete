import { useState } from 'react'
import type { ExtensionAction, ExtensionDashboard, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { SettingGroup, SettingRow, Toggle } from '../settings/rows.tsx'
import { readServiceConfig, type ServiceConfig } from './serviceConfig.ts'

export type Manage = (action: ExtensionAction) => Promise<ExtensionDashboard | undefined>
const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]

export function ServiceEditor({ initial, bots, manage, close, existing, taken }: {
  initial: ServiceDraft
  bots: PublicBotRecord[]
  manage: Manage
  close: () => void
  taken: string[]
  existing?: ServiceSummary
}) {
  const [id, setId] = useState(initial.id)
  const [remote, setRemote] = useState('url' in initial)
  const [url, setUrl] = useState('url' in initial ? initial.url : '')
  const [command, setCommand] = useState('command' in initial ? initial.command : '')
  const [args, setArgs] = useState('args' in initial ? initial.args.join('\n') : '')
  const [key, setKey] = useState<string>()
  const [revealKey, setRevealKey] = useState(false)
  const savedNames = existing && 'command' in existing ? existing.env ?? [] : []
  const [variables, setVariables] = useState(() => ('command' in initial ? initial.env ?? [] : []).map(name => ({ name, value: '' })))
  const [pasted, setPasted] = useState<ServiceConfig[]>()
  const [pasteText, setPasteText] = useState('')
  const [roles, setRoles] = useState(existing?.roles ?? [])
  const [selection, setSelected] = useState(existing?.selected)
  const selected = selection ?? []
  const [result, setResult] = useState<{ server: ServiceSummary; ticket?: string } | undefined>(
    existing && initial === existing ? { server: existing } : undefined)
  const [confirm, setConfirm] = useState(false)
  const duplicate = !existing && taken.includes(id)
  const valid = !duplicate && /^[a-z][a-z0-9_]{0,19}$/.test(id)
  const env = variables.filter(item => item.name.trim())
  // Bind both saved and in-progress values to the program and arguments they were entered for.
  const editProgram = (program: string, parameters: string) => {
    if (program === command && parameters === args) return
    setCommand(program)
    setArgs(parameters)
    setVariables(items => items.map(({ name }) => ({ name, value: '' })))
    setResult(undefined)
  }
  const unchanged = existing && 'command' in existing && existing.command === command && existing.args.join('\n') === args
  const missing = !remote && env.some(item => !item.value && !(unchanged && savedNames.includes(item.name)))
  const probe = async () => {
    const draft: ServiceDraft = remote ? { id, url: url.trim() } : { id, command: command.trim(),
      args: args.split('\n').map(line => line.trim()).filter(Boolean), env: env.map(item => item.name.trim()) }
    const response = await manage({ action: 'test', draft, ...(remote ? { key }
      : { values: Object.fromEntries(env.map(item => [item.name.trim(), item.value])) }) })
    if (response?.tested && response.ticket) {
      const server = response.tested
      setResult({ server, ticket: response.ticket })
      // Only the first test of a new service selects all tools. Retests keep the current restrictions.
      setSelected(server.selected.filter(name => !selection || selection.includes(name)))
    } else setResult(undefined)
  }
  const fill = ({ draft, values, key }: ServiceConfig) => {
    if (!existing) { setId(draft.id); setSelected(undefined); setRoles([]) }
    setRemote('url' in draft)
    setUrl('url' in draft ? draft.url : '')
    setKey(key || undefined)
    setCommand('command' in draft ? draft.command : '')
    setArgs('command' in draft ? draft.args.join('\n') : '')
    setVariables(Object.entries(values).map(([name, value]) => ({ name, value })))
    setResult(undefined)
    setPasted(undefined)
    setPasteText('')
  }
  const change = (index: number, next: Partial<typeof variables[number]>) =>
    setVariables(variables.map((item, i) => i === index ? { ...item, ...next } : item))
  const save = async () => {
    if (!result) return
    const action: ExtensionAction = result.ticket ? { action: 'save', ticket: result.ticket, roles, selected }
      : { action: 'set', id, enabled: true, roles, selected }
    if (await manage(action)) close()
  }
  const savedKey = existing && 'url' in existing && existing.url === url && existing.hasKey
  return <>
    <SettingGroup title={existing ? t("管理服务") : t("添加服务")} action={
      <button type="button" className="cete_btn cete_btn_sm" onClick={close}>{t("返回")}</button>}>
      <div className="cete_service_form" onInput={() => setResult(undefined)}>
        {!existing && <label>{t("从配置粘贴")}<textarea className="cete_textarea" spellCheck={false} value={pasteText}
          placeholder={'{ "mcpServers": { … } }'} onChange={e => {
            const raw = e.target.value
            setPasteText(raw)
            if (!raw.trim()) { setPasted(undefined); return }
            const found = readServiceConfig(raw)
            if (found.length === 1) fill(found[0]!)
            else setPasted(found)
          }} /></label>}
        {pasted && !pasted.length && <Notice tone="error">{t("没有认出服务配置，请粘贴服务说明里的 JSON。")}</Notice>}
        {pasted && pasted.length > 0 && <Notice actions={pasted.map(item => <button key={item.name} type="button" className="cete_btn cete_btn_sm"
          onClick={() => fill(item)}>{item.name}</button>)}>{t("这份配置里有 {count} 个服务，先选一个。", { count: pasted.length })}</Notice>}
        <Tabs<'stdio' | 'http'> label={t("连接方式")} kind="choice" value={remote ? 'http' : 'stdio'}
          onChange={method => { setRemote(method === 'http'); setResult(undefined); setKey(undefined) }}
          items={[{ id: 'stdio', label: t("本地程序") + ' · stdio' }, { id: 'http', label: t("远程服务") + ' · HTTP' }]} />
        <label>{t("服务标识")}<input className="cete_input" value={id} disabled={!!existing} placeholder="word_count"
          onChange={e => setId(e.target.value)} maxLength={20} /></label>
        <small>{t("以小写字母开头，可用小写字母、数字和下划线。")}</small>
        {duplicate && <Notice tone="error">{t("服务标识已存在，请先管理原服务。")}</Notice>}
        {remote ? <>
          <label>{t("服务地址")}<input type="url" className="cete_input" placeholder="https://example.org/mcp" value={url}
            onChange={e => { setUrl(e.target.value); setKey(undefined) }} /></label>
          <label>{t("访问令牌（可选）")}<span className="cete_secret_wrap"><input type={revealKey ? 'text' : 'password'} autoComplete="off" className="cete_input"
            placeholder={savedKey ? t("已加密保存，留空沿用") : 'Bearer'} value={key ?? ''} onChange={e => setKey(e.target.value || undefined)} />
            <button type="button" className="cete_icon_btn" aria-label={revealKey ? t("隐藏密钥") : t("显示密钥")}
              onClick={() => setRevealKey(v => !v)}><Icon name={revealKey ? 'eyeOff' : 'eye'} size={15} /></button></span></label>
          {savedKey && <button type="button" className="cete_btn cete_btn_sm" onClick={() => { setKey(''); setResult(undefined) }}>
            {key === '' ? t("保存后移除令牌") : t("移除令牌")}</button>}
        </> : <>
          <label>{t("程序名或完整路径")}<span><input className="cete_input" value={command} placeholder="npx"
            onChange={e => editProgram(e.target.value, args)} /><button type="button" className="cete_btn" onClick={async () => {
              const path = (await manage({ action: 'program' }))?.program
              if (path) editProgram(path, args)
            }}>{t("浏览")}</button></span></label>
          <label>{t("启动参数（每行一个）")}<textarea className="cete_textarea" value={args} onChange={e => editProgram(command, e.target.value)} /></label>
          <fieldset className="cete_service_env">
            <legend>{t("环境变量（可选，值加密保存）")}</legend>
            {variables.map((item, index) => <div key={index}>
              <input className="cete_input" aria-label={t("变量名")} placeholder="API_KEY" value={item.name} onChange={e => change(index, { name: e.target.value })} />
              <input className="cete_input" type="password" autoComplete="off" aria-label={t("{name} 的值", { name: item.name || t("变量") })} value={item.value}
                placeholder={unchanged && savedNames.includes(item.name) ? t("已加密保存，留空沿用") : t("值")} onChange={e => change(index, { value: e.target.value })} />
              <button type="button" className="cete_icon_btn" aria-label={t("移除")} title={t("移除")}
                onClick={() => { setVariables(variables.filter((_, i) => i !== index)); setResult(undefined) }}><Icon name="close" size={14} /></button>
            </div>)}
            <button type="button" className="cete_btn cete_btn_sm" onClick={() => { setVariables([...variables, { name: '', value: '' }]); setResult(undefined) }}>
              <Icon name="plus" size={14} />{t("添加变量")}</button>
          </fieldset>
        </>}
        <Notice tone={remote ? 'info' : 'warning'} actions={<button type="button" className="cete_btn cete_btn_sm"
          disabled={!valid || missing || !(remote ? url : command).trim()} onClick={() => void probe()}>{t("测试连接")}</button>}>
          {remote ? t("只向这个地址发送令牌，不跟随跳转。") : t("测试会立即运行此程序，第一次可能要等它下载。程序没有沙箱，请确认来源可信。")}
        </Notice>
      </div>
    </SettingGroup>
    {result && <>
      <SettingGroup title={t("可用工具")} note={t("最多展示前 32 个兼容工具。每次调用都需确认。")}>
        {result.server.tools.map(tool => <Toggle key={tool.name} label={tool.name} hint={tool.description}
          value={selected.includes(tool.name)} onChange={() => setSelected(toggle(selected, tool.name))} />)}
      </SettingGroup>
      <SettingGroup title={t("授权智能体")} note={t("只有选中的智能体能看到这些工具。")}>
        {bots.map(bot => <Toggle key={bot.id} label={bot.name} value={roles.includes(bot.id)} onChange={() => setRoles(toggle(roles, bot.id))} />)}
        {!bots.length && <SettingRow label={t("请先新建一个智能体。")} />}
      </SettingGroup>
      <div className="cete_extension_actions">
        <button type="button" className="cete_btn cete_btn_primary" disabled={!roles.length || !selected.length} onClick={() => void save()}>{t("保存并启用")}</button>
        {(!roles.length || !selected.length) && <span className="cete_hint">{t("请至少选择 1 个工具并授权 1 位智能体。")}</span>}
      </div>
    </>}
    {existing && (confirm ? <Notice tone="warning" actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => setConfirm(false)}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={async () => { if (await manage({ action: 'delete', id })) close() }}>{t("删除")}</button>
    </>}>{t("删除服务、授权和已保存的密钥？")}</Notice> :
      <button type="button" className="cete_btn" onClick={() => setConfirm(true)}>{t("删除服务")}</button>)}
  </>
}
