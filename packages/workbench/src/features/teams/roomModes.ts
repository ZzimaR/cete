import type { RoomMode } from '@cete/contracts/types.ts'
import { localize } from '../../i18n/index.ts'

export const ROOM_MODE_META: Record<RoomMode, {
  label: string; short: string; desc: string; editorHint: string; icon: 'relay' | 'repeat' | 'users' | 'sparkle'
}> = localize({
  relay: { label: 'Smart collaboration', short: 'Smart collaboration', desc: 'One owner for a result, separate replies for different perspectives.', icon: 'relay',
    editorHint: 'Describe your goal and Cete picks the speakers. For multiple views, ask the analyst and editor to reply separately. For independent review, choose Review delivery under This message.' },
  coordinator: { label: 'Coordinator leads', short: 'Coordinator', desc: 'The lead assigns the work. Each member answers once, then the coordinator summarizes', icon: 'sparkle',
    editorHint: 'The lead assigns the work. Each member answers once, then the coordinator summarizes. Choose Roundtable for back-and-forth.' },
  roundtable: { label: 'Roundtable', short: 'short::Roundtable', desc: 'Members take turns and skip anyone with nothing to add', icon: 'repeat',
    editorHint: 'Everyone takes several turns. Members with nothing to add are skipped, and then it ends.' },
  once: { label: 'Single round', short: 'short::Single round', desc: 'Each member answers once', icon: 'users',
    editorHint: 'Each member speaks once in the first round. There is no further hand off.' },
})
export const ROOM_MODE_ORDER = Object.keys(ROOM_MODE_META) as RoomMode[]
