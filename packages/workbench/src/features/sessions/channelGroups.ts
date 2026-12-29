const groupsKey = 'cete.channelGroups'
/** Older versions could save the name shown for rooms without a group. */
const oldUngrouped = ['已有群聊', 'Existing rooms']

/** The group chosen for each room. It only tidies this sidebar. */
export function readChannelGroups(): Map<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem(groupsKey) ?? '[]')
    return new Map(stored.filter((row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string' &&
      row[1] && !oldUngrouped.includes(row[1])))
  } catch { return new Map() }
}

export function saveChannelGroups(groups: ReadonlyMap<string, string>) {
  try { localStorage.setItem(groupsKey, JSON.stringify([...groups])) } catch { /* In-memory only. */ }
}

/** Rooms by group. Those without one come first, under an empty name. */
export function roomsByGroup<T extends { id: string }>(groups: ReadonlyMap<string, string>, rooms: readonly T[]) {
  const result = new Map<string, T[]>()
  for (const room of rooms) {
    const name = groups.get(room.id) ?? ''
    result.set(name, [...(result.get(name) ?? []), room])
  }
  return [...result].sort(([a], [b]) => Number(Boolean(a)) - Number(Boolean(b)))
}
