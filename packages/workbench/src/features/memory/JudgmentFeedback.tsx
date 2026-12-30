import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { ContextTrace, MemoryRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export function JudgmentNote({ source }: { source: NonNullable<ContextTrace['judgmentSource']> }) {
  const label = {
    conflict: t("Feedback conflicts on this request. The record is withheld pending fresh evidence."),
    accepted: t("At least two reviewers supported this judgment."),
    returned: t("The previous delivery was returned. The related record was excluded."),
    misused: t("You reported a misuse of this memory. It was excluded."),
    quiet: t("Skipped clarification as requested. Previous answers were not reused."),
    needed: t("Your input helped last time. Fresh evidence is needed."),
    cache: t("Reused a recent judgment. The answer is generated anew."),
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
    {saved && <span role="status">{t("Feedback saved. Identical requests will need fresh evidence.")}</span>}
    {error && <Notice tone="error">{t("Failed. Refresh and retry.")}</Notice>}
    <button type="button" className="cete_memory_link" disabled={busy}
      title={saved ? t("Undo this report only. Other feedback is preserved.") : t("This member will recheck the memory in this session. The original is preserved.")}
      onClick={submit}>{saved ? t("Undo report") : t("Report misuse")}</button>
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
    [t("review::Supported"), counts.accepted], [t("Returned in review"), counts.returned],
    [t("Misuses"), counts.misused], [t("Helpful questions"), counts.needed], [t("Skipped questions requested"), counts.quiet],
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
      <span><Icon name="history" size={14} />{t("Judgment feedback")}</span>
      <button type="button" className="cete_memory_link" disabled={busy} onClick={() => setConfirm(!confirm)}>
        {confirm ? t("Cancel") : t("Reset feedback")}
      </button>
    </div>
    {!confirm && health && <div className="cete_feedback_health">
      {!!health.caution && <span>{t("Recheck needed · {count}", { count: health.caution })}</span>}
      {!!health.limited && <span>{t("Awaiting a second reviewer · {count}", { count: health.limited })}</span>}
      {!!health.supported && <span>{t("Supported by multiple reviewers · {count}", { count: health.supported })}</span>}
    </div>}
    {confirm ? <div>
      <span>{t("Clear all judgment feedback for this version? The original and review history are preserved.")}</span>
      <button type="button" className="cete_memory_link" disabled={busy} onClick={reset}>{t("Confirm reset")}</button>
    </div> : <div className="cete_judgment_counts">
      {rows.map(([label,count]) => count ? <span key={label}>{label} <b>{count}</b></span> : null)}
      <span>{t("Last 30 days · Per member and request")}</span>
    </div>}
    {error && <Notice tone="error">{t("Failed. Refresh and retry.")}</Notice>}
  </div>
}
