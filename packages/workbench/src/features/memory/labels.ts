import type { MemoryType } from '@cete/contracts/types.ts'
import { localize } from '../../i18n/index.ts'

export const TYPE_LABELS: Record<MemoryType, string> = localize({
  preference: 'Preference',
  fact: 'Fact',
  decision: 'Decision',
  constraint: 'Constraint',
  summary: 'Summary',
})
