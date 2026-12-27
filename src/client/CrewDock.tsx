import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { starters, type StarterId } from '../shared/starters.ts'
import { ROLE_TEMPLATES } from '../shared/roles.ts'
import type { CollabTaskRecord, PublicBotRecord, TeamDraft } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { BotAvatar, getPreset } from './avatars.tsx'
import { Icon } from './icons.tsx'
import { avatarFor, relativeTime, ROOM_MODE_META, type BotStateFor } from './workbench/display.tsx'
import { NeedMark } from './attention/NeedMark.tsx'
import { displayBotName, displayTaskMessage, t } from './i18n.ts'
import { BUTLER_DESCRIPTION, BUTLER_NAME } from '../shared/butler.ts'
import { categories, makeRole, makeTeam, specialties, teams, type CategoryId, type RoleId } from './role-library.ts'

// Show a mix of specialties before the full catalog, preserving order within filters.
const featured: RoleId[] = ['developer', 'analyst', 'video-script', 'daily-qa', 'product', 'reviewer', 'docs']
const overview = [...featured.map(id => ROLE_TEMPLATES.find(role => role.id === id)!),
  ...ROLE_TEMPLATES.filter(role => !featured.includes(role.id))]

const symbols = {
  all: 'grid', engineering: 'code', product: 'layers', research: 'chart',
  writing: 'edit', video: 'video', daily: 'home',
} as const
const filters = [{ id: 'all', label: '全部' }, ...categories] as const
export type Specialty = CategoryId | 'all'

function Lighthouse() {
  return <svg className="cete_pier" aria-hidden="true" viewBox="0 0 190 136" fill="none"
    stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
    <path stroke="none" fill="currentColor" opacity=".07" d="m58 45 129-31v38L58 48z" />
    <path opacity=".38" d="M0 95h26m50 0h114M0 100h47m13 0h65m34 0h31M21 109h43m11 0h9m43 0h45m-75 10h35" />
    <path d="m9 100 10-6 6-1 7-6 10 1m23 0 10-2 9 9m-43-4 5-38h14l5 38M43 53h20v-4H43zM47 49v-7h12v7m-15-7 9-7 9 7zm9-7v-4" />
    <path fill="currentColor" stroke="none" d="m46 60 15-5 1 8-17 6zm-2 17 19-6 1 8-21 7zM51 91v-4a2 2 0 0 1 4 0v4z"/>
    <g className="cete_gulls"><path d="M94 34q5 0 7 4 1-5 6-6M119 25q4-1 6 3 1-4 5-5" /></g>
    <g className="cete_skiff">
      <path d="M124 94h32l-5 5h-22zM140 92V63l-14 28h14m4-22 9 21h-9z" />
    </g>
  </svg>
}

function roleIndex(id: RoleId) {
  const item = ROLE_TEMPLATES.find(entry => entry.id === id)!
  const info = specialties[id]
  return [id, item.title, item.name, item.description, info.output, info.keywords]
}

type Props = {
  onButler?: () => void
  bots: PublicBotRecord[]
  openStarter: (id: StarterId) => void
  single: boolean
  disabled: boolean
  category: Specialty
  select: (id: Specialty) => void
  query: string
  clear: () => void
  preview: (draft: TeamDraft, output?: string) => void
  /** The user's own agents, shown instead of the catalog. */
  mine?: ReactNode
}

/** Every agent the user already has, with its state and its last work. */
export function MyCrew({ bots, query, stateFor, open, hire }: {
  bots: PublicBotRecord[]; query: string; stateFor: BotStateFor; open: (id: string) => void; hire: () => void
}) {
  const words = query.trim().toLowerCase().split(/\s+/)
  const [tasks, setTasks] = useState<CollabTaskRecord[]>([])
  useEffect(() => {
    let current = true
    // Without tasks the last message still says what an agent did.
    void ceteApi.listTasks({ limit: 100 }).then(result => { if (current) setTasks(result.tasks) }).catch(() => {})
    return () => { current = false }
  }, [])
  const rows = bots.filter(bot => bot.kind === 'bot' && words.every(word =>
    [displayBotName(bot.id, bot.name), bot.name, bot.description].join(' ').toLowerCase().includes(word))).map(bot => {
    const live = stateFor(bot.id)
    const task = tasks.filter(item => item.ownerId === bot.id && item.updatedAtMs > (bot.lastMessageAtMs ?? 0))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0]
    return { bot, live, at: task?.updatedAtMs ?? bot.lastMessageAtMs ?? 0,
      note: live.label ?? live.note ?? (task?.objective || displayTaskMessage(bot.lastMessagePreview ?? '') || bot.description || t('还没有工作记录')) }
  }).sort((a, b) => Number(Boolean(b.live.need)) - Number(Boolean(a.live.need)) ||
    Number(b.live.state !== 'idle') - Number(a.live.state !== 'idle') || b.at - a.at)
  return <>
    <div className="cete_wizard_cards">{rows.map(({ bot, live, at, note }) =>
      <button key={bot.id} type="button" data-agent={bot.id} onClick={() => open(bot.id)}>
        {avatarFor(bot, 40, live.state, live.state !== 'idle')}
        <span className="cete_dock_copy"><strong>{displayBotName(bot.id, bot.name)}</strong><span>{note}</span></span>
        {live.need ? <NeedMark need={live.need} /> : <small>{live.state !== 'idle' && live.label ? t('进行中') : relativeTime(at || undefined) || t('空闲')}</small>}
        <Icon name="chevronRight" size={15} />
      </button>)}</div>
    {!rows.length && <div className="cete_dock_empty" role="status">
      <Icon name="search" size={23} />{t('没有符合条件的智能体')}
      <button type="button" className="cete_btn" onClick={hire}>{t('去招募')}</button>
    </div>}
  </>
}

