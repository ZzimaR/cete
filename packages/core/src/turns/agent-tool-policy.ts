import type { BotRecord } from '@cete/contracts/types.ts'

const AGENT_DENIED_TOOLS = ['cete_ask', 'cete_ask_team', 'cete_bot_manage', 'ask_user_question', 'wait_agent'] as const

export function getDeniedAgentTools(bot: Pick<BotRecord, 'canManageBots' | 'deniedTools' | 'permissionPreset'>): string[] {
  const base = bot.canManageBots ? AGENT_DENIED_TOOLS.filter(name => name !== 'cete_bot_manage') : AGENT_DENIED_TOOLS
  // Discovery and the system prompt run before the host applies its session policy.
  const writes = bot.permissionPreset === 'read-only' ? ['write', 'edit'] : []
  return [...base, ...writes, ...(bot.deniedTools ?? [])]
}

/**
 * Apply a tool deny list onto a scoped DSH `tools` service.
 *
 * DSH `ToolsService.restrict()` validates every name in a single call atomically and
 * throws if any name is unknown in the current host, scope-local, or reserved (e.g.
 * `run_code`). Try the batch call first for the common fast path; if it throws,
 * fall back to per-tool `restrict({ deny: [name] })` calls (which intersect in DSH)
 * so one unrecognized or unrestrictable name never silently disables the rest of the
 * deny list (including built-in recursion/permission guards).
 */
export function applyToolDenyList(
  tools: { restrict?: (f: { deny: string[] }) => () => void } | undefined,
  deny: readonly string[],
): void {
  if (!tools || typeof tools.restrict !== 'function' || deny.length === 0) return
  const unique = [...new Set(deny)]
  try {
    tools.restrict({ deny: unique })
    return
  } catch {
    // Fall back to individual restrictions so valid entries still take effect.
  }
  if (unique.length === 1) return
  for (const name of unique) {
    try {
      tools.restrict({ deny: [name] })
    } catch {
      // Skip unknown, scope-local, or reserved tool names without breaking the rest.
    }
  }
}
