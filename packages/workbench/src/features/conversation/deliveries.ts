import { lastBlockedOperation } from '@cete/contracts/permissionIssues.ts'
import { readPlan } from '@cete/contracts/plan.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'
import type { StreamingDraft } from './useRunStream.ts'

type Item = MessageRecord | StreamingDraft

export function deliveryOf(msg: MessageRecord) {
  if (msg.role === 'bot' && msg.taskReceipt && msg.status === 'done' &&
      msg.delivery?.taskId && msg.notice?.params?.id === msg.delivery.taskId) return msg.delivery
}

/** Only adjacent submissions to the same request can share a disclosure.
 * Keep actionable turns and the history boundary in the main conversation. */
export function groupDeliveries(items: readonly Item[], upToSeq?: number, suggestions?: ReadonlyMap<string, unknown>) {
  const rows: (Item | MessageRecord[])[] = []
  for (const item of items) {
    if ('startedAt' in item || deliveryOf(item)?.kind !== 'contribution' ||
        item.outdatedBasis || item.reviewLimited || item.plan || item.error ||
        suggestions?.has(item.id) || lastBlockedOperation(item.steps ?? [])) {
      rows.push(item)
      continue
    }
    const prior = rows.at(-1)
    const group = item.delivery?.groupId
    if (group && Array.isArray(prior) && prior[0]?.delivery?.groupId === group &&
        (upToSeq === undefined || (prior[0].seq > upToSeq) === (item.seq > upToSeq))) {
      prior.push(item)
    } else rows.push([item])
  }
  return rows
}

/** Show the author's own introduction or opening paragraph. Never infer a conclusion. */
export function reportPreview(text: string) {
  const heading = readPlan(text)
  const opening = heading ? heading.intro || heading.body : text
  return { title: heading?.title, excerpt: opening.trim().split(/\r?\n\s*\r?\n/, 1)[0] }
}

/** Quotes, inbox entries and memory sources can point to a folded contribution. */
export function revealContribution(node: HTMLElement) {
  if (!node.matches('details.cete_contribution')) return
  const group = node.closest<HTMLDetailsElement>('.cete_contributions')
  if (group) group.open = true
  node.setAttribute('open', '')
}
