import type { AvatarState } from '../../components/avatars/avatars.tsx'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

export type Need = 'approval' | 'failed' | 'task'

export function NeedMark({ need }: { need: Need }) {
  const label = need === 'approval' ? t("等你批准") : need === 'task' ? t("有任务等你处理") : t("回复失败")
  const icon = need === 'failed' ? 'alert' : need === 'approval' ? 'shield' : 'ask'
  return <span className="cete_need" data-need={need} role="img" aria-label={label} title={label}><Icon name={icon} size={15} strokeWidth={2} /></span>
}

export type BotStateFor = (id: string) => {
  state: AvatarState
  label?: string
  /** The user has to act, or should know that a reply failed. */
  need?: Need
  /** Already seen, shown in place of the message preview. */
  note?: string
}