export function CrewDock({ onButler, bots, openStarter, single, disabled, category, select, query, clear, preview, mine }: Props) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { list.current?.scrollTo(0, 0) }, [category, query, single, Boolean(mine)])
  const words = query.trim().toLowerCase().split(/\s+/)
  const matches = (id: CategoryId, values: string[]) => {
    if (category !== 'all' && category !== id) return false
    const label = categories.find(entry => entry.id === id)!.label
    const text = [label, ...values].flatMap(value => [value, t(value)]).join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  }
  // What was added already is under the user's own agents.
  const presets = starters.filter(item => single === !('members' in item) && !bots.some(bot => bot.id === item.id) &&
    matches(item.category, [item.name, item.description, item.label])).map(item => {
    const access = 'mode' in item ? item.mode === 'agent' ? t('可用工具') : t('仅对话') : t('{count} 个智能体', { count: item.members.length })
    return <button key={item.id} type="button" data-starter={item.id} disabled={disabled} onClick={() => openStarter(item.id)}>
      <BotAvatar seed={item.id} preset={item.avatar} color={getPreset(item.avatar)?.color ?? '#545352'} letter={item.name[0]!} size={40} />
      <span className="cete_dock_copy"><strong>{t(item.name)}<i>{t(item.label)}</i></strong>
        <span>{t(item.description)}</span></span>
      <small>{access}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  })
  const roles = category === 'all' && !query.trim() ? overview : ROLE_TEMPLATES
  const results = single ? roles.filter(item =>
    matches(specialties[item.id].category, roleIndex(item.id))).map(item => {
    const info = specialties[item.id]
    return <button key={item.id} data-role={item.id} type="button" disabled={disabled}
      onClick={() => preview({ name: '', description: '', roles: [makeRole(item.id)] }, t(info.output))}>
      <BotAvatar seed={item.id} preset={info.avatar} color={getPreset(info.avatar)?.color ?? '#545352'} letter={t(item.title)[0]!} size={40} />
      <span className="cete_dock_copy"><strong>{t(item.name)}<i>{t(item.title)}</i></strong><span>{t(item.description)}</span></span>
      <small>{item.mode === 'agent' ? t('可用工具') : t('仅对话')}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  }) : teams.filter(team => matches(team.category,
    [team.title, team.goal, team.agreement, ...team.ids.flatMap(roleIndex)])).map(team => {
    const members = team.ids.map(id => t(ROLE_TEMPLATES.find(item => item.id === id)!.title)).join(' · ')
    return <button key={team.id} type="button" disabled={disabled} title={ROOM_MODE_META[team.mode].label + ' · ' + members} onClick={() => preview(makeTeam(team))}>
      <span className="cete_dock_pair" aria-hidden="true">
        {team.ids.slice(0, 2).map(id => <BotAvatar key={id} seed={id} preset={specialties[id].avatar} color={getPreset(specialties[id].avatar)?.color ?? '#545352'} letter="" size={23} />)}
      </span>
      <span className="cete_dock_copy"><strong>{t(team.title)}</strong><span>{t(team.goal)}</span></span>
      <small>{t('{count} 个智能体', { count: team.ids.length })}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  })
  const butler = onButler && single && category === 'all' && [BUTLER_NAME, t(BUTLER_NAME), t(BUTLER_DESCRIPTION)].join(' ').toLowerCase().includes(query.trim().toLowerCase()) &&
    <button type="button" data-starter="bot-assistant" disabled={disabled} onClick={onButler}>
      <BotAvatar seed="bot-assistant" preset="orca" color="#4d6bfe" letter="C" size={40} />
      <span className="cete_dock_copy"><strong>{t(BUTLER_NAME)}</strong><span>{t(BUTLER_DESCRIPTION)}</span></span>
      <small>{t('可用工具')}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  return <>
    <aside className="cete_dock_rail">
      <div id="cete-wizard-title"><Icon name="fish" size={24} />{t('鱼才码头')}</div>
      <div className="cete_dock_filters" role="group" aria-label={t('按职责筛选')}>
        {filters.map(({ id, label }) => <button type="button" key={id} aria-pressed={!mine && category === id}
          onClick={() => select(id)}><Icon name={symbols[id]} size={17} />{t(label)}</button>)}
      </div>
      <Lighthouse />
    </aside>
    <div className="cete_dock_mobile_filter">
      <select aria-label={t('按职责筛选')} value={mine ? '' : category} onChange={e => select(e.currentTarget.value as Specialty)}>
        {mine && <option value="" disabled>{t('职责')}</option>}
        {filters.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </select>
    </div>
    <div className="cete_dock_list" ref={list}>
      {mine || <div className="cete_wizard_cards">{butler}{presets}{results}</div>}
      {!mine && !butler && !presets.length && results.length === 0 && <div className="cete_dock_empty" role="status">
        <Icon name="search" size={23} />
        {single ? t('没有符合条件的智能体') : t('没有符合条件的团队')}
        <button type="button" className="cete_btn" onClick={clear}>{t('清除筛选')}</button>
      </div>}
    </div>
  </>
}
