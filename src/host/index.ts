import type { Context } from '@deepseek-ai/cordis'
import { Config, type RawCeteConfig, readCeteConfig } from './config.ts'
import { CeteRuntime } from './engine.ts'
import { SKILL_BODY, SKILL_DESCRIPTION, SKILL_NAME, SKILL_WHEN } from './guide.ts'
import { registerCeteRoutes } from './routes.ts'
import { CeteStore, migrateLegacyDataDir, resolveCeteDataDir } from './store.ts'
import { registerCeteTools } from './tools.ts'

export { Config }
export { CeteError } from './errors.ts'
export { CeteRuntime, extractExplicitRoomMentions, listDshModels, resolveRoomMentionedMembers } from './engine.ts'
export {
  buildProjectStagePrompt,
  buildProjectStageSystemPrompt,
  isBotEligibleForRole,
  parseAndValidateQaVerdict,
  ProjectRunner,
  selectProjectRoles,
  snapshotWorkspace,
} from './projects.ts'
export { CeteStore, normalizeAndValidateCwd, resolveCeteDataDir } from './store.ts'
export { createCeteFetchRoutes, registerCeteRoutes } from './routes.ts'
export { nextCronMs } from './schedules.ts'
export { registerCeteTools } from './tools.ts'
export type * from '../shared/types.ts'

export const name = 'cete'
export const inject = ['tools']

export function apply(ctx: Context, config?: RawCeteConfig): void {
  const resolved = readCeteConfig(config)
  const dataDir = resolveCeteDataDir(resolved.dataDir)
  if (!resolved.dataDir) migrateLegacyDataDir(dataDir)
  const store = new CeteStore(dataDir)
  const runtime = new CeteRuntime(ctx, store, config)

  // Project-stage actions and status provide a controller for native jobs created without a chat owner.
  ctx.inject(['jobs' as never], (jobCtx: Context) => {
    const jobs = jobCtx.get('jobs' as never) as import('@deepseek-ai/dsh-jobs').JobRegistry | undefined
    jobs?.attachController('cete-projects')
  })

  // During boot the tools service can mount before the native factory and presets.
  // Only resume durable queued work once the standard DSH execution services exist.
  ctx.inject(['agentLoop' as never, 'agentPresets' as never, 'llm' as never], () => {
    runtime.getProjectRunner().scheduleTick()
    runtime.schedules.start()
  })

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
