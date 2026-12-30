import type { DispatchMode, PublicBotRecord } from '@cete/contracts/types.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { displayRosterName, t } from '../../i18n/index.ts'
import { useState } from 'react'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Handbook } from './Handbook.tsx'
import { shortcutKeys, shortcutDescriptions } from '../../components/ui/shortcuts.ts'
import { avatarFor } from '../../components/avatars/avatars.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'

const examples = [
  ['chat', 'users', 'Discuss together', 'Explore different perspectives', 'We want to build a tool people use every day. Suggest one idea each, then choose one to try.'],
  ['parallel', 'layers', 'Work in parallel', 'Start two tasks at once', 'Prepare a product launch. The first member drafts the announcement and the second makes a launch checklist.'],
  ['review', 'check', 'Ask for a review', 'One works, another reviews', 'Improve the least clear error message in this project. Preserve existing behavior and add tests.'],
  ['sequence', 'relay', 'Work in sequence', 'Hand off after each step', 'First, outline a user interview. Then have the second member write an invitation based on the outline.'],
] as const

function RoomExamples({ members, fill }: {
  members: PublicBotRecord[]
  fill?: (text: string, mode: DispatchMode) => void
}) {
  const [first, second] = members
  if (!first || !second) return null
  const draft = (mode: DispatchMode, text: string) => {
    if (mode === 'chat') return t(text)
    const task = mode === 'review' && first.mode === 'chat' ? 'Write a weekly update with progress, risks and plans for next week.' : text
    return '@' + first.name + ' @' + second.name + ' ' + t(task)
  }
  return <div className="cete_starters" aria-label={t("Examples")}>
    {examples.map(([mode, icon, label, hint, text]) =>
      <button type="button" className="cete_starter" data-mode={mode} key={mode} disabled={!fill}
        onClick={() => fill?.(draft(mode, text), mode)}>
        <span className="cete_guide_icon"><Icon name={icon} size={17} /></span>
        <span><b>{t(label)}</b><small>{t(hint)}</small></span>
        <Icon name="cornerDownRight" size={14} />
      </button>)}
    <small>{fill ? t("Choose an example to draft. Review before sending.") : t("Finish your draft or current task first.")}</small>
  </div>
}

export function Guide({ bot, members, fill, actions, room, selectRoom }: {
  bot: PublicBotRecord | null
  room?: PublicBotRecord
  selectRoom: (id: string) => void
  members: PublicBotRecord[]
  fill?: (text: string, mode: DispatchMode) => void
  actions: Record<'team' | 'workspace' | 'memory' | 'skills' | 'tasks' | 'schedule' | 'host', () => void>
}) {
  const [section, setSection] = useState<'home' | 'book' | 'keys'>('home')
  const links = [
    ['host', 'layers', 'Workspace tools', 'Review available file, terminal, web and collaboration tools'],
    ['team', 'users', 'Set up a room', 'Let the butler suggest members'],
    ['workspace', 'folder', 'Connect a local project', 'Set the working folder for this session'],
    ['tasks', 'check', 'Track work', 'See tasks, revisions and reviews'],
    ['memory', 'brain', 'Remember my preferences', 'Save a memory for yourself or a room'],
    ['skills', 'sparkle', 'Reuse a workflow', 'Create a skill, then type / in a session to use it'],
    ['schedule', 'clock', 'Schedule work', 'Schedule recurring tasks and see past runs'],
  ] as const
  return <section className="cete_page" aria-label={t("Quick guide")}>
    <PageHeader icon="book" title={t("Quick guide")} bottomBar={
      <Tabs look="line" label={t("Quick guide")} value={section} onChange={setSection} items={[
        { id: 'home', label: t("Quick actions") }, { id: 'book', label: t("Handbook") }, { id: 'keys', label: t("Keyboard shortcuts") },
      ]} />
    } />
    <div className="cete_scroll"><div className="cete_guide" data-wide={section === 'book' || undefined}>
      {section === 'book' && <Handbook />}
      {section === 'home' && <>
      {members.length >= 2 && bot && <>
        <h3>{avatarFor(bot, 22)}{displayRosterName(bot)}</h3>
        <RoomExamples members={members} fill={fill} />
      </>}
      {members.length < 2 && room && <button type="button" className="cete_starter cete_guide_room" onClick={() => selectRoom(room.id)}>
        {avatarFor(room, 33)}
        <span><b>{t("Try working together")}</b><small>{displayRosterName(room)} · {t("Discuss, delegate and review")}</small></span>
        <Icon name="arrowRight" size={15} />
      </button>}
      <div className="cete_guide_grid">
        {links.map(([key, icon, label, hint]) => key === 'workspace' && !bot ? null :
          <button key={key} type="button" className="cete_starter" onClick={actions[key]}>
            <span className="cete_guide_icon"><Icon name={icon} size={17} /></span>
            <span><b>{t(label)}</b><small>{t(hint)}</small></span>
            <Icon name="chevronRight" size={14} />
          </button>)}
      </div>
      </>}
      {section === 'keys' && <dl className="cete_guide_keys">
          {shortcutDescriptions.map(([key, label]) => <div key={key}>
            <dt>{t(label)}</dt><dd><kbd>{shortcutKeys(key)}</kbd>{key === 1 && <> – <kbd>9</kbd></>}</dd>
          </div>)}
        </dl>}
    </div></div>
  </section>
}
