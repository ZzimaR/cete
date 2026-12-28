import type { Context } from '@deepseek-ai/cordis'
import type { HostToolInfo } from '../../shared/types.ts'
import type { CeteStore } from '../store.ts'
import { safeGetService } from '../services.ts'
import { getDeniedAgentTools } from './agent-tool-policy.ts'

type Definition = { name: string; description?: string }
type Registry = { definitions?: (scope?: object) => readonly Definition[]; getAll?: (scope?: object) => readonly Definition[] }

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

  recordPreset(defs: readonly { name: string; description?: string }[] | undefined): void {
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

  private async probePresetTools(): Promise<void> {
    const presets = safeGetService<{
      resolve?: (id?: string) => Promise<{ id: string; broken?: unknown }>
      mount?: (ctx: Context, id?: string) => Promise<unknown>
    }>(this.ctx, 'agentPresets')
    if (!presets || typeof presets.resolve !== 'function' || typeof presets.mount !== 'function') return
    try {
      const resolved = await presets.resolve()
      if (!resolved || resolved.broken !== undefined) return
      const probeTools: Array<{ name: string; description?: string }> = []
      const fakeTools = {
        register: (def: { name?: string; description?: string }) => {
          if (def?.name) probeTools.push({ name: def.name, description: def.description ?? '' })
          return () => {}
        },
        definitions: () => probeTools,
        getAll: () => probeTools,
      }
      const probeCtx = {
        get: (key: string) => (key === 'tools' ? fakeTools : safeGetService(this.ctx, key)),
        plugin: () => {},
        on: () => () => {},
        effect: () => () => {},
      } as unknown as Context
      await presets.mount(probeCtx, resolved.id)
      this.recordPreset(probeTools)
    } catch {
      // Best-effort probe; live Agent turns will also populate discoveredPresetTools.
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
    if (!this.discoveredPresetTools.size && safeGetService(this.ctx, 'agentPresets')) {
      this.probe ??= this.probePresetTools()
      await this.probe
    }
    const base = this.list()
    if (!botId) return base
    const bot = this.store.getBot(botId)
    if (!bot) return base
    const denied = new Set(getDeniedAgentTools(bot))
    return base.map(t => ({
      ...t,
      denied: bot.mode === 'chat' || bot.modelConfig.source === 'custom' || denied.has(t.name),
    }))
  }
}
