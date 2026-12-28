import type { RoomMode } from '@cete/contracts/types.ts'
import { localize } from '../../i18n/index.ts'

export const ROOM_MODE_META: Record<RoomMode, {
  label: string; short: string; desc: string; editorHint: string; icon: 'relay' | 'repeat' | 'users' | 'sparkle'
}> = localize({
  relay: { label: '智能协作', short: '智能协作', desc: '一个结果交给一人，需要多方意见时分别发言', icon: 'relay',
    editorHint: '直接说目标，由系统选人。想听不同意见，可以说「请从数据和文案两个角度分别回答」。需要独立验收时，在「本条安排」中选「交付验收」。' },
  coordinator: { label: '总管统筹', short: '总管', desc: '首位成员派工，成员各答一轮后由总管汇总', icon: 'sparkle',
    editorHint: '首位成员派工，成员各答一轮后由总管汇总。需要来回质疑时可选圆桌。' },
  roundtable: { label: '多轮圆桌', short: '圆桌', desc: '成员轮流讨论，没有补充就跳过', icon: 'repeat',
    editorHint: '全员连续多轮碰撞，无补充的成员自动跳过并结束。' },
  once: { label: '单轮发言', short: '单轮', desc: '每人依次回答一次', icon: 'users',
    editorHint: '仅首轮依次发言一次，不触发后续接力。' },
})
export const ROOM_MODE_ORDER = Object.keys(ROOM_MODE_META) as RoomMode[]
