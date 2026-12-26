/** Desktop endpoints are fixed in the application, never read from a profile or model output. */
export const providers = {
  'deepseek-official': { name: 'DeepSeek', url: 'https://api.deepseek.com', model: 'deepseek-flash' },
  moonshot: { name: 'Moonshot AI', url: 'https://api.moonshot.cn/v1', model: 'kimi-k3.1-pro' },
  qwen: { name: 'Alibaba Cloud (Beijing)', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  zhipu: { name: 'Zhipu AI', url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash' },
  siliconflow: { name: 'SiliconFlow', url: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen3-32B' },
  openai: { name: 'OpenAI', url: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  gemini: { name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-helium' },
  groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
} as const
export type ProviderId = keyof typeof providers
export const official = 'deepseek-official'
export function isProvider(value: unknown): value is ProviderId {
  return typeof value === 'string' && Object.hasOwn(providers, value)
}
export function validModel(id: ProviderId, model: string) {
  if (typeof model !== 'string') return false
  if (id === official) return ['deepseek-flash', 'deepseek-v4-pro'].includes(model)
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(model) && !model.includes('..')
}
