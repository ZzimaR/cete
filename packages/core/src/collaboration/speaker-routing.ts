import { historyTarget } from '@cete/contracts/sessions/catalog.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { resolveModelRoute } from '../model-routing.ts'
import { safeGetService } from '../services.ts'
import type { LlmRuntime } from '../turns/protocol.ts'
import type { SpeakerServices } from '../turns/speaker.ts'
import { combineSignals } from '../watchdog.ts'
import { buildRoutingPrompt, parseSpeakers } from './router.ts'

/**
 * Semantic routing for messages that address nobody, or only talk about a member.
 * Uses a tiny structured LLM call to choose which member(s) should respond, falling back
 * to one active owner or the first member on unparseable output or error.
 */
export async function routeRoomSpeakers(
  services: SpeakerServices,
  room: BotRecord,
  allMembers: BotRecord[],
  userText: string,
  hostToolNames: ReadonlySet<string>,
  cfg: ResolvedCeteConfig,
  signal: AbortSignal,
  mentioned: BotRecord[],
  sessionId?: string,
): Promise<BotRecord[]> {
  if (!allMembers.length) return []
  const fallback = () => {
    if (mentioned.length) return mentioned
    const active = services.tasks.listTasks({ preview: true, conversationId: room.id, sessionId, status: 'active', limit: 20 })
      .find(task => task.mode !== 'sync' && allMembers.some(member => member.id === task.ownerId))
    return [allMembers.find(m => m.id === active?.ownerId) ?? allMembers[0]!]
  }
  const llm = safeGetService<LlmRuntime>(services.ctx, 'llm')
  if (!llm) return fallback()

  const { controller, cleanup } = combineSignals(signal, 12_000)
  try {
    const route = await resolveModelRoute(
      services.ctx,
      { modelConfig: { source: 'dsh', maxTokens: 200, temperature: 0 } },
      cfg, { purpose: 'routing' },
    ).catch(() => resolveModelRoute(services.ctx, allMembers[0]!, cfg))
    if (route.source !== 'dsh') return fallback()

    const { system, prompt } = buildRoutingPrompt(room, allMembers, hostToolNames, userText,
      services.maintenance.forPrompt(room.id, services.store.getMessages(historyTarget(room.id, sessionId), { limit: 5 })))
    route.meter = services.usage.meter(route, { room: room.id, kind: 'routing' })
    const out = await services.chatRunner.run(
      route,
      system,
      [{ role: 'user', content: prompt }],
      controller.signal,
    )
    return parseSpeakers(out.text, allMembers) ?? fallback()
  } catch (err) {
    if (signal.aborted) throw err
    return fallback()
  } finally {
    cleanup()
  }
}
