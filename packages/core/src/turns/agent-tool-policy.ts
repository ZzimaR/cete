import type { BotRecord } from '@cete/contracts/types.ts'

export function getDeniedAgentTools(bot: Pick<BotRecord, 'canManageBots' | 'deniedTools' | 'permissionPreset'>): string[] {
  return [
    ...(bot.canManageBots ? [] : ['cete_bot_manage']),
    ...(bot.permissionPreset === 'read-only' ? ['write', 'edit'] : []),
    ...(bot.deniedTools ?? []),
  ]
}
