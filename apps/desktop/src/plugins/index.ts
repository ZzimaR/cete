import { antigravityHarness, antigravityQuotaProvider } from './antigravity-cli.ts'
import { chatgptQuotaProvider } from './chatgpt/quota.ts'
import { createQuotaHub } from './quota.ts'

export const planUsage = createQuotaHub([chatgptQuotaProvider, antigravityQuotaProvider])
export const preinstalledHarnesses = { [antigravityHarness.id]: antigravityHarness }

export { antigravityAccounts, defaultAntigravityProbe } from './antigravity-cli.ts'
export type { AntigravityAccounts, AntigravityProbe } from '../../official/plans/index.ts'
export { ChatGPTAccounts, ChatGPTError } from './chatgpt/accounts.ts'
export { queryDeepSeekBalance } from './deepseek.ts'
