import type { AcpHarnessSpec } from '../runtime/acp.ts'
import { antigravityHarness, antigravityQuotaProvider } from './antigravity/index.ts'
import { chatgptQuotaProvider } from './chatgpt/quota.ts'
import { createQuotaHub } from './quota.ts'

/** Cached subscription quota hub backed by every registered built-in `QuotaProvider`. */
export const planUsage = createQuotaHub([chatgptQuotaProvider, antigravityQuotaProvider])

/** Built-in ACP harnesses keyed by provider ID (extended by marketplace plugins in the next phase). */
export const builtInAcpHarnesses: Record<string, AcpHarnessSpec> = {
  antigravity: antigravityHarness,
}

export { AntigravityAccounts, antigravityWindows, defaultAntigravityProbe, parseAntigravityModels, resolveAntigravityModelId, type AntigravityProbe } from './antigravity/index.ts'
export { ChatGPTAccounts, ChatGPTError, listedModels } from './chatgpt/index.ts'
export { codexUsage } from './chatgpt/quota.ts'
export { queryDeepSeekBalance } from './deepseek.ts'
export { createQuotaHub, quotaLabel, quotaReader, type QuotaProvider } from './quota.ts'
