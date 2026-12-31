import type { PlanState, PlanStates } from './desktop.ts'

/** Only the installation registry constructs these IDs. Profiles and market templates cannot add providers. */
export type PlanId = string & { readonly __planId: unique symbol }
export type PlanLogo = { light: string; dark?: string }
export type PlanText = { en: string; zh: string }
export type PluginSurface = 'page' | 'panel' | 'dialog'
export type ViewManifest = {
  apiVersion: 1
  id: string
  version: string
  name: string
  mode: 'view'
  description: PlanText
  views: readonly PluginSurface[]
}
export type ViewItem = { manifest: ViewManifest; installed: boolean }
export type PlanManifest = {
  views?: readonly PluginSurface[]
  issuer?: string
  apiVersion: 1
  id: PlanId
  name: string
  version: string
  quotaSource: string
  legacyProfile?: boolean
  mode: 'account' | 'local'
  url: string
  link: string
  logo?: PlanLogo
  badge?: { image: string; staticImage: string; logo?: PlanLogo }
  contextWindow?: number
  metaKey?: string
  limitMessage?: string
  loginMessage?: string
  copy: Record<string, PlanText>
}

const registry = new Map<string, PlanManifest>()
const quotas = new Map<string, PlanManifest>()
export const planFor = (id?: string) => id ? registry.get(id) : undefined
export const quotaPlan = (source: string) => quotas.get(source)
export const planList = () => [...registry.values()]
export const isPlan = (id: unknown): id is PlanId => typeof id === 'string' && registry.has(id)
export const accountPlan = (id?: string) => planFor(id)?.mode === 'account'
export const localPlan = (id?: string) => planFor(id)?.mode === 'local'
export const planConnected = (state?: PlanState) => Boolean(state?.active || state?.connected)
export const activePlans = (states?: PlanStates) => planList().filter(plan => planConnected(states?.[plan.id]))

export function validateManifest(plan: PlanManifest | ViewManifest) {
  const valid = (s: string) => typeof s === 'string' && /^[a-z][a-z0-9_]{0,31}$/.test(s) && !Object.hasOwn(Object.prototype, s)
  const https = (s: string) => {
    const url = URL.parse(s)
    return url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
  }
  const artwork = (logo: PlanLogo | undefined) => !logo || [logo.light, logo.dark ?? logo.light].every(value =>
    typeof value === 'string' && value.startsWith('data:image/svg+xml;charset=utf-8,') && value.length <= 64 * 1024)
  const image = (value: string) => typeof value === 'string' && value.length <= 32 * 1024 && value.startsWith('<svg ')
  if (!plan || plan.apiVersion !== 1 || !valid(plan.id)
      || plan.views && (!Array.isArray(plan.views) || !plan.views.every(v => ['page', 'panel', 'dialog'].includes(v)))
      || typeof plan.name !== 'string' || !plan.name.trim() || !/^\d+\.\d+\.\d+$/.test(plan.version)
      || plan.views && new Set(plan.views).size !== plan.views.length) throw Error('Invalid plugin manifest')
  if (plan.mode === 'view') {
    if (!plan.views?.length || typeof plan.description?.en !== 'string' || typeof plan.description?.zh !== 'string') {
      throw Error('Missing view metadata')
    }
    return
  }
  if (!valid(plan.quotaSource) || plan.issuer && (!https(plan.issuer) || new URL(plan.issuer).origin !== plan.issuer)
      || !plan.copy || !Object.values(plan.copy).every(item => item && typeof item.en === 'string' && typeof item.zh === 'string')
      || !artwork(plan.logo) || !artwork(plan.badge?.logo)
      || plan.badge && !(image(plan.badge.image) && image(plan.badge.staticImage))
      || !https(plan.link) || !(plan.mode === 'local' ? !plan.url : plan.mode === 'account' && https(plan.url))
      || plan.metaKey && !valid(plan.metaKey)) throw Error('Invalid or duplicate plan')
}

export function registerManifest(plan: PlanManifest) {
  validateManifest(plan)
  if (registry.has(plan.id) || quotas.has(plan.quotaSource)) throw Error('Duplicate plan')
  registry.set(plan.id, plan)
  quotas.set(plan.quotaSource, plan)
}
