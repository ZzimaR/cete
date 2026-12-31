import { BUTLER_ID, butlerProfile, BUTLER_NAME, BUTLER_DESCRIPTION } from '@cete/contracts/butler.ts'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { starters, type StarterId } from '@cete/contracts/starters.ts'
import { teamAliases } from '@cete/contracts/teams.ts'
import { studioAvatars, studioCatalog, type StudioKind } from '@cete/contracts/studios.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import type { CollabTaskRecord, PublicBotRecord, TeamDraft } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { BotAvatar, getPreset, PixelSprite, avatarFor } from '../../components/avatars/avatars.tsx'
import { spriteFor } from '../../components/avatars/presets.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { relativeTime } from '../../components/ui/time.ts'
import { ROOM_MODE_META } from './roomModes.ts'
import { type BotStateFor, NeedMark } from '../attention/NeedMark.tsx'
import { displayBotDescription, displayBotName, displayRosterName, displayTaskMessage, displayTaskObjective, getLocale, t } from '../../i18n/index.ts'
import { categories, makeRole, makeTeam, specialties, teamBrief, teams, type CategoryId, type RoleId } from './role-library.ts'

// Show a mix of specialties before the full catalog, preserving order within filters.
const featured: RoleId[] = ['developer', 'analyst', 'video-script', 'daily-qa', 'product', 'reviewer', 'docs']
const overview = [...featured.map(id => ROLE_TEMPLATES.find(role => role.id === id)!),
  ...ROLE_TEMPLATES.filter(role => !featured.includes(role.id))]

const symbols = {
  all: 'grid', engineering: 'code', product: 'layers', research: 'chart',
  writing: 'edit', video: 'video', daily: 'home',
} as const
const filters = [{ id: 'all', label: 'All' }, ...categories] as const
export type Specialty = CategoryId | 'all'

/** The user's own agents swim below the pier. The ones at work come first. */
function Pier({ bots, stateFor }: { bots: PublicBotRecord[]; stateFor: BotStateFor }) {
  const working = (bot: PublicBotRecord) => stateFor(bot.id).state !== 'idle'
  const crew = bots.filter(bot => bot.kind === 'bot' && getPreset(spriteFor(bot.avatarPreset, bot.id)))
    .sort((a, b) => Number(working(b)) - Number(working(a))).slice(0, 4)
  return <div className="cete_pier" aria-hidden="true">
    <svg viewBox="0 0 96 72" fill="currentColor" shapeRendering="crispEdges">
      <path className="cete_pier_water" d="M0 26h96v46H0z" />
      <path className="cete_pier_posts" d="M7 23h3v17H7zM27 23h3v17h-3zM47 23h3v17h-3zM52 11h2v9h-2z" />
      <path className="cete_pier_deck" d="M0 20h57v3H0z" />
      <path className="cete_pier_lamp" d="M50 7h6v4h-6z" />
      <path className="cete_pier_ripple" d="M62 26h9v1h-9zM78 26h12v1H78zM58 32h6v1h-6z" />
    </svg>
    {crew.map(bot => <span key={bot.id}>
      <PixelSprite presetId={spriteFor(bot.avatarPreset, bot.id)!} size={24} state={stateFor(bot.id).state} animate={working(bot)} />
    </span>)}
  </div>
}

function TeamAvatars({ presets }: { presets: readonly string[] }) {
  return <span className="cete_dock_pair" aria-hidden="true">
    {presets.slice(0, 2).map((preset, index) =>
      <BotAvatar key={index} seed={preset} preset={preset} letter="" size={23} />)}
  </span>
}

function roleIndex(id: RoleId) {
  const item = ROLE_TEMPLATES.find(entry => entry.id === id)!
  const info = specialties[id]
  return [id, item.title, item.name, item.description, info.output, info.keywords]
}

