import { useState } from 'react'
import type { ExtensionAction, ExtensionDashboard, ServiceDraft, ServiceSummary } from '@cete/contracts/desktop.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow, Toggle } from './rows.tsx'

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
  const [roles, setRoles] = useState(existing?.roles ?? [])
  const [selected, setSelected] = useState(existing?.selected ?? [])
  const [result, setResult] = useState<{ server: ServiceSummary; ticket?: string } | undefined>(
    existing && initial === existing ? { server: existing } : undefined)
  const [confirm, setConfirm] = useState(false)
  const duplicate = !existing && taken.includes(id)
  const valid = !duplicate && /^[a-z][a-z0-9_]{0,19}$/.test(id)
  const probe = async () => {
    const draft: ServiceDraft = remote ? { id, url: url.trim() } : { id, command: command.trim(), args: args.split('\n').filter(Boolean) }
    const response = await manage({ action: 'test', draft, key: remote ? key : undefined })
    if (response?.tested && response.ticket) {
      const server = response.tested
      setResult({ server, ticket: response.ticket })
      setSelected(existing ? server.selected.filter(name => existing.selected.includes(name)) : server.selected)
      setKey(undefined)
    } else setResult(undefined)
  }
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
          <label>{t("访问令牌（可选）")}<input type="password" autoComplete="off" className="cete_input"
            placeholder={savedKey ? t("已加密保存，留空沿用") : 'Bearer'} value={key ?? ''} onChange={e => setKey(e.target.value || undefined)} /></label>
          {savedKey && <button type="button" className="cete_btn cete_btn_sm" onClick={() => { setKey(''); setResult(undefined) }}>
            {key === '' ? t("保存后移除令牌") : t("移除令牌")}</button>}
        </> : <>
          <label>{t("程序路径")}<span><input className="cete_input" value={command} placeholder={t("可执行文件的绝对路径")}
            onChange={e => setCommand(e.target.value)} /><button type="button" className="cete_btn" onClick={async () => {
              const path = (await manage({ action: 'program' }))?.program
              if (path) { setCommand(path); setResult(undefined) }
            }}>{t("浏览")}</button></span></label>
          <label>{t("启动参数（每行一个）")}<textarea rows={3} className="cete_textarea" value={args} onChange={e => setArgs(e.target.value)} /></label>
        </>}
        <Notice tone={remote ? 'info' : 'warning'} actions={<button type="button" className="cete_btn cete_btn_sm"
          disabled={!valid || !(remote ? url : command).trim()} onClick={() => void probe()}>{t("测试连接")}</button>}>
          {remote ? t("只向这个地址发送令牌，不跟随跳转。") : t("测试会立即运行此程序。程序没有沙箱，请确认路径和参数可信。")}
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
      </div>
    </>}
    {existing && (confirm ? <Notice tone="warning" actions={<>
      <button type="button" className="cete_btn cete_btn_sm" onClick={() => setConfirm(false)}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_sm" onClick={async () => { if (await manage({ action: 'delete', id })) close() }}>{t("删除")}</button>
    </>}>{t("删除服务、授权和已保存的令牌？")}</Notice> :
      <button type="button" className="cete_btn" onClick={() => setConfirm(true)}>{t("删除服务")}</button>)}
  </>
}
