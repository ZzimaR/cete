import type { MemoryGap, MemoryUse } from '@cete/contracts/memory-use.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { t } from '../../i18n/index.ts'

type Guidance = MemoryUse | MemoryGap

function explanation(reason: Guidance['reason']) {
  switch (reason) {
    case 'agreement': return t("本次要求优先")
    case 'supported': return t("当前版本有独立验收佐证")
    case 'durable': return t("本次查询的是稳定事实")
    case 'historical': return t("仅用于回顾历史")
    case 'disputed': return t("此前出现过误用或退回，需核对适用范围")
    case 'condition': return t("先核对例外条件")
    case 'excerpt': return t("仅加载了片段，需核对原文")
    case 'inference': return t("结合本次材料验证")
    case 'observation': return t("历史记录不能证明现状")
    case 'conflict': return t("存在分歧或待确认的修改，已暂停引用")
    case 'current': return t("缺少最新依据，已排除旧记录")
  }
}

export function MemoryUseHint({ advice, brief }: { advice: Guidance; brief?: boolean }) {
  const { action, reason } = advice
  const title = explanation(reason)
  return <span className="cete_use_hint" title={title}>
    <span className="cete_use_label" data-action={action}>
      <Icon name={action === 'use' ? 'check' : action === 'ask' ? 'users' : 'search'} size={13} />
      {reason === 'agreement' ? t("默认约定") : action === 'use' ? t("可直接用") : action === 'ask' ? t("需向你求证") : t("需核对")}
    </span>
    {!brief && <span>{title}</span>}
  </span>
}
