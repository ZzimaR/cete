import { useEffect, useState } from 'react'
import type { GoalRecord } from '@cete/contracts/goals.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { studioCatalog, studioWorkflows } from '@cete/contracts/studios.ts'
import { ceteApi } from '../../api/index.ts'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { getLocale, t } from '../../i18n/index.ts'

const stageTitles: Record<string, string> = {
  'research_plan.md': '研究计划', 'inventory.md': '资料清单', 'screening.md': '文献筛选',
  'evidence.md': '证据提取', 'analysis/comparison.md': '对照分析', 'draft.md': '报告初稿',
  'review.md': '独立复核', 'report.md': '最终报告', 'analysis_plan.md': '分析计划', 'quality.md': '数据质量',
}

function FinalReport({ goal }: { goal: GoalRecord }) {
  const [result, setResult] = useState('')
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    void ceteApi.studioResult(goal, signal).then(text => {
      if (!signal.aborted) setResult(text)
    }).catch(() => { if (!signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [goal.id, revision])
  if (failed) return <Notice tone="error" actions={<button type="button" className="cete_btn cete_btn_sm"
    onClick={() => setRevision(n => n + 1)}>{t("重试")}</button>}>{t("暂时无法读取工作室报告。")}</Notice>
  return result ? <SafeMarkdown text={result} botMentions={false} /> : <span role="status">{t("加载中…")}</span>
}

/** Keep the work in the room, even after the first chat message replaces the welcome screen. */
export function StudioReport({ goal, compact, bots, openTask }: {
  goal: GoalRecord; compact: boolean; bots: ReadonlyMap<string, PublicBotRecord>
  openTask: (taskId: string) => void
}) {
  if (!goal.studio) return null
  const roles = studioCatalog[goal.studio][getLocale()].roles
  const finished = goal.status === 'completed'
  const draft = goal.status === 'paused' || goal.status === 'cancelled'
    ? goal.candidateId ?? goal.attempts.findLast(a => a.step === goal.index && a.phase === 'work' && a.outcome === 'rejected')?.taskId
    : undefined
  return <details className="cete_studio_report" open={!compact}>
    <summary>{finished ? t('最终报告') : t('工作室进度')}</summary>
    {finished ? <FinalReport goal={goal} /> : <ol className="cete_studio_plan">
      {studioWorkflows[goal.studio].map(([file, owner, reviewer], i) => {
        const done = i < goal.accepted.length
        const current = i === goal.index && goal.status !== 'cancelled'
        const reviewing = current && goal.phase === 'review'
        const member = reviewing ? goal.steps[i]?.reviewerId : goal.steps[i]?.ownerId
        const role = roles[reviewing ? reviewer : owner]![0]
        const taskId = goal.accepted[i]?.taskId ?? (i === goal.index ? draft : undefined)
        const title = t(stageTitles[file]!)
        return <li key={file} aria-current={current ? 'step' : undefined}>
          <span aria-hidden="true">{done ? <Icon name="check" size={14} /> : i + 1}</span>
          {title}
          <small>{taskId ? <button type="button" className="cete_btn cete_btn_sm cete_btn_ghost"
            aria-label={t("查看{stage}的任务记录", { stage: title })} onClick={() => openTask(taskId)}>
            {done ? t('已通过复核') : t('未验收草稿')}<Icon name="arrowRight" size={14} />
          </button> : (member && bots.get(member)?.name) || role}</small>
        </li>
      })}
    </ol>}
  </details>
}
