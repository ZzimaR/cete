import type { MemoryType } from '@cete/contracts/types.ts'
import { localize } from '../../i18n/index.ts'

export const TYPE_LABELS: Record<MemoryType, string> = localize({
  preference: '偏好',
  fact: '事实',
  decision: '决策',
  constraint: '约束',
  summary: '摘要',
})
