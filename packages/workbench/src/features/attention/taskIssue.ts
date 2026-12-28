import type { TaskIssue } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'

export function issueText(item: TaskIssue): string {
  switch (item.reason) {
    case 'answer': return t("等你答复")
    case 'review': return t("待验收 {count} 分钟", { count: item.minutes })
    case 'plan': return t("等待方案 {count} 分钟", { count: item.minutes })
    case 'missing': return t("成员已离群")
    case 'review_interrupted': return t("验收中断，已保留原稿")
    case 'verification': return t("验收未通过，已暂停")
    case 'interrupted': return t("执行中断，已暂停")
    case 'file_conflict': return t("文件冲突，已暂停")
  }
}
