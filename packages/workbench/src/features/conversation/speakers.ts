import { t } from './i18n.ts'
import type { AvatarState } from './avatars.tsx'

export interface SpeakerState {
  phase: AvatarState
  label: string
  /** Queued behind another conversation. */
  waiting?: boolean
}

export interface RunState extends SpeakerState {
  /** Room/bot the run was sent to. */
  targetId: string
  /** The member who was active last. */
  speakerId: string
  recovering?: boolean
  consultations?: Map<string, string>
  /** Everyone replying right now. */
  speakers?: ReadonlyMap<string, SpeakerState>
}

/** Update one member. The run itself shows whoever was active last. */
export function withSpeaker(run: RunState | null, targetId: string, botId: string, state: SpeakerState): RunState {
  const speakers = new Map(run?.speakers).set(botId, state)
  return summarize({ ...run, ...state, targetId, speakerId: botId, speakers }, speakers)
}

export function withoutSpeaker(run: RunState | null, botId: string): RunState | null {
  if (!run?.speakers?.has(botId)) return run
  const speakers = new Map(run.speakers)
  speakers.delete(botId)
  const [next] = [...speakers].reverse()
  return summarize(next ? { ...run, ...next[1], speakerId: next[0], speakers } : { ...run, speakers }, speakers)
}

// One waiting member must not hide the others' progress.
function summarize(run: RunState, speakers: ReadonlyMap<string, SpeakerState>): RunState {
  const { waiting: _, ...rest } = run
  const waiting = speakers.size > 0 && [...speakers.values()].every(speaker => speaker.waiting)
  const busy = [...speakers].reverse().find(([, speaker]) => !speaker.waiting)
  if (waiting) return { ...rest, waiting }
  return busy ? { ...rest, speakerId: busy[0], phase: busy[1].phase, label: busy[1].label } : rest
}

export function toolLabel(name: string): string {
  const known: Record<string, string> = {
    cete_dm: t("正在私信其他智能体…"),
    cete_handoff: t("移交发言"),
    cete_delegate_async: t("派发后台任务"),
    cete_task_status: t("查询任务状态"),
    subagent: t("启动子代理"),
    subagent_fork: t("启动子代理"),
  }
  return known[name] ?? t("调用 {name}", { name })
}
