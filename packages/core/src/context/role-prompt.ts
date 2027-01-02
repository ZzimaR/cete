import { BUTLER_SYSTEM_PROMPT, LEGACY_BUTLER_PROMPT } from '@cete/contracts/butler.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { starters } from '@cete/contracts/starters.ts'
import { teams } from '@cete/contracts/teams.ts'
import type { BotRecord } from '@cete/contracts/types.ts'

const defaults = new Map<string, string>([
  [BUTLER_SYSTEM_PROMPT.zh, BUTLER_SYSTEM_PROMPT.en],
  ...ROLE_TEMPLATES.map(role => [role.prompt, role.en.prompt] as const),
  ...starters.flatMap(starter => 'prompt' in starter ? [[starter.prompt.zh, starter.prompt.en] as const] : []),
  ...teams.flatMap(team => 'briefs' in team ? Object.values(team.briefs).map(brief => [brief.prompt, brief.en.prompt] as const) : []),
])

/** Catalog prompts are localized for editing. Use their English source in turns. */
export function rolePrompt(speaker: Pick<BotRecord, 'canManageBots' | 'systemPrompt'>): string {
  const saved = speaker.systemPrompt.trim()
  if (speaker.canManageBots && (!saved || saved === LEGACY_BUTLER_PROMPT)) return BUTLER_SYSTEM_PROMPT.en
  return defaults.get(saved) ?? speaker.systemPrompt
}
