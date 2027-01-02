import { useEffect, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { studioCatalog, studioWorkflows, type StudioRun } from '@cete/contracts/studios.ts'
import { ceteApi } from '../../api/index.ts'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { getLocale, t } from '../../i18n/index.ts'

const stageTitles: Record<string, string> = {
  'research_plan.md': 'Research plan', 'inventory.md': 'Source inventory', 'screening.md': 'Eligibility screening',
  'evidence.md': 'Evidence extraction', 'analysis/comparison.md': 'Comparative analysis', 'draft.md': 'First draft',
  'review.md': 'Independent review', 'report.md': 'Final report', 'analysis_plan.md': 'Analysis plan', 'quality.md': 'Data quality',
}

function FinalReport({ run }: { run: StudioRun }) {
  const [result, setResult] = useState('')
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    void ceteApi.studioResult(run, signal).then(text => {
      if (!signal.aborted) setResult(text)
    }).catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [run.id, revision])
  if (failed) return <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm"
    onClick={() => setRevision(n => n + 1)}>{t("Retry")}</button>}>{t("The studio report is temporarily unavailable.")}</Notice>
  return result ? <SafeMarkdown text={result} botMentions={false} /> : <span role="status">{t("Loading…")}</span>
}

/** Keep the work in the room, even after the first chat message replaces the welcome screen. */
export function StudioReport({ run, compact, bots, openTask }: {
  run: StudioRun; compact: boolean; bots: ReadonlyMap<string, PublicBotRecord>
  openTask: (taskId: string) => void
}) {
  const roles = studioCatalog[run.studio][getLocale()].roles
  const finished = run.status === 'completed'
  const draft = run.status === 'paused' || run.status === 'cancelled'
    ? run.candidateId ?? run.attempts.findLast(a => a.step === run.index && a.phase === 'work' && a.outcome === 'rejected')?.taskId
    : undefined
  return <details className="cete_studio_report" open={!compact}>
    <summary>{finished ? t('Final report') : t('Studio progress')}</summary>
    {finished ? <FinalReport run={run} /> : <ol className="cete_studio_plan">
      {studioWorkflows[run.studio].map(([file, owner, reviewer], i) => {
        const done = i < run.accepted.length
        const current = i === run.index && run.status !== 'cancelled'
        const reviewing = current && run.phase === 'review'
        const member = reviewing ? run.steps[i]?.reviewerId : run.steps[i]?.ownerId
        const role = roles[reviewing ? reviewer : owner]![0]
        const taskId = run.accepted[i]?.taskId ?? (i === run.index ? draft : undefined)
        const title = t(stageTitles[file]!)
        return <li key={file} aria-current={current ? 'step' : undefined}>
          <span aria-hidden="true">{done ? <Icon name="check" size={14} /> : i + 1}</span>
          {title}
          <small>{taskId ? <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost"
            aria-label={t("View task history for {stage}", { stage: title })} onClick={() => openTask(taskId)}>
            {done ? t('studio::Reviewed') : t('Unapproved draft')}<Icon name="arrowRight" size={14} />
          </button> : (member && bots.get(member)?.name) || role}</small>
        </li>
      })}
    </ol>}
  </details>
}
