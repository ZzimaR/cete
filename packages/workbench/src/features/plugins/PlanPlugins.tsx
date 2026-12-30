import { useState } from 'react'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences, useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { ChatGPTAccounts } from '../models/ChatGPTAccounts.tsx'
import { PlanLimits, readsPlans, usePlanUsage } from '../models/PlanUsage.tsx'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { PluginCard, PluginDetail } from './PluginCards.tsx'

/** The plans that come with Cete. Connecting one brings everything it offers, so nothing else has to be switched on. */
export type PlanPlugin = 'chatgpt' | 'antigravity'
export const planPlugins: PlanPlugin[] = readsPlans ? ['chatgpt', 'antigravity'] : ['chatgpt']

const nameOf = (id: PlanPlugin) => id === 'chatgpt' ? 'ChatGPT' : 'Antigravity'
const summaryOf = (id: PlanPlugin) => id === 'antigravity' ? t("连接本机的 Antigravity，查看各组模型的剩余额度。")
  : readsPlans ? t("用你的 ChatGPT 方案对话，并查看剩余额度。") : t("用你的 ChatGPT 方案对话。")

function useConnected(id: PlanPlugin) {
  const { antigravity } = useWorkbenchPreferences()
  const { settings } = useDesktopSettings()
  return id === 'chatgpt' ? !!settings?.chatGPT?.active : antigravity
}

export function PlanPluginCard({ id, open }: { id: PlanPlugin; open: () => void }) {
  const connected = useConnected(id)
  return <PluginCard mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} open={open}>
    {connected ? <span className="cete_chip" data-tone="agent">{t("已连接")}</span>
      : <button type="button" className="cete_btn cete_btn_sm" onClick={open}>{t("连接")}</button>}
  </PluginCard>
}

/** The local client answers only when it is installed and signed in, so its first answer is the connection. */
function AntigravityConnect() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const connect = async () => {
    setBusy(true)
    setFailed(false)
    const rows = await window.ceteDesktop.planUsage('antigravity').catch(() => undefined)
    setBusy(false)
    if (rows?.length) updatePreferences({ antigravity: true })
    else setFailed(true)
  }
  return <div className="cete_plan_intro">
    <ProviderMark id="antigravity" name="Antigravity" />
    <strong>{t("连接本机的 Antigravity")}</strong>
    <p>{t("使用这台电脑上 Antigravity CLI 已登录的账号，不需要另外登录。")}</p>
    {failed && <Notice tone="error">{t("没有连上。请确认已安装 Antigravity CLI 并登录 Google 账号，一分钟后再试。")}</Notice>}
    <button type="button" className="cete_btn cete_btn_primary" disabled={busy} onClick={() => void connect()}>
      {busy && <span className="cete_spinner" />}{busy ? t("正在连接…") : t("连接 Antigravity")}</button>
  </div>
}

function CurrentLimits({ id }: { id: PlanPlugin }) {
  const source = id === 'chatgpt' ? 'codex' : id
  return <SettingGroup title={t("当前余量")}><div className="cete_set_block"><PlanLimits source={source} rows={usePlanUsage(source)} /></div></SettingGroup>
}

export function PlanPluginDetail({ id, back }: { id: PlanPlugin; back: () => void }) {
  const connected = useConnected(id)
  const { settings } = useDesktopSettings()
  const chatGPT = id === 'chatgpt'
  return <PluginDetail mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} back={back}
    actions={connected && !chatGPT && <button type="button" className="cete_btn cete_btn_sm" onClick={() => updatePreferences({ antigravity: false })}>{t("断开连接")}</button>}
    facts={[
      [t("状态"), connected ? t("已连接") : t("未连接")], [t("来源"), t("Cete 内置")],
      [t("登录方式"), chatGPT ? t("浏览器授权") : t("本机 Antigravity")], [t("系统"), chatGPT ? 'Windows · macOS · Linux' : 'Windows'],
    ]}>
    {chatGPT ? <SettingGroup title={t("账号")}><ChatGPTAccounts state={settings?.chatGPT} /></SettingGroup>
      : !connected && <SettingGroup title={t("账号")}><AntigravityConnect /></SettingGroup>}
    {connected && readsPlans && <CurrentLimits id={id} />}
    <SettingGroup title={t("连接后")}>
      <SettingRow label={t("模型")} hint={chatGPT ? t("ChatGPT 的模型会出现在模型列表里，请求使用方案的额度或积分。")
        : t("Cete 暂时不能用 Antigravity 的模型对话，只读取余量。")} />
      {readsPlans && <SettingRow label={t("余量")} hint={t("显示在模型列表、「用量与预算」和托盘的悬浮窗口里，打开时每分钟更新一次。")
        + (chatGPT ? t("数字来自本机的 Codex 应用，请在那里登录同一个账号。") : '')} />}
      <SettingRow label={t("隐私")} hint={(chatGPT ? t("登录信息由系统加密，只保存在这台电脑上。") : '')
        + (readsPlans ? t("只运行带官方签名的本机客户端来查询余量，不发送对话，也不更改客户端的设置。") : '')} />
    </SettingGroup>
  </PluginDetail>
}
