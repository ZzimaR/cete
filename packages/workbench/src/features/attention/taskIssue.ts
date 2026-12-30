import type { TaskIssue } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'

export function issueText(item: TaskIssue): string {
  switch (item.reason) {
    case 'answer': return t("Awaiting your answer")
    case 'review': return t("Review pending for {count} min", { count: item.minutes })
    case 'plan': return t("Plan pending for {count} min", { count: item.minutes })
    case 'missing': return t("Member left the room")
    case 'review_interrupted': return t("Review interrupted · Draft saved")
    case 'verification': return t("Paused after verification failed")
    case 'interrupted': return t("Paused after interruption")
    case 'file_conflict': return t("Paused due to a file conflict")
  }
}
