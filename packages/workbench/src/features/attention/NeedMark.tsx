import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'

export type Need = 'approval' | 'failed' | 'task'

export function NeedMark({ need }: { need: Need }) {
  const label = need === 'approval' ? t("等你批准") : need === 'task' ? t("有任务等你处理") : t("回复失败")
  return <span className="cete_need" data-need={need} role="img" aria-label={label} title={label}><Icon name={need === 'failed' ? 'alert' : 'ask'} size={15} strokeWidth={2} /></span>
}
