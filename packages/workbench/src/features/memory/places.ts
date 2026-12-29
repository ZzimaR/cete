import type { MemoryRecord } from '@cete/contracts/types.ts'

/** Where a memory is used. The page shows one heading per place. */
export interface Place {
  key: string
  kind: 'everyone' | 'session' | 'dm' | 'agent' | 'room' | 'member'
  /** The agent or room that uses it. */
  ownerId?: string
  /** The project it is limited to. */
  projectId?: string
  /** The room a lesson applies in. */
  roomId?: string
  session?: MemoryRecord['sourceSession']
}

export function placeOf(item: MemoryRecord): Place {
  const ownerId = item.scopeId
  if (item.scope === 'user') return { key: 'everyone', kind: 'everyone' }
  const { projectId } = item
  const project = projectId ? ':' + projectId : ''
  if (item.scope === 'room') return { key: 'room:' + ownerId + project, kind: 'room', ownerId, projectId }
  if (item.sessionOnly) {
    return { key: `session:${ownerId}:${item.sourceSessionId ?? ''}`, kind: 'session', ownerId, session: item.sourceSession }
  }
  if (item.dmOnly) return { key: 'dm:' + ownerId + project, kind: 'dm', ownerId, projectId }
  if (item.lessonKind) {
    return { key: `member:${ownerId}:${item.sourceConversationId ?? ''}`, kind: 'member', ownerId, roomId: item.sourceConversationId }
  }
  return { key: 'agent:' + ownerId, kind: 'agent', ownerId }
}

/** Shared memories first, then each agent or room in list order with its places kept together. */
export function groupByPlace<T>(entries: readonly { item: MemoryRecord; value: T }[]) {
  const groups = new Map<string, { place: Place; values: T[] }>()
  const owners = new Map<string, number>()
  for (const { item, value } of entries) {
    const place = placeOf(item)
    const owner = place.ownerId ?? ''
    if (!owners.has(owner)) owners.set(owner, owners.size)
    const group = groups.get(place.key)
    if (!group) groups.set(place.key, { place, values: [value] })
    else {
      // The session title is missing when a source message was deleted.
      group.place.session ??= place.session
      group.values.push(value)
    }
  }
  const rank = ({ place }: { place: Place }) => place.kind === 'everyone' ? -1 : owners.get(place.ownerId ?? '')!
  return [...groups.values()].sort((a, b) => rank(a) - rank(b))
}
