import { ROLE_DESIGN } from '@cete/contracts/roles.ts'
import { DEFAULT_ROOM_MODE, isRoomMode, type TeamDraft } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { CeteError } from '../errors.ts'
import { containsSecretPattern } from '@cete/contracts/secret-patterns.ts'
import { resolveModelRoute } from '../model-routing.ts'
import type { Context } from '../services.ts'
import type { ChatTurnRunner } from '../turns/chat.ts'
import type { UsageLedger } from '../usage.ts'
import { combineSignals } from '../watchdog.ts'

/** Ask the default model for a role or a whole team. Nothing is saved until the user confirms it. */
export async function draftTeam(
  { ctx, cfg, usage, chatRunner }: { ctx: Context; cfg: ResolvedCeteConfig; usage: UsageLedger; chatRunner: ChatTurnRunner },
  instruction: string, singleRole: boolean, signal: AbortSignal,
): Promise<TeamDraft> {
  if (!instruction?.trim() || instruction.length > 4000) {
    throw new CeteError('Provide a description of up to 4,000 characters.', 'CETE_INVALID_ARGS')
  }
  if (containsSecretPattern(instruction)) throw new CeteError('请移除凭据后再生成草稿。', 'CETE_INVALID_ARGS')
  const route = await resolveModelRoute(ctx, { modelConfig: { source: 'dsh', maxTokens: 3200 } }, cfg)
  const { controller, cleanup } = combineSignals(signal, cfg.defaultTimeoutSec * 1000)
  try {
    route.meter = usage.meter(route, { kind: 'team' })
    const output = await chatRunner.run(route, [
      'Draft a Cete role or project channel in the language of the user. Output only a JSON object.',
      'Schema: { "name": string, "description": string, "roles": [{ "name": string, "description": string, "mode": "chat" or "agent", "systemPrompt": string }] }.',
      singleRole ? 'Return exactly one role and an empty team name.' : 'Return 2 to 8 distinct roles and a project name. Include roomMode (coordinator with the lead first, relay for flexible turns, roundtable for debate, once for one turn each) and channelMemory for shared project goals and constraints.',
      ROLE_DESIGN,
      'Use the user’s requested language and names. For Chinese defaults use short names such as 开发鱼. Keep each prompt under 160 words. Avoid duplicate names.',
      'Use agent only for jobs that need files or native tools. Never include credentials, a custom endpoint, or file locations.',
    ].join(' '), [{ role: 'user', content: instruction.trim() }], controller.signal)
    try {
      if (containsSecretPattern(output.text)) throw new Error()
      const draft = JSON.parse(output.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')) as TeamDraft
      if (!Array.isArray(draft.roles) || (singleRole ? draft.roles.length !== 1 : draft.roles.length < 2 || draft.roles.length > 8)) throw new Error()
      const roles = draft.roles.map(role => {
        if (typeof role.name !== 'string' || !role.name.trim() || typeof role.systemPrompt !== 'string' || !role.systemPrompt.trim()) throw new Error()
        const mode = role.mode === 'agent' ? 'agent' : 'chat'
        return {
          name: role.name.trim().slice(0, 80), description: String(role.description ?? '').slice(0, 200),
          systemPrompt: role.systemPrompt.trim().slice(0, 4000), mode,
        } as const
      })
      const name = singleRole ? '' : String(draft.name ?? '').trim().slice(0, 80)
      if (!singleRole && !name) throw new Error()
      const roomMode = isRoomMode(draft.roomMode) ? draft.roomMode : DEFAULT_ROOM_MODE
      return { name, description: String(draft.description ?? '').slice(0, 200), roles,
        ...(!singleRole ? { roomMode, channelMemory: String(draft.channelMemory ?? '').trim().slice(0, 8000) } : {}) }
    } catch {
      throw new CeteError('The model did not return a usable team draft. Try a shorter description.', 'CETE_RUN_FAILED')
    }
  } finally {
    cleanup()
  }
}
