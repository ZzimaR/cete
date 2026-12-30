import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'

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

/** The name the user or the provider gave it. Many providers only repeat the ID. */
export function modelName(model: { id: string; name: string }): string {
  return model.name === model.id ? modelLabel(model.id) : model.name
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
