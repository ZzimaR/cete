import type { ReactNode } from 'react'
import { readPlan } from '@cete/contracts/plan.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { SafeMarkdown, type WorkspaceLinks } from '../../components/markdown/markdown.tsx'
import { t } from '../../i18n/index.ts'

/** A plan to agree on. Text without a plan in it reads like any other reply. */
export function PlanCard({ text, workspace, onStart, caret }: {
  text: string
  workspace?: WorkspaceLinks
  /** Set while the user can still accept this plan. */
  onStart?: () => void
  caret?: ReactNode
}) {
  const plan = readPlan(text)
  if (!plan) return <><SafeMarkdown workspace={workspace} text={text} />{caret}</>
  return <>
    {plan.intro && <SafeMarkdown workspace={workspace} text={plan.intro} />}
    <section className="cete_plan" aria-label={t("Plan")}>
      <header><Icon name="plan" size={16} /><strong>{plan.title}</strong><span>{t("Plan")}</span></header>
      <div className="cete_plan_body"><SafeMarkdown workspace={workspace} text={plan.body} />{caret}</div>
      {onStart && <footer>
        <button type="button" className="cete_btn cete_btn_primary" onClick={onStart}>{t("Start on the plan")}</button>
        <span>{t("Reply to change the plan.")}</span>
      </footer>}
    </section>
  </>
}
