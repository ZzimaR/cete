import { useState } from 'react'
import type { HarnessDraft, PluginHarnessState } from '@cete/contracts/plugins.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import type { Manage } from './ServiceEditor.tsx'

/** Configure, test via ACP handshake, and enable a declarative plugin model engine. */
export function HarnessEditor({ initial, existing, taken, manage, close }: {
  initial: HarnessDraft
  existing?: PluginHarnessState
  taken: string[]
  manage: Manage
  close: () => void
}) {
  const [id, setId] = useState(initial.id)
  const [name, setName] = useState(initial.name)
  const [command, setCommand] = useState(initial.command)
  const [argsText, setArgsText] = useState(initial.args.join(' '))
  const [envText, setEnvText] = useState((initial.env ?? []).join(', '))
  const [values, setValues] = useState<Record<string, string>>({})
  const [ticket, setTicket] = useState('')
  const [tested, setTested] = useState<PluginHarnessState>()
  const [problem, setProblem] = useState('')

  const envNames = envText.split(/[\s,]+/).map(s => s.trim()).filter(Boolean)
  const parsedArgs = argsText.trim() ? argsText.trim().split(/\s+/) : []
  const draft: HarnessDraft = {
    id: id.trim(),
    name: name.trim(),
    command: command.trim(),
    args: parsedArgs,
    ...(envNames.length ? { env: envNames } : {}),
    ...(initial.description ? { description: initial.description } : {}),
    ...(initial.installUrl ? { installUrl: initial.installUrl } : {}),
    ...(initial.loginHint ? { loginHint: initial.loginHint } : {}),
  }

  const pickProgram = async () => {
    const res = await manage({ action: 'program' })
    if (res?.program) { setCommand(res.program); setTested(undefined); setTicket('') }
  }

  const test = async () => {
    setProblem('')
    if (!/^[a-z][a-z0-9_]{0,19}$/.test(draft.id)) {
      setProblem(t("标识需以小写字母开头，仅含小写字母、数字和下划线。"))
      return
    }
    if (!existing && taken.includes(draft.id)) {
      setProblem(t("引擎标识已存在，请换一个标识。"))
      return
    }
    if (!draft.name) { setProblem(t("请填写引擎名称。")); return }
    if (!draft.command) { setProblem(t("请填写程序名或可执行文件路径。")); return }
    const res = await manage({ action: 'test-harness', draft, ...(envNames.length ? { values } : {}) })
    if (res?.testedHarness && res.ticket) {
      setTested(res.testedHarness)
      setTicket(res.ticket)
    }
  }

  const save = async () => {
    if (!ticket) return
    if (await manage({ action: 'save-harness', ticket })) close()
  }

  return <SettingGroup title={existing ? t("管理模型引擎") : t("连接 ACP 模型引擎")}
    note={t("通过标准 ACP 协议连接本机模型引擎。测试连接后，发现的模型会出现在模型列表中。")}>
    {problem && <Notice tone="error" onClose={() => setProblem('')}>{problem}</Notice>}
    {(initial.loginHint || initial.installUrl) && <Notice tone="info" actions={initial.installUrl ?
      <a className="cete_btn cete_btn_sm" href={initial.installUrl} target="_blank" rel="noreferrer">
        <Icon name="external" size={13} />{t("安装说明")}
      </a> : undefined}>
      {initial.loginHint || t("如果本机尚未安装该引擎程序，请先按官方说明完成安装。")}
    </Notice>}
    <SettingRow label={t("标识")} hint={t("小写字母开头，用于生成 provider ID（plugin:标识）。")}>
      <input className="cete_input" value={id} disabled={Boolean(existing)} spellCheck={false} placeholder="claude_acp"
        onChange={e => { setId(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("名称")}>
      <input className="cete_input" value={name} maxLength={60} placeholder="Claude ACP"
        onChange={e => { setName(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("程序路径或命令")} hint={t("例如 opencode、claude-acp 或完整可执行文件路径。")}>
      <div className="cete_extension_actions">
        <input className="cete_input" value={command} spellCheck={false} placeholder="opencode"
          onChange={e => { setCommand(e.target.value); setTested(undefined); setTicket('') }} />
        <button type="button" className="cete_btn" onClick={() => void pickProgram()}>{t("浏览…")}</button>
      </div>
    </SettingRow>
    <SettingRow label={t("启动参数")} hint={t("以空格分隔，例如 acp。")}>
      <input className="cete_input" value={argsText} spellCheck={false} placeholder="acp"
        onChange={e => { setArgsText(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    <SettingRow label={t("环境变量名（可选）")} hint={t("逗号分隔。填写的值会经系统加密保存，仅传给该引擎。")}>
      <input className="cete_input" value={envText} spellCheck={false} placeholder="API_KEY"
        onChange={e => { setEnvText(e.target.value); setTested(undefined); setTicket('') }} />
    </SettingRow>
    {envNames.map(varName => <SettingRow key={varName} label={varName}>
      <input className="cete_input" type="password" autoComplete="off" spellCheck={false}
        placeholder={existing?.hasKey ? t("已保存，留空则不变") : t("输入变量值")}
        value={values[varName] ?? ''}
        onChange={e => { setValues(prev => ({ ...prev, [varName]: e.target.value })); setTested(undefined); setTicket('') }} />
    </SettingRow>)}
    {tested && <Notice tone="success" title={t("连接成功，发现 {count} 个模型", { count: tested.models.length })}>
      {tested.models.slice(0, 8).map(m => m.name).join(' · ')}{tested.models.length > 8 ? ' …' : ''}
    </Notice>}
    <div className="cete_extension_actions">
      <button type="button" className="cete_btn" onClick={close}>{t("取消")}</button>
      <button type="button" className="cete_btn" onClick={() => void test()}>
        <Icon name="refresh" size={14} />{t("测试连接")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!ticket} onClick={() => void save()}>
        {t("保存并启用")}</button>
      {existing && <button type="button" className="cete_btn cete_btn_danger" onClick={async () => {
        if (await manage({ action: 'delete-harness', id: existing.id })) close()
      }}>{t("删除")}</button>}
    </div>
  </SettingGroup>
}
