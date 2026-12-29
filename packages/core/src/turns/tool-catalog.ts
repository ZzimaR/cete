import type { HostToolInfo } from '@cete/contracts/types.ts'
import { safeGetService, type Context, type ToolInfo } from '../services.ts'
import type { CeteStore } from '../store.ts'
import { getDeniedAgentTools } from './agent-tool-policy.ts'

/** The tools an agent may get, for routing and settings. During a turn its own registry decides. */
export class ToolCatalog {
  private readonly ctx: Context
  private readonly store: CeteStore

  constructor(ctx: Context, store: CeteStore) {
    this.ctx = ctx
    this.store = store
  }

  list(botId?: string): HostToolInfo[] {
    const tools = (safeGetService<{ getAll(): readonly ToolInfo[] }>(this.ctx, 'tools')?.getAll() ?? [])
      .filter(tool => !tool.name.startsWith('cete_'))
      .map(({ name, description = '' }) => ({ name, description }))
      .sort((a, b) => a.name.localeCompare(b.name))
    const bot = botId ? this.store.getBot(botId) : undefined
    if (!bot) return tools
    const denied = new Set(getDeniedAgentTools(bot))
    return tools.map(tool => ({
      ...tool,
      denied: bot.mode === 'chat' || bot.modelConfig.source === 'custom' || denied.has(tool.name) ||
        this.ctx.canUseTool?.(bot.id, tool.name, bot.permissionPreset === 'read-only') === false,
    }))
  }
}
