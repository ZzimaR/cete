import type { PlanManifest } from '@cete/contracts/plans.ts'
import { getLocale } from '../../i18n/index.ts'

export function planText(plan: PlanManifest | undefined, key: string) {
  const text = plan?.copy[key]
  return text?.[getLocale()] ?? text?.en ?? ''
}
