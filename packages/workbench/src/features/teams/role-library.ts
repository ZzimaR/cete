import type { SEA_CREATURE_PRESETS } from '@cete/contracts/avatars.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import type { TeamDraft } from '@cete/contracts/types.ts'
import type { CategoryId, RoleId, TeamBriefs, TeamPreset } from '@cete/contracts/teams.ts'
import { t } from '../../i18n/index.ts'

export { categories, teams, type CategoryId, type RoleId, type TeamPreset } from '@cete/contracts/teams.ts'
export type Role = TeamDraft['roles'][number]

export const specialties = {
  coordinator: { category: 'engineering', avatar: 'blue-whale', output: 'Work plan and delivery checklist', keywords: 'project management delegation progress' },
  developer: { category: 'engineering', avatar: 'octopus', output: 'Implementation and verification notes', keywords: 'code programming debugging fixes' },
  tester: { category: 'engineering', avatar: 'pufferfish', output: 'Reproduction steps and regression tests', keywords: 'testing regression reproduction QA' },
  reviewer: { category: 'engineering', avatar: 'orca', output: 'Independent review findings', keywords: 'code review audit acceptance' },
  researcher: { category: 'research', avatar: 'narwhal', output: 'Sources and supporting evidence', keywords: 'literature references fact checking' },
  analyst: { category: 'research', avatar: 'dolphin', output: 'Calculations and result tables', keywords: 'data analysis statistics processing metrics' },
  editor: { category: 'writing', avatar: 'jellyfish', output: 'Edited copy and facts to check', keywords: 'writing editing proofreading revision' },
  product: { category: 'product', avatar: 'humpback', output: 'Product brief and acceptance examples', keywords: 'product management requirements PRD' },
  ux: { category: 'product', avatar: 'beluga', output: 'State table and interaction flows', keywords: 'interface prototype interaction UI UX' },
  docs: { category: 'writing', avatar: 'sperm-whale', output: 'Step-by-step guide and release notes', keywords: 'manual tutorial documentation README' },
  'video-editor': { category: 'video', avatar: 'octopus', output: 'Transcript cut list and transitions', keywords: 'video editing cut plan transcript subtitles timecodes' },
  'video-script': { category: 'video', avatar: 'jellyfish', output: 'Shot script and pickup list', keywords: 'video script storyboarding shorts filming narration' },
  'data-quality': { category: 'research', avatar: 'pufferfish', output: 'Flagged rows and validation rules', keywords: 'data cleaning spreadsheet deduplication Excel CSV' },
  'daily-qa': { category: 'daily', avatar: 'beluga', output: 'Short answer and practical steps', keywords: 'everyday questions how to explain compare options' },
  'daily-planner': { category: 'daily', avatar: 'dolphin', output: 'Day plan and fallbacks', keywords: 'daily schedule time management itinerary travel errands chores' },
} as const satisfies Record<RoleId, {
  category: CategoryId
  avatar: keyof typeof SEA_CREATURE_PRESETS
  output: string
  keywords: string
}>

// Resolve translations only when creating a draft, so changing locale also changes its content.
export function makeRole(id: RoleId): Role {
  const item = ROLE_TEMPLATES.find(template => template.id === id)!
  return {
    name: t(item.name), avatarPreset: specialties[id].avatar, mode: item.mode,
    description: t(item.description), systemPrompt: t(item.prompt),
  }
}

export function teamBrief(team: TeamPreset, id: RoleId) {
  const briefs: TeamBriefs = 'briefs' in team ? team.briefs : {}
  return briefs[id]
}

export function makeTeam(team: TeamPreset): TeamDraft {
  const modes: Partial<Record<RoleId, Role['mode']>> | undefined = 'roleModes' in team ? team.roleModes : undefined
  return {
    name: t(team.title), description: t(team.goal), channelMemory: t(team.agreement),
    roles: team.ids.map(id => {
      const role = makeRole(id)
      role.mode = modes?.[id] ?? role.mode
      const brief = teamBrief(team, id)
      return brief ? { ...role, name: brief.name ? t(brief.name) : role.name,
        description: t(brief.description), systemPrompt: t(brief.prompt) } : role
    }),
    roomMode: team.mode,
  }
}
