import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { ContextTrace, MemoryRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function JudgmentNote({ source }: { source: NonNullable<ContextTrace['judgmentSource']> }) {
  const label = {
    conflict: t("同一请求的反馈有分歧，已暂停引用，等待新依据"),
    accepted: t("两名以上验收成员分别支持这项判断"),
    returned: t("上次交付被退回，本轮已排除相关记录"),
    misused: t("你曾指出这条记忆用错了，本轮已排除"),
    quiet: t("已按你的偏好省去追问，不沿用先前答复"),
    needed: t("上次需要你补充依据，已提醒重新核实"),
    cache: t("复用了近期判断，没有复用回答"),
  }[source]
  return <span className="cete_judgment_note"><Icon name="history" size={14} />{label}</span>
}

export function ReportMisuse({ id, conversationId, sessionId, messageId }: { id: string; conversationId: string; sessionId?: string; messageId: string }) {
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function submit() {
    setBusy(true)
    setError(false)
    try {
      await ceteApi.memoryFeedback({ action: saved ? 'withdraw' : 'misused', id, conversationId, sessionId, messageId })
      setSaved(!saved)
    } catch { setError(true) } finally { setBusy(false) }
  }
  return <>
    {saved && <span role="status">{t("已反馈，同样请求将重新核实")}</span>}
    {error && <Notice tone="error">{t("操作失败，请刷新后重试。")}</Notice>}
    <button type="button" className="cete_memory_link" disabled={busy}
      title={saved ? t("只撤回本次标记，保留其他反馈。") : t("此成员会在当前会话中重新核对这条记忆，原文不变。")}
      onClick={submit}>{saved ? t("撤回反馈") : t("这条用错了")}</button>
  </>
}

export function JudgmentHistory({ item, reload }: { item: MemoryRecord; reload: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const counts = item.judgmentCounts
  if (!counts) return null
  const health = item.judgmentHealth
  const rows = [
    [t("验收支持"), counts.accepted], [t("验收退回"), counts.returned],
    [t("用错反馈"), counts.misused], [t("求证有效"), counts.needed], [t("减少追问"), counts.quiet],
  ] as const
  async function reset() {
    setBusy(true)
    try {
      await ceteApi.memoryFeedback({ action: 'reset', id: item.id, version: item.updatedAtMs })
      setConfirm(false)
      reload()
    } catch { setError(true) } finally { setBusy(false) }
  }
  return <div className="cete_judgment_history">
    <div className="cete_judgment_title">
      <span><Icon name="history" size={14} />{t("判断反馈")}</span>
      <button type="button" className="cete_memory_link" disabled={busy} onClick={() => setConfirm(!confirm)}>
        {confirm ? t("取消") : t("重置判断")}
      </button>
    </div>
    {!confirm && health && <div className="cete_feedback_health">
      {!!health.caution && <span>{t("{count} 项需重新核对", { count: health.caution })}</span>}
      {!!health.limited && <span>{t("{count} 项缺少第二位验收人佐证", { count: health.limited })}</span>}
      {!!health.supported && <span>{t("{count} 项获多方佐证", { count: health.supported })}</span>}
    </div>}
    {confirm ? <div>
      <span>{t("清除这条记忆当前版本的全部判断反馈？保留原文与验收记录。")}</span>
      <button type="button" className="cete_memory_link" disabled={busy} onClick={reset}>{t("确认清除")}</button>
    </div> : <div className="cete_judgment_counts">
      {rows.map(([label,count]) => count ? <span key={label}>{label} <b>{count}</b></span> : null)}
      <span>{t("近 30 天 · 按成员和请求分别生效")}</span>
    </div>}
    {error && <Notice tone="error">{t("操作失败，请刷新后重试。")}</Notice>}
  </div>
}
