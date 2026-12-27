import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'

export function NeedMark({ need }: { need: 'approval' | 'failed' }) {
  const label = need === 'approval' ? t("等你批准") : t("回复失败")
  return <span className="cete_need" data-need={need} role="img" aria-label={label} title={label}><Icon name={need === 'approval' ? 'ask' : 'alert'} size={15} strokeWidth={2} /></span>
}
