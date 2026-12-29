import type { Context } from '@deepseek-ai/cordis'
import { Config } from './config.ts'
import { type RawCeteConfig, readCeteConfig, CeteStore } from '@cete/core/host'
import { CeteRuntime, listDshModels, registerCeteTools } from './adapter.ts'
import { SKILL_BODY, SKILL_DESCRIPTION, SKILL_NAME, SKILL_WHEN } from './guide.ts'
import { registerCeteRoutes } from './routes.ts'
import { migrateLegacyDataDir, resolveCeteDataDir } from './data-dir.ts'

export { Config }
export type { AcceptancePolicy, Verdict } from '@cete/core/tasks/acceptance.ts'
export type { TaskVerifier } from '@cete/core/tasks/executor.ts'
export { CeteError } from '@cete/core/errors.ts'
export { CeteRuntime, registerCeteTools, registerCeteRoutes }
export { listDshModels }
export { extractExplicitRoomMentions, resolveRoomMentionedMembers } from '@cete/core/collaboration/router.ts'
export { CeteMemoryService } from '@cete/core/memory/service.ts'
export { extractSearchTerms, recallMemories, searchMemories } from '@cete/core/memory/retrieval.ts'
export {
  buildMemoryExtractionPrompt,
  parseExtractionSuggestions,
  shouldAttemptMemoryExtraction,
} from '@cete/core/memory/extraction.ts'
export { containsSecretPattern, redactSecrets } from '@cete/contracts/secret-patterns.ts'
export { normalizeSkillBindings, resolveSkillsForTurn } from '@cete/core/skills/resolver.ts'
export { exportSkillToMarkdown, parseSkillMarkdown } from '@cete/core/skills/importer.ts'
export { buildTurnContext } from '@cete/core/context/builder.ts'
export { estimateTokens } from '@cete/core/context/budget.ts'
export { resolveCeteDataDir }
export {
  CeteStore,
  normalizeAndValidateCwd,
  normalizeAndValidateExtraCwds,
  createCeteFetchRoutes,
} from '@cete/core/host'
export { nextCronMs } from '@cete/core/schedules.ts'
// Keep the flattened declarations and the runtime exports of shared enums in sync.
export * from '@cete/contracts/types.ts'
export type * from '@cete/contracts/goals.ts'
export type * from '@cete/contracts/studios.ts'
export type { CreateSessionInput, HistoryTarget, SessionListItem, SessionRecord, SessionRef } from '@cete/contracts/sessions/catalog.ts'

export const name = 'cete'
export const inject = ['tools']

export function apply(ctx: Context, config?: RawCeteConfig): void {
  const resolved = readCeteConfig(config)
  const dataDir = resolveCeteDataDir(resolved.dataDir)
  if (!resolved.dataDir) migrateLegacyDataDir(dataDir)
  const store = new CeteStore(dataDir)
  const runtime = new CeteRuntime(ctx, store, config)

  ctx.effect(() => () => {
    runtime.dispose()
  }, 'dsh-cete: runtime lifecycle')

  // Register tools on ctx.tools
  const toolDisposers = registerCeteTools(ctx, runtime)
  ctx.effect(() => () => {
    for (const dispose of toolDisposers) {
      try { dispose() } catch {}
    }
  }, 'dsh-cete: tools')

  // Cordis re-runs this scope when an execution service is replaced.
  ctx.inject(['agentLoop' as never, 'agentPresets' as never, 'llm' as never], executionCtx => {
    executionCtx.effect(() => {
      runtime.startTaskRecovery()
      runtime.schedules.start()
      return () => {
        runtime.stopTaskRecovery()
        runtime.schedules.pause()
      }
    }, 'dsh-cete: queued execution')
  })

  // Conditionally register runtime Skill when ctx.skills is available
  if (typeof ctx.inject === 'function') {
    ctx.inject(['skills' as never], (skillCtx: Context) => {
      const skills = skillCtx.get('skills' as never) as {
        register?: (def: Record<string, unknown>) => (() => void) | void
      } | undefined
      if (!skills || typeof skills.register !== 'function') return
      const dispose = skills.register({
        name: SKILL_NAME,
        description: SKILL_DESCRIPTION,
        whenToUse: SKILL_WHEN,
        content: SKILL_BODY,
        source: 'runtime',
        invocation: { modelInvocable: true, userInvocable: true },
      })
      if (typeof dispose === 'function') {
        skillCtx.effect(() => dispose, 'dsh-cete: skill')
      }
    })
  }

  // Register carrier-neutral HTTP/Desktop routes on /api/cete/*
  registerCeteRoutes(ctx, runtime)
}
