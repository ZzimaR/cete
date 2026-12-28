import { getLocale, localize, t } from '../i18n.ts'
import type { useRunStream } from '../useRunStream.ts'
import type { PublicBotRecord, RoomMode } from '../../shared/types.ts'
import { BotAvatar, type AvatarState } from '../avatars.tsx'
import type { Need } from '../attention/NeedMark.tsx'

export function modelLabel(id: string): string {
  switch (id.toLowerCase()) {
    case 'deepseek-flash': return 'DeepSeek Flash'
    case 'deepseek-v4-flash': return 'DeepSeek V4 Flash'
    case 'deepseek-v4-pro': return 'DeepSeek V4 Pro'
    case 'deepseek-chat': return 'DeepSeek Chat'
    case 'deepseek-reasoner': return 'DeepSeek Reasoner'
    default: return id
  }
}

/** Prefer the short name used across the app. Fall back to the one the provider gives. */
export function modelName(model: { id: string; name: string }): string {
  const label = modelLabel(model.id)
  return label === model.id ? model.name : label
}

/** Menus with more models than this get a search box. */
export const LONG_MODEL_LIST = 8

/** Every typed word has to appear in the model or its provider. */
export function matchesModel(model: { id: string; name: string; providerName: string }, query: string) {
  const text = [model.id, modelName(model), model.providerName, t(model.providerName)].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

export type EditorMode = { open: boolean; openModel?: boolean; permissions?: boolean; workspace?: boolean; memory?: boolean; target?: PublicBotRecord | null; defaultKind?: 'bot' | 'room' }
export type BotStateFor = (id: string) => {
  state: AvatarState
  label?: string
  /** The user has to act, or should know that a reply failed. */
  need?: Need
  /** Already seen, shown in place of the message preview. */
  note?: string
}
export type Conversation = ReturnType<typeof useRunStream>

export const ROOM_MODE_META: Record<RoomMode, { label: string; short: string; desc: string; icon: 'relay' | 'repeat' | 'users' | 'sparkle' }> = localize({
  relay: { label: '智能协作', short: '智能协作', desc: '一个结果交给一人，需要多方意见时分别发言', icon: 'relay' },
  coordinator: { label: '总管统筹', short: '总管', desc: '首位成员派工，成员各答一轮后由总管汇总', icon: 'sparkle' },
  roundtable: { label: '多轮圆桌', short: '圆桌', desc: '成员轮流讨论，没有补充就跳过', icon: 'repeat' },
  once: { label: '单轮发言', short: '单轮', desc: '每人依次回答一次', icon: 'users' },
})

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

/** "5 minutes ago". The narrow sidebar leaves out "ago". */
export function relativeTime(ts?: number, short = false): string {
  if (!ts) return ''
  const minutes = Math.floor((Date.now() - ts) / 60_000)
  if (minutes < 1) return t("刚刚")
  if (minutes < 60) return short ? t("{count} 分钟", { count: minutes }) : t("{count} 分钟前", { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return short ? t("{count} 小时", { count: hours }) : t("{count} 小时前", { count: hours })
  const days = Math.floor(hours / 24)
  if (days < 7) return short ? t("{count} 天", { count: days }) : t("{count} 天前", { count: days })
  const date = new Date(ts)
  return getLocale() === 'en' ? `${date.getMonth() + 1}/${date.getDate()}` : `${date.getMonth() + 1}月${date.getDate()}日`
}

/** Reactions stay legible from 24px, which includes the sidebar and header. Smaller chips keep still. */
export const avatarFor = (b: PublicBotRecord, size: number, state: AvatarState = 'idle', animate = false) => (
  <BotAvatar preset={b.avatarPreset} seed={b.id} color={b.avatarColor} letter={b.avatarEmoji} size={size} state={state} animate={animate} reactive={size >= 24} />
)
