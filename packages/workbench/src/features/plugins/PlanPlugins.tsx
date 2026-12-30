import { useState } from 'react'
import type { AntigravityStatus } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { updatePreferences } from '../../preferences/workbenchPreferences.ts'
import { ChatGPTAccounts } from '../models/ChatGPTAccounts.tsx'
import { keyPages } from '../models/connection.ts'
import { PlanLimits, readsPlans, usePlanUsage } from '../models/PlanUsage.tsx'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { SettingGroup, SettingRow } from '../settings/rows.tsx'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { PluginCard, PluginDetail } from './PluginCards.tsx'

/** The plans that come with Cete. Connecting one brings everything it offers, so nothing else has to be switched on. */
export type PlanPlugin = 'chatgpt' | 'antigravity'
export const planPlugins: PlanPlugin[] = ['chatgpt', 'antigravity']

const nameOf = (id: PlanPlugin) => id === 'chatgpt' ? 'ChatGPT' : 'Antigravity'
const summaryOf = (id: PlanPlugin) => id === 'antigravity'
  ? (readsPlans ? t("连接本机的 Antigravity，使用 Gemini 等模型对话并查看剩余额度。") : t("连接本机的 Antigravity，使用 Gemini 等模型对话。"))
  : readsPlans ? t("用你的 ChatGPT 方案对话，并查看剩余额度。") : t("用你的 ChatGPT 方案对话。")

function useConnected(id: PlanPlugin) {
  const { settings } = useDesktopSettings()
  return id === 'chatgpt' ? !!settings?.chatGPT?.active : Boolean(settings?.antigravity?.connected)
}

export function PlanPluginCard({ id, open }: { id: PlanPlugin; open: () => void }) {
  const connected = useConnected(id)
  return <PluginCard mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} open={open}>
    <span className="cete_chip" data-tone={connected ? 'success' : undefined}>{connected ? t("已连接") : t("未连接")}</span>
  </PluginCard>
}

export function antigravityFailureNote(status: Exclude<AntigravityStatus, 'ok'>) {
  switch (status) {
    case 'missing':
      return t("未检测到本机 Antigravity CLI（agy）。请先下载安装 Antigravity，并在终端运行一次 agy 完成 Google 账号登录后再试。")
    case 'unauthenticated':
      return t("已检测到 Antigravity CLI，但尚未登录。请在终端运行一次 agy 完成 Google 账号登录，然后再点击重试。")
    case 'unsupported':
      return t("当前系统暂不支持自动检测 Antigravity CLI。")
    default:
      return t("连接失败。请确认 Antigravity CLI 已正确安装并登录 Google 账号后重试。")
  }
}

/** Connects the locally installed Antigravity CLI (agy) so Cete can discover models and run ACP turns. */
export function AntigravityConnect({ onConnected }: { onConnected?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Exclude<AntigravityStatus, 'ok'>>()
  const connect = async () => {
    setBusy(true)
    setProblem(undefined)
    const result = await window.ceteDesktop.antigravity({ kind: 'connect' }).catch(() => ({ status: 'failed' as const }))
    setBusy(false)
    if (result.status === 'ok') {
      updatePreferences({ antigravity: true })
      onConnected?.()
    } else {
      setProblem(result.status)
    }
  }
  return <div className="cete_plan_intro">
    <ProviderMark id="antigravity" name="Antigravity" />
    <strong>{t("连接本机的 Antigravity")}</strong>
    <p>{t("需要先在本机安装 Antigravity CLI（agy），并在终端运行一次 agy 登录你的 Google 账号。")}</p>
    {problem && <Notice tone="error"
      actions={problem === 'missing' && <a className="cete_btn cete_btn_sm" href={keyPages.antigravity} target="_blank" rel="noreferrer">
        {t("下载 Antigravity")}<Icon name="external" size={12} /></a>}>
      {antigravityFailureNote(problem)}
    </Notice>}
    <button type="button" className="cete_btn cete_btn_primary" disabled={busy} onClick={() => void connect()}>
      {busy && <span className="cete_spinner" />}{busy ? t("正在连接…") : problem ? t("重新检测并连接") : t("连接 Antigravity")}</button>
    <a className="cete_usage_link" href={keyPages.antigravity} target="_blank" rel="noreferrer">
      {t("还没有安装？前往下载 Antigravity CLI")}<Icon name="external" size={12} />
    </a>
  </div>
}

function CurrentLimits({ id }: { id: PlanPlugin }) {
  const source = id === 'chatgpt' ? 'codex' : id
  return <SettingGroup title={t("当前余量")}><div className="cete_set_block"><PlanLimits source={source} rows={usePlanUsage(source)} /></div></SettingGroup>
}

export function PlanPluginDetail({ id, back }: { id: PlanPlugin; back: () => void }) {
  const connected = useConnected(id)
  const { settings } = useDesktopSettings()
  const [busy, setBusy] = useState(false)
  const chatGPT = id === 'chatgpt'
  const disconnect = async () => {
    setBusy(true)
    await window.ceteDesktop.antigravity({ kind: 'disconnect' }).catch(() => {})
    updatePreferences({ antigravity: false })
    setBusy(false)
  }
  return <PluginDetail mark={<ProviderMark id={id} name={nameOf(id)} />} name={nameOf(id)} summary={summaryOf(id)} back={back}
    actions={connected && !chatGPT && <button type="button" className="cete_btn cete_btn_sm" disabled={busy} onClick={() => void disconnect()}>{t("断开连接")}</button>}
    facts={[
      [t("状态"), connected ? t("已连接") : t("未连接")], [t("来源"), t("Cete 内置")],
      [t("登录方式"), chatGPT ? t("浏览器授权") : t("本机 Antigravity")], [t("系统"), 'Windows · macOS · Linux'],
    ]}>
    {chatGPT ? <SettingGroup title={t("账号")}><ChatGPTAccounts state={settings?.chatGPT} /></SettingGroup>
      : !connected && <SettingGroup title={t("账号")}><AntigravityConnect /></SettingGroup>}
    {connected && readsPlans && <CurrentLimits id={id} />}
    <SettingGroup title={t("连接后")}>
      <SettingRow label={t("模型")} hint={chatGPT ? t("ChatGPT 的模型会出现在模型列表里，请求使用方案的额度或积分。")
        : t("Antigravity 提供的 Gemini 等模型会出现在模型列表里，通过本机官方 agy ACP 协议直接对话与执行任务。")} />
      {readsPlans && <SettingRow label={t("余量")} hint={t("显示在模型列表服务商图标的水波纹上、「用量与预算」和托盘的悬浮窗口里，悬停即可查看各组余量。")
        + (chatGPT ? t("数字来自本机的 Codex 应用，请在那里登录同一个账号。") : '')} />}
      <SettingRow label={t("隐私")} hint={chatGPT
        ? t("登录信息由系统加密，只保存在这台电脑上。") + (readsPlans ? t("只运行带官方签名的本机客户端来查询余量，不发送对话，也不更改客户端的设置。") : '')
        : t("只运行带官方签名的本机 Antigravity CLI，凭据保留在原客户端中，Cete 不读取也不存储你的 Google 登录密钥。")} />
    </SettingGroup>
  </PluginDetail>
}
