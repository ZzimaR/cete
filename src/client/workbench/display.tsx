import { getLocale } from '../i18n.ts'
import type { useRunStream } from '../useRunStream.ts'
import type { PublicBotRecord } from '../../shared/types.ts'
import { BotAvatar, type AvatarState } from '../avatars.tsx'

export type EditorMode = { open: boolean; permissions?: boolean; workspace?: boolean; memory?: boolean; target?: PublicBotRecord | null; defaultKind?: 'bot' | 'room' }
export type BotStateFor = (id: string) => { state: AvatarState; label?: string }
export type Conversation = ReturnType<typeof useRunStream>

export function formatTime(ts: number): string {
  if (!ts) return ''
  try {
    const d = new Date(ts)
    const english = getLocale() === 'en'
    const hm = d.toLocaleTimeString(english ? 'en-GB' : 'zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    if (d.toDateString() === new Date().toDateString()) return hm
    return english ? `${d.getMonth() + 1}/${d.getDate()} ${hm}` : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
  } catch {
    return ''
  }
}

export const avatarFor = (b: PublicBotRecord, size: number, state: AvatarState = 'idle', animate = false) => (
  <BotAvatar preset={b.avatarPreset} seed={b.id} color={b.avatarColor} letter={b.avatarEmoji} size={size} state={state} animate={animate} reactive />
)
