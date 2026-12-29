import z from '@deepseek-ai/schemastery'
import { settings, type SettingDefinition, type SettingKey } from '@cete/contracts/settings.ts'

/** What DSH shows beside each field. Defaults and limits come from the shared definitions. */
const descriptions: Record<SettingKey, string> = {
  defaultProvider: 'Default DSH LLM provider id (empty = follow DSH default model)',
  defaultModel: 'Default DSH model id (empty = follow DSH default model)',
  defaultTimeoutSec: 'Default timeout in seconds for a single Bot turn',
  maxHistoryMessages: 'Maximum historical messages included in LLM context',
  maxAttachmentMb: 'Maximum single attachment upload size in MiB',
  enableAgentMode: 'Allow Bots configured in Agent mode to run via DSH ctx.agents with tools',
  dataDir: 'Custom storage directory (empty = $DSH_HOME/cete; requires Host restart)',
  memoryAtlas: 'Opt into Atlas Value for Chinese personal chats with agreement learning',
  memoryAtlasProactive: 'Allow Atlas to mention due plans during conversational breaks',
  semanticRecall: 'Allow background relevance and freshness checks, plus short-message agreement detection in suggest mode',
  memoryWritePolicy: 'Memory write policy for background extraction and Agent tools (manual / suggest / auto / learn)',
  backgroundModelMode: 'Model strategy for background tasks like skill draft generation (follow_bot / dsh_default / custom / off)',
  backgroundProvider: 'Custom provider id when backgroundModelMode is "custom"',
  backgroundModel: 'Custom model id when backgroundModelMode is "custom"',
}

function field(key: SettingKey) {
  const setting: SettingDefinition = settings[key]
  const schema = setting.kind === 'number' ? z.number().min(setting.min).max(setting.max).default(setting.default)
    : setting.kind === 'switch' ? z.boolean().default(setting.default)
    : setting.kind === 'choice' ? z.union([...setting.options]).default(setting.default)
    : z.string().default(setting.default)
  // The data directory is resolved once at plugin startup. Everything else applies without a restart.
  return (key === 'dataDir' ? schema : schema.volatile()).description(descriptions[key])
}

/** Volatile fields let DSH's `ctx.settings` and `plugins.bundle.config` form apply changes live. */
export const Config = z.object(Object.fromEntries((Object.keys(settings) as SettingKey[]).map(key => [key, field(key)])))