type Props = {
  onButler?: () => void
  bots: PublicBotRecord[]
  stateFor: BotStateFor
  openStarter: (id: StarterId) => void
  openStudio: (kind: StudioKind) => void
  single: boolean
  disabled: boolean
  category: Specialty
  select: (id: Specialty) => void
  query: string
  clear: () => void
  preview: (draft: TeamDraft, output?: string, example?: string) => void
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
    [displayRosterName(bot), bot.name, displayBotDescription(bot)].join(' ').toLowerCase().includes(word))).map(bot => {
    const live = stateFor(bot.id)
    const task = tasks.filter(item => item.ownerId === bot.id && item.updatedAtMs > (bot.lastMessageAtMs ?? 0))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0]
    return { bot, live, at: task?.updatedAtMs ?? bot.lastMessageAtMs ?? 0,
      note: live.label ?? live.note ?? ((task?.objective ? displayTaskObjective(task.objective) : '') || displayTaskMessage(bot.lastMessagePreview ?? '') || displayBotDescription(bot) || t('No work yet')) }
  }).sort((a, b) => Number(Boolean(b.live.need)) - Number(Boolean(a.live.need)) ||
    Number(b.live.state !== 'idle') - Number(a.live.state !== 'idle') || b.at - a.at)
  return <>
    <div className="cete_wizard_cards">{rows.map(({ bot, live, at, note }) =>
      <button key={bot.id} type="button" data-agent={bot.id} onClick={() => open(bot.id)}>
        {avatarFor(bot, 40, live.state, live.state !== 'idle')}
        <span className="cete_dock_copy"><strong>{displayRosterName(bot)}</strong><span>{note}</span></span>
        {live.need ? <NeedMark need={live.need} /> : <small>{live.state !== 'idle' && live.label ? t('In progress') : relativeTime(at || undefined) || t('Idle')}</small>}
        <Icon name="chevronRight" size={15} />
      </button>)}</div>
    {!rows.length && <div className="cete_dock_empty" role="status">
      <Icon name="search" size={23} />{t('No matching agents')}
      <button type="button" className="cete_btn" onClick={hire}>{t('Go to Hire')}</button>
    </div>}
  </>
}

