import { useState } from 'react'
import { afterName, extractExplicitRoomMentions, isDirectAssignment } from '@cete/contracts/mentions.ts'
import { planSpeakers } from '@cete/contracts/speaker-plan.ts'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useDiscardGuard } from '../../components/ui/useDiscardGuard.tsx'
import { displayBotDescription, displayRosterName, t } from '../../i18n/index.ts'

export const crewOptions = [
  { id: 'parallel', icon: 'layers', get label() { return t("Parallel") } },
  { id: 'sequence', icon: 'arrowRight', get label() { return t("Sequence") } },
] as const
type CrewMode = typeof crewOptions[number]['id']

interface Props {
  members: PublicBotRecord[]
  draft: string
  initialMode: CrewMode
  queued: boolean
  onClose: () => void
  onApply: (mode: CrewMode, text: string, send: boolean, before: string) => void
}

// Only move a real leading address list into the picker. A name in prose belongs to the task.
function initialCrew(draft: string, members: PublicBotRecord[]) {
  const mentions = extractExplicitRoomMentions(draft, members)
  const direct = isDirectAssignment(draft, mentions, true)
  let goal = draft
  if (direct) {
    goal = draft.trimStart()
    for (const member of mentions) goal = afterName(goal.slice(member.name.length + 1))
  }
  const selected = direct ? mentions : !mentions.length && members.length === 1 ? members : []
  return { goal, ids: selected.map(member => member.id) }
}

export function LaunchCrew({ members, draft, initialMode, queued, onClose, onApply }: Props) {
  const [initial] = useState(() => initialCrew(draft, members))
  const [goal, setGoal] = useState(initial.goal)
  const [mode, setMode] = useState(members.length > 1 ? initialMode : 'parallel')
  const [ids, setIds] = useState(initial.ids)
  const { leave, prompt } = useDiscardGuard(goal !== initial.goal)
  const close = () => leave(onClose)
  const sequence = mode === 'sequence'
  const byId = new Map(members.map(member => [member.id, member]))
  const chosen = ids.flatMap(id => byId.get(id) ?? [])
  const all = chosen.length === members.length
  const enough = chosen.length >= (sequence ? 2 : 1)
  const rows = sequence ? [...chosen, ...members.filter(member => !ids.includes(member.id))] : members
  const text = chosen.map(member => '@' + member.name).join(' ') + ' ' + goal.trimStart()
  // Names added in the body cannot silently recruit a member outside the selection.
  const addressed = planSpeakers(text, members).flat()
  const conflict = enough && (addressed.length !== chosen.length || addressed.some((member, index) => chosen[index]?.id !== member.id)
    || !isDirectAssignment(text, extractExplicitRoomMentions(text, members), true))
  const valid = enough && !conflict
  // Removing the arrangement later should keep task edits made here.
  const apply = (send: boolean) => onApply(mode, text, send, goal === initial.goal ? draft : goal)

  function move(index: number, step: number) {
    const next = chosen.map(member => member.id)
    next.splice(index + step, 0, ...next.splice(index, 1))
    setIds(next)
  }

  return <Dialog className="cete_crew_launch" label={t("Choose members")} onClose={close}>
    <DialogHead title={t("Choose members")} onClose={close} />
    <div className="cete_modal_body">
      <label className="cete_field">
        <span className="cete_label">{t("Shared task")}</span>
        <textarea className="cete_textarea" data-autofocus rows={3} value={goal} onChange={e => setGoal(e.target.value)}
          placeholder={t("What should the team work on?")} />
      </label>
      {members.length > 1 && <div className="cete_field">
        <Tabs<CrewMode> label={t("How the team works")} kind="choice" fill value={mode} onChange={setMode} items={crewOptions} />
        <span className="cete_crew_hint" role="status">{sequence
          ? t("Choose at least two members. Each starts when the previous one succeeds.")
          : t("Each member gets the same task and replies separately. Everyone starts at once.")}</span>
      </div>}
      <div role="group" aria-label={t("Members")}>
        <div className="cete_crew_heading">
          <span className="cete_label">{sequence ? t("Run order") : t("Members")}<span>{chosen.length} / {members.length}</span></span>
          <button type="button" className="cete_text_action" onClick={() => setIds(all ? [] : [...ids, ...members.map(m => m.id).filter(id => !ids.includes(id))])}>
            {all ? t("Deselect all") : t("Select everyone")}
          </button>
        </div>
        {rows.map(member => {
          const index = chosen.indexOf(member)
          const selected = index >= 0
          const name = displayRosterName(member)
          const description = displayBotDescription(member)
          return <div key={member.id} className="cete_crew_member">
            <button type="button" role="checkbox" aria-checked={selected} aria-label={name} className="cete_crew_pick"
              onClick={() => setIds(selected ? ids.filter(id => id !== member.id) : [...ids, member.id])}>
              <span className="cete_check" aria-hidden="true">
                {selected && (sequence ? index + 1 : <Icon name="check" size={13} strokeWidth={2.5} />)}
              </span>
              {avatarFor(member, 32)}
              <span className="cete_crew_identity">
                <strong title={name}>{name}</strong>
                {description && <small title={description}>{description}</small>}
              </span>
            </button>
            {sequence && selected && <>
              <button type="button" className="cete_icon_btn" disabled={!index} onClick={() => move(index, -1)}
                aria-label={t("Move {name} earlier", { name })} title={t("Move {name} earlier", { name })}><Icon name="arrowUp" size={14} /></button>
              <button type="button" className="cete_icon_btn" disabled={index === chosen.length - 1} onClick={() => move(index, 1)}
                aria-label={t("Move {name} later", { name })} title={t("Move {name} later", { name })}><Icon name="arrowDown" size={14} /></button>
            </>}
          </div>
        })}
      </div>
    </div>
    {conflict && <p className="cete_crew_conflict" role="status">{t("Choose members from the list and remove @mentions from the task.")}</p>}
    <div className="cete_modal_foot">
      <button type="button" className="cete_btn cete_btn_subtle" disabled={!valid}
        onClick={() => apply(false)}>{t("Use in draft")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!valid || !goal.trim()}
        onClick={() => apply(true)}>{sequence && queued ? t("Queue sequence") : t("Start work")}<Icon name="arrowRight" size={14} /></button>
    </div>
    {prompt}
  </Dialog>
}
