import type { DesktopSettings, TestConnectionResult } from '@cete/contracts/desktop.ts'
import { harnessIdOf, pluginProviderId, type PluginHarnessState } from '@cete/contracts/plugins.ts'
import {
  isBuiltInProvider, isPluginProviderId, official, providers, suggestedModels, validKey, type BuiltInProviderId, type CustomProvider, type ProviderId,
} from '@cete/contracts/providers.ts'
import { t } from '../../i18n/index.ts'

export function providerName(
  id: ProviderId,
  customProviders?: readonly CustomProvider[],
  pluginHarnesses?: readonly PluginHarnessState[],
) {
  if (isBuiltInProvider(id)) return t(providers[id].name)
  if (isPluginProviderId(id)) {
    const harnessId = harnessIdOf(id)
    return pluginHarnesses?.find(item => item.id === harnessId)?.name ?? harnessId ?? id
  }
  return customProviders?.find(item => item.id === id)?.name ?? id
}

/** Say what is wrong with the shape of a key before sending it anywhere. */
export function keyProblem(id: ProviderId, key: string) {
  if (validKey(id, key)) return ''
  if (/\s/.test(key)) return t("The key contains a space or line break. Copy it again.")
  if (id === official && !key.startsWith('sk-')) return t("DeepSeek keys start with sk-. Check that you copied the key itself.")
  return t("The key has the wrong length or characters. Copy the full key again.")
}

export function testNote(result: TestConnectionResult) {
  const count = result.models?.length ?? 0
  switch (result.status) {
    case 'listed': return t("Connected — {count} models found", { count })
    case 'unlisted': return t("Connected ({count} models), but the current model is not listed. Pick one below or verify the ID.", { count })
    case 'unsupported': return t("This endpoint did not provide a model list. Connection unverified. You can enter a model ID manually.")
    case 'rejected': return t("The provider rejected this key. Check that it is active and belongs to the selected provider.")
    default: return t("Connection failed. Check the endpoint URL, key, and network.")
  }
}

/** Where each provider hands out keys. */
export const keyPages: Record<BuiltInProviderId, string> = {
  'deepseek-official': 'https://platform.deepseek.com/api_keys',
  moonshot: 'https://platform.moonshot.cn/console/api-keys',
  qwen: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
  zhipu: 'https://open.bigmodel.cn/usercenter/apikeys',
  minimax: 'https://platform.minimax.cn/user-center/basic-information/interface-key',
  siliconflow: 'https://cloud.siliconflow.cn/account/ak',
  anthropic: 'https://platform.claude.com/settings/keys',
  chatgpt: 'https://chatgpt.com/settings/usage',
  antigravity: 'https://antigravity.google/download',
  openai: 'https://platform.openai.com/api-keys',
  gemini: 'https://aistudio.google.com/apikey',
  groq: 'https://console.groq.com/keys',
  openrouter: 'https://openrouter.ai/settings/keys',
}

/** Providers that can answer now. Custom ones may work without a key. */
export function connectedProviders(settings: DesktopSettings): ProviderId[] {
  return [
    ...(Object.keys(providers) as BuiltInProviderId[]).filter(id => settings.configuredProviders[id]),
    ...(settings.pluginHarnesses ?? []).filter(h => h.enabled && h.models.length > 0).map(h => pluginProviderId(h.id)),
    ...settings.customProviders.map(item => item.id),
  ]
}

/** Check the shape of a key, test it, then save it. `force` keeps a key that could not be tested. */
export async function connectProvider(id: BuiltInProviderId, raw: string, force: boolean, choose: boolean):
  Promise<{ problem?: string; untested?: boolean }> {
  const apiKey = raw.trim()
  const wrong = apiKey ? keyProblem(id, apiKey) : t("Enter an API key first.")
  if (wrong) return { problem: wrong }
  let effortCatalog: TestConnectionResult['effortCatalog']
  let models: string[] = []
  if (!force) {
    const result: TestConnectionResult = await window.ceteDesktop.testConnection({ provider: id, apiKey }).catch(() => ({ status: 'failed' }))
    if (result.status === 'rejected' || result.status === 'failed') return { problem: testNote(result), untested: result.status === 'failed' }
    effortCatalog = result.effortCatalog ?? {}
    models = result.models ?? []
  }
  const enabled = choose ? suggestedModels(models, providers[id].model) : []
  try {
    await window.ceteDesktop.saveSettings({ updateProvider: { id, apiKey, ...(models.length ? { models, effortCatalog } : {}), ...(enabled.length ? { enabled } : {}) } })
    return {}
  } catch {
    return { problem: t("Could not save the key. Try again.") }
  }
}
