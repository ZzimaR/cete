import { BUTLER_ID, BUTLER_NAME } from '@cete/contracts/butler.ts'
import { starters } from '@cete/contracts/starters.ts'
import type { Language } from '@cete/contracts/language.ts'
import { formatNotice } from '@cete/contracts/notice.ts'
import { zh } from './zh-strings.ts'
import { enContracts } from './en-contracts.ts'

const CONTEXT_PREFIX = /^[a-z][a-z0-9_-]*::/

export function stripContext(key: string): string {
  return key.replace(CONTEXT_PREFIX, '')
}

const catalogs: Partial<Record<Language, Record<string, string>>> = { zh }

/** Translate an English source key for a specific surface, regardless of the renderer's locale. */
export function tFor(language: Language, key: string, params?: Record<string, string | number>): string {
  const catalog = catalogs[language]
  return formatNotice({ key, params }, source =>
    catalog && Object.hasOwn(catalog, source) ? catalog[source]! : stripContext(source))
}

// A restored Butler keeps its role but has a new history ID.
export function builtInProfileId(profile: { id: string; canManageBots?: boolean }) {
  return profile.canManageBots ? BUTLER_ID : profile.id
}

/** Keep user-defined names and names attached to old messages as authored. */
export function botNameFor(language: Language, id: string | undefined, name: string, profile?: { id: string; canManageBots?: boolean }) {
  if (language !== 'en') return name
  const key = profile && profile.id === id ? builtInProfileId(profile) : id
  if ((key === BUTLER_ID && name === BUTLER_NAME) || starters.some(item => item.id === key && item.name === name)) {
    return enContracts[name] ?? name
  }
  return name
}