export function CrewDock({ onButler, bots, stateFor, openStarter, openStudio, single, disabled, category, select, query, clear, preview, mine }: Props) {
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { list.current?.scrollTo(0, 0) }, [category, query, single, Boolean(mine)])
  const words = query.trim().toLowerCase().split(/\s+/)
  const matches = (id: CategoryId, values: string[], team?: keyof typeof teamAliases) => {
    if (category !== 'all' && category !== id) return false
    const label = categories.find(entry => entry.id === id)!.label
    const names = team ? Object.entries(teamAliases[team] ?? {}).flat() : []
    // A shared category such as Data & research must not make both studios match every research query.
    if ([label, t(label)].some(value => value.toLowerCase() === query.trim().toLowerCase())) return true
    const text = [...(single ? [label] : []), ...names, ...values].flatMap(value => [value, t(value)]).join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  }
  const studios = single ? [] : (Object.keys(studioCatalog) as StudioKind[]).filter(kind =>
    matches('research', Object.values(studioCatalog[kind]).flatMap(spec => [spec.name, spec.description, ...spec.roles.map(([name]) => name)]), kind)
  ).map(kind => {
    const spec = studioCatalog[kind][getLocale()]
    return <button key={kind} type="button" data-studio={kind} title={spec.roles.map(([name]) => name).join(' · ')}
      disabled={disabled} onClick={() => openStudio(kind)}>
      <TeamAvatars presets={studioAvatars[kind]} />
      <span className="cete_dock_copy"><strong>{spec.name}</strong><span>{spec.description}</span></span>
      <Icon name="chevronRight" size={15} />
    </button>
  })
  // Keep the shared council here. Older starter IDs still open from history and onboarding.
  const presets = starters.filter(item => (single ? !('members' in item) : item.id === 'room-council') &&
    !bots.some(bot => bot.id === item.id) &&
    matches(item.category, [item.name, item.description, item.label], item.id === 'room-council' ? item.id : undefined)).map(item => {
    const agent = 'mode' in item
    return <button key={item.id} type="button" data-starter={item.id} disabled={disabled} onClick={() => openStarter(item.id)}>
      <BotAvatar seed={item.id} preset={item.avatar} letter={item.name[0]!} size={40} />
      <span className="cete_dock_copy"><strong>{displayBotName(item.id, item.name)}{agent && <i>{t(item.label)}</i>}</strong>
        <span>{agent ? t(item.description) : t('Discuss ideas with Moby, Orca and Lumi')}</span></span>
      {agent && <small>{item.mode === 'agent' ? t('Tool access') : t('Chat only')}</small>}
      <Icon name="chevronRight" size={15} />
    </button>
  })
  const roles = category === 'all' && !query.trim() ? overview : ROLE_TEMPLATES
  const results = single ? roles.filter(item =>
    matches(specialties[item.id].category, roleIndex(item.id))).map(item => {
    const info = specialties[item.id]
    return <button key={item.id} data-role={item.id} type="button" disabled={disabled}
      onClick={() => preview({ name: '', description: '', roles: [makeRole(item.id)] }, t(info.output))}>
      <BotAvatar seed={item.id} preset={info.avatar} letter={t(item.title)[0]!} size={40} />
      <span className="cete_dock_copy"><strong>{t(item.name)}<i>{t(item.title)}</i></strong><span>{t(item.description)}</span></span>
      <small>{item.mode === 'agent' ? t('Tool access') : t('Chat only')}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  }) : teams.filter(team => matches(team.category,
    [team.title, team.en.title, team.goal, team.en.goal, ...team.ids.flatMap(id => {
      const brief = teamBrief(team, id)
      if (brief?.name) return [brief.name, brief.description]
      // Supporting roles are shared across teams, e.g. a researcher also checks video scripts.
      return specialties[id].category === team.category ? roleIndex(id) : []
    })], team.id)).map(team => {
    const members = team.ids.map(id => t(teamBrief(team, id)?.name ?? ROLE_TEMPLATES.find(item => item.id === id)!.title)).join(' · ')
    return <button key={team.id} data-team={team.id} type="button" disabled={disabled} title={ROOM_MODE_META[team.mode].label + ' · ' + members}
      onClick={() => preview(makeTeam(team), undefined, 'example' in team ? t(team.example) : undefined)}>
      <TeamAvatars presets={team.ids.map(id => specialties[id].avatar)} />
      <span className="cete_dock_copy"><strong>{t(team.title)}</strong><span>{t(team.goal)}</span></span>
      <Icon name="chevronRight" size={15} />
    </button>
  })
  const butlerText = [BUTLER_NAME, t(BUTLER_NAME), t(BUTLER_DESCRIPTION)].join(' ').toLowerCase()
  const butler = onButler && single && category === 'all' && words.every(word => butlerText.includes(word)) &&
    <button type="button" data-starter={BUTLER_ID} disabled={disabled} onClick={onButler}>
      <BotAvatar seed={BUTLER_ID} preset={butlerProfile.avatarPreset} color={butlerProfile.avatarColor} letter="C" size={40} />
      <span className="cete_dock_copy"><strong>{t(BUTLER_NAME)}</strong><span>{t(BUTLER_DESCRIPTION)}</span></span>
      <small>{t('Tool access')}</small>
      <Icon name="chevronRight" size={15} />
    </button>
  return <>
    <aside className="cete_dock_rail">
      <div id="cete-wizard-title"><Icon name="fish" size={24} />{t('Crew Dock')}</div>
      <div className="cete_dock_filters" role="group" aria-label={t('Filter by specialty')}>
        {filters.map(({ id, label }) => <button type="button" key={id} aria-pressed={!mine && category === id}
          onClick={() => select(id)}><Icon name={symbols[id]} size={17} />{t(label)}</button>)}
      </div>
      <Pier bots={bots} stateFor={stateFor} />
    </aside>
    <div className="cete_dock_mobile_filter">
      <select aria-label={t('Filter by specialty')} value={mine ? '' : category} onChange={e => select(e.currentTarget.value as Specialty)}>
        {mine && <option value="" disabled>{t('Role')}</option>}
        {filters.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
      </select>
    </div>
    <div className="cete_dock_list" ref={list}>
      {mine || <div className="cete_wizard_cards" data-teams={!single}>{butler}{single && presets}{results}{studios}{!single && presets}</div>}
      {!mine && !butler && !presets.length && !studios.length && results.length === 0 && <div className="cete_dock_empty" role="status">
        <Icon name="search" size={23} />
        {single ? t('No matching agents') : t('No matching teams')}
        <button type="button" className="cete_btn" onClick={clear}>{t('Clear filters')}</button>
      </div>}
    </div>
  </>
}
