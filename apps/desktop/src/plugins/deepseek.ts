import type { DeepSeekBalance } from '@cete/contracts/desktop.ts'
import { official, providers } from '@cete/contracts/providers.ts'
import type { Preferences } from '../main/settings.ts'

/** Only a user request through the main window can trigger this account lookup. */
export async function queryDeepSeekBalance(preferences: Pick<Preferences, 'credential'>): Promise<DeepSeekBalance> {
  const key = preferences.credential(official)
  if (!key) return { status: 'missing' }
  try {
    const response = await fetch(providers[official].url + '/user/balance', {
      headers: { Authorization: 'Bearer ' + key }, redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return { status: response.status === 401 || response.status === 403 ? 'rejected' : 'failed' }
    const { is_available, balance_infos } = await response.json() as { is_available?: unknown; balance_infos?: unknown }
    if (typeof is_available !== 'boolean' || !Array.isArray(balance_infos) || !balance_infos.length ||
      preferences.credential(official) !== key) return { status: 'failed' }
    const balances: Extract<DeepSeekBalance, { status: 'ok' }>['balances'] = []
    for (const { currency, total_balance: total } of balance_infos) {
      if ((currency !== 'CNY' && currency !== 'USD') || balances.some(b => b.currency === currency) ||
        typeof total !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(total)) return { status: 'failed' }
      balances.push({ currency, total })
    }
    return { status: 'ok', available: is_available, balances }
  } catch {
    // Network errors and raw response bodies stay out of the renderer.
    return { status: 'failed' }
  }
}
