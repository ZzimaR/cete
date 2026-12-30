import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'

/** Keep a provider's unversioned choices in their original order. A version is not a price or a quality score. */
export function newestFirst<T>(models: T[], id: (model: T) => string) {
  const version = (key: string) => /^(?:gpt-|deepseek-v)(\d+)(?:\.(\d+))?(?:-|$)/i.exec(key)
  return models.toSorted((a, b) => {
    const left = version(id(a)), right = version(id(b))
    if (!left || !right) return Number(!!right) - Number(!!left)
    return Number(right[1]) - Number(left[1]) || Number(right[2] ?? 0) - Number(left[2] ?? 0)
  })
}

export function modelLabel(id: string): string {
  switch (id.toLowerCase()) {
    case 'deepseek-flash': return 'DeepSeek Flash'
    case 'deepseek-v4-flash': return 'DeepSeek V4 Flash'
    case 'deepseek-v4-pro': return 'DeepSeek V4 Pro'
    case 'deepseek-chat': return 'DeepSeek Chat'
    case 'deepseek-reasoner': return 'DeepSeek Reasoner'
    default: return id
  }
}

/** Prefer the short name used across the app. Fall back to the one the provider gives. */
export function modelName(model: { id: string; name: string }): string {
  const label = modelLabel(model.id)
  return label === model.id ? model.name : label
}

/** Menus with more models than this get a search box. */
export const LONG_MODEL_LIST = 8

/** Every typed word has to appear in the model or its provider. */
export function matchesModel(model: { id: string; name: string; providerName: string }, query: string) {
  const text = [model.id, modelName(model), model.providerName, t(model.providerName)].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

/** Models are listed but none of them can be used yet. */
export function modelsUnavailable(status: CeteStatusSnapshot | null | undefined) {
  return Boolean(status?.models.length && status.models.every(model => model.available === false))
}
