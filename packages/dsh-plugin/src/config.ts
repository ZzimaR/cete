import z from '@deepseek-ai/schemastery'

/**
 * Schemastery configuration schema for `dsh-cete`.
 * Live-updatable fields are marked `.volatile()` so DSH's `ctx.settings` /
 * `plugins.bundle.config` form can apply changes without restarting Host.
 * `dataDir` is resolved once at plugin startup and therefore requires a Host restart.
 */
export const Config = z.object({
  defaultProvider: z.string().default('').volatile().description('Default DSH LLM provider id (empty = follow DSH default model)'),
  defaultModel: z.string().default('').volatile().description('Default DSH model id (empty = follow DSH default model)'),
  defaultTimeoutSec: z.number().min(10).max(1800).default(300).volatile().description('Default timeout in seconds for a single Bot turn'),
  maxHistoryMessages: z.number().min(4).max(200).default(40).volatile().description('Maximum historical messages included in LLM context'),
  maxAttachmentMb: z.number().min(1).max(100).default(25).volatile().description('Maximum single attachment upload size in MiB'),
  enableAgentMode: z.boolean().default(true).volatile().description('Allow Bots configured in Agent mode to run via DSH ctx.agents with tools'),
  dataDir: z.string().default('').description('Custom storage directory (empty = $DSH_HOME/cete; requires Host restart)'),
  memoryAtlas: z.boolean().default(false).volatile().description('Opt into Atlas Value for Chinese personal chats with agreement learning'),
  memoryAtlasProactive: z.boolean().default(false).volatile().description('Allow Atlas to mention due plans during conversational breaks'),
  semanticRecall: z.boolean().default(false).volatile().description('Allow background relevance and freshness checks, plus short-message agreement detection in suggest mode'),
  memoryWritePolicy: z.union(['manual', 'suggest', 'auto', 'learn']).default('suggest').volatile().description('Memory write policy for background extraction and Agent tools (manual / suggest / auto / learn)'),
  backgroundModelMode: z.union(['follow_bot', 'dsh_default', 'custom', 'off']).default('follow_bot').volatile().description('Model strategy for background tasks like skill draft generation (follow_bot / dsh_default / custom / off)'),
  backgroundProvider: z.string().default('').volatile().description('Custom provider id when backgroundModelMode is "custom"'),
  backgroundModel: z.string().default('').volatile().description('Custom model id when backgroundModelMode is "custom"'),
})
