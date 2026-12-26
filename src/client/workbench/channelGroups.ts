import { t } from '../i18n.ts'

export function readChannelGroups(): Map<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem('cete.channelGroups') ?? '[]')
    return new Map(stored.filter((row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'))
  } catch { return new Map() }
}

export function channelGroupName(groups: ReadonlyMap<string, string>, roomId: string) {
  return (groups.get(roomId) ??
    (['room-board', 'room-acceptance', 'room-discussion'].includes(roomId) ? t("鲸群议会") : '')) || t("已有群聊")
}
