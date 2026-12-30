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
  if (/\s/.test(key)) return t("密钥中间有空格或换行，请重新复制。")
  if (id === official && !key.startsWith('sk-')) return t("DeepSeek 密钥以 sk- 开头，请检查是否复制了别的内容。")
  return t("密钥长度或字符不对，请重新复制完整的密钥。")
}

export function testNote(result: TestConnectionResult) {
  const count = result.models?.length ?? 0
  switch (result.status) {
    case 'listed': return t("连接成功，获取到 {count} 个模型", { count })
    case 'unlisted': return t("已连接（{count} 个可用模型），列表中没有当前模型，请在下方选择或核对模型 ID。", { count })
    case 'unsupported': return t("此接口未提供模型列表，无法验证连接。可手动填写模型 ID。")
    case 'rejected': return t("服务商拒绝了这个密钥。请确认密钥有效，并且属于所选服务商。")
    default: return t("连接失败，请检查接口地址、密钥和网络。")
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
  const wrong = apiKey ? keyProblem(id, apiKey) : t("请先填写 API 密钥。")
  if (wrong) return { problem: wrong }
  let models: string[] = []
  if (!force) {
    const result: TestConnectionResult = await window.ceteDesktop.testConnection({ provider: id, apiKey }).catch(() => ({ status: 'failed' }))
    if (result.status === 'rejected' || result.status === 'failed') return { problem: testNote(result), untested: result.status === 'failed' }
    models = result.models ?? []
  }
  const enabled = choose ? suggestedModels(models, providers[id].model) : []
  try {
    await window.ceteDesktop.saveSettings({ updateProvider: { id, apiKey, ...(models.length ? { models } : {}), ...(enabled.length ? { enabled } : {}) } })
    return {}
  } catch {
    return { problem: t("未能保存密钥，请重试。") }
  }
}
