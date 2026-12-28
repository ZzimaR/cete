import type { Context, ToolInfo } from '../services.ts'
import type { HostToolInfo } from '@cete/contracts/types.ts'
import type { CeteStore } from '../store.ts'
import { safeGetService } from '../services.ts'
import { getDeniedAgentTools } from './agent-tool-policy.ts'

type Registry = { definitions?: (scope?: object) => readonly ToolInfo[]; getAll?: (scope?: object) => readonly ToolInfo[] }

// DSH 0.3 exposes the selected root registry. A preset can mount it only inside the Agent scope.
export function visibleTools(tools?: Registry, scope?: object) {
  try {
    return tools?.getAll?.(scope) ?? tools?.definitions?.(scope) ?? []
  } catch (error) {
    if (error instanceof Error && error.name === 'ToolRegistryUnavailableError') return []
    throw error
  }
}

// Shared discovery for routing and settings. Session tools are authoritative for the speaker.
export class ToolCatalog {
  private readonly discoveredPresetTools = new Map<string, string>()
  private probe?: Promise<void>

  constructor(private readonly ctx: Context, private readonly store: CeteStore) {}

  recordPreset(defs: readonly ToolInfo[] | undefined): void {
    if (!defs || defs.length === 0) return
    const globalNames = new Set(
      visibleTools(safeGetService<Registry>(this.ctx, 'tools'))
        .map(t => t.name),
    )
    for (const def of defs) {
      if (!def?.name || def.name.startsWith('cete_') || globalNames.has(def.name)) continue
      if (!this.discoveredPresetTools.has(def.name)) {
        this.discoveredPresetTools.set(def.name, def.description ?? '')
      }
    }
  }

  list(): HostToolInfo[] {
    const tools = safeGetService<Registry>(this.ctx, 'tools')
    const merged = new Map<string, HostToolInfo>()
    for (const tool of visibleTools(tools)) {
      if (tool.name.startsWith('cete_')) continue
      merged.set(tool.name, { name: tool.name, description: tool.description ?? '', source: 'global' })
    }
    for (const [name, description] of this.discoveredPresetTools.entries()) {
      if (!merged.has(name)) {
        merged.set(name, { name, description, source: 'preset' })
      }
    }
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  async effective(botId?: string): Promise<HostToolInfo[]> {
    const presets = this.ctx.agentPresets
    if (presets && !this.discoveredPresetTools.size) {
      this.probe ??= presets.listTools().then(tools => this.recordPreset(tools))
      await this.probe
    }
    const base = this.list()
    if (!botId) return base
    const bot = this.store.getBot(botId)
    if (!bot) return base
    const denied = new Set(getDeniedAgentTools(bot))
    return base.map(t => ({
      ...t,
      denied: bot.mode === 'chat' || bot.modelConfig.source === 'custom' || denied.has(t.name) ||
        this.ctx.canUseTool?.(bot.id, t.name, bot.permissionPreset === 'read-only') === false,
    }))
  }
}
