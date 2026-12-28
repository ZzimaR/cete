import { t } from '../../i18n/index.ts'

export function readChannelGroups(): Map<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem('cete.channelGroups') ?? '[]')
    return new Map(stored.filter((row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string'))
  } catch { return new Map() }
}

export function channelGroupName(groups: ReadonlyMap<string, string>, roomId: string) {
  return groups.get(roomId) || t("已有群聊")
}
