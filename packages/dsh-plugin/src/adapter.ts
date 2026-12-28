import manifest from '../package.json' with { type: 'json' }
import { bindApprovals } from './approvals.ts'
import type { Context as Cordis } from '@deepseek-ai/cordis'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import { createAssistantMessage, createToolResultMessage, createUserMessage, HarnessError, ReasoningEffortId, ToolCallId, type ContentBlock } from '@deepseek-ai/dsh-llm'
import type { ToolDefinition as HostTool } from '@deepseek-ai/dsh-tools'
import { ToolArgsError, ToolOutputError, type ToolDefinition } from '@cete/core/tools'
import {
  type RawCeteConfig,
  CeteRuntime as Runtime,
  listHostModels as listModels,
  type AgentPreset,
  type AgentPresets,
  type Context,
  type ToolInfo,
  type CeteStore,
  registerCeteTools as registerTools,
  type TurnMessageFactory,
} from '@cete/core/host'

// DSH accepts more content variants than Cete and brands IDs. The constructors
// retain the supplied blocks and return a message with the host's own identity.
const messageFactory: TurnMessageFactory = {
  createUserMessage: input => createUserMessage({ ...input, content: input.content as ContentBlock[] }) as ReturnType<TurnMessageFactory['createUserMessage']>,
  createAssistantMessage: input => createAssistantMessage({ ...input, content: input.content as ContentBlock[] }) as ReturnType<TurnMessageFactory['createAssistantMessage']>,
  createToolResultMessage: input => createToolResultMessage({
    ...input, callId: ToolCallId(input.callId), content: input.content as ContentBlock[],
  }) as ReturnType<TurnMessageFactory['createToolResultMessage']>,
  reasoningEffortId: ReasoningEffortId,
}

function adaptTool(tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    async execute(args, exec) {
      try {
        return await tool.execute(args, exec)
      } catch (cause) {
        // The host records a structured error code only for its own error base.
        if (!(cause instanceof ToolArgsError || cause instanceof ToolOutputError)) throw cause
        const error = new HarnessError(cause.message, cause.code, { cause })
        error.name = cause.name
        throw error
      }
    },
  }
}

function adaptAgentPresets(ctx: Cordis): AgentPresets | undefined {
  const presets = getService(ctx, 'agentPresets') as {
    resolve?: () => Promise<{ id: string; broken?: unknown }>
    mount?: (ctx: Cordis, id: string) => Promise<unknown>
  } | undefined
  if (typeof presets?.resolve !== 'function' || typeof presets.mount !== 'function') return

  const resolveDefault = async (): Promise<AgentPreset | undefined> => {
    try {
      const preset = await presets.resolve!()
      if (preset && preset.broken === undefined) {
        return { id: preset.id, mount: scope => presets.mount!(scope as unknown as Cordis, preset.id) }
      }
    } catch {
      // A missing or broken default preset can still leave global tools available.
    }
  }
  return {
    resolveDefault,
    async listTools() {
      const preset = await resolveDefault()
      if (!preset) return []
      const definitions: ToolInfo[] = []
      const noopDispose = () => () => {}
      const tools = {
        register(definition: ToolInfo) {
          if (definition?.name) definitions.push(definition)
          return () => {}
        },
        definitions: () => definitions,
        getAll: () => definitions,
      }
      // Capture declarations without starting subordinate plugins or registering effects.
      const probe = {
        get: (name: string) => name === 'tools' ? tools : getService(ctx, name),
        tools,
        plugin: () => {},
        on: noopDispose,
        effect: noopDispose,
      } as unknown as Cordis
      try {
        await presets.mount!(probe, preset.id)
        return definitions
      } catch {
        // Live Agent turns also discover preset tools in their real scope.
        return []
      }
    },
  }
}

function getService(ctx: Cordis, name: string): unknown {
  try {
    return ctx.get?.(name as never)
  } catch {
    return undefined
  }
}

function pluginContext(ctx: Cordis): Context & Pick<Partial<Cordis>, 'emit' | 'waterfall'> {
  return {
    version: manifest.version,
    bindApprovals,
    get: name => getService(ctx, name),
    get emit() { return ctx.emit?.bind(ctx) },
    get waterfall() { return ctx.waterfall?.bind(ctx) },
    get agentPresets() { return adaptAgentPresets(ctx) },
    tools: { register: tool => ctx.tools.register(adaptTool(tool) as HostTool) },
    messageFactory,
    adaptTool,
  }
}

export function listDshModels(ctx: Cordis) {
  return listModels(pluginContext(ctx))
}

/** Preserve the constructor exposed by the published plugin. */
export class CeteRuntime extends Runtime {
  constructor(ctx: Cordis, store: CeteStore, config?: RawCeteConfig) {
    super(pluginContext(ctx), store, config)
  }

  override tryStartBackgroundJob(options: Parameters<Runtime['tryStartBackgroundJob']>[0]) {
    const job = super.tryStartBackgroundJob(options)
    return job && { ...job, jobId: job.jobId as JobId }
  }
}

export function registerCeteTools(ctx: Cordis, runtime: Runtime) {
  return registerTools(pluginContext(ctx), runtime)
}
