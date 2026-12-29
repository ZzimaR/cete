import { Notice } from '../../components/ui/Notice.tsx'
import { BUTLER_ID, butlerProfile, BUTLER_NAME, BUTLER_DESCRIPTION } from '@cete/contracts/butler.ts'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_ROOM_MODE, isRoomMode, type PublicBotRecord, type TeamDraft } from '@cete/contracts/types.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { useDiscardGuard } from '../../components/ui/useDiscardGuard.tsx'
import { useShellDialog } from '../../components/ui/useShellDialog.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { displayBotDescription, displayBotName, getLocale, t } from '../../i18n/index.ts'
import { ROOM_MODE_META, ROOM_MODE_ORDER } from '../teams/roomModes.ts'
import type { BotStateFor } from '../attention/NeedMark.tsx'
import { makeRole, type Role } from '../teams/role-library.ts'
import { CrewDock, MyCrew, type Specialty } from '../teams/CrewDock.tsx'
import { starters, type StarterId } from '@cete/contracts/starters.ts'
import type { StudioKind } from '@cete/contracts/studios.ts'
import { StudioForm } from '../teams/StudioForm.tsx'
import { permissionOptions, useStandingPolicy } from '../agents/permissionOptions.ts'

type DockTab = 'mine' | 'single' | 'team'
const wizardRoomModes = ['coordinator', ...ROOM_MODE_ORDER.filter(mode => mode !== 'coordinator')] as const

interface Props {
  initialMode: DockTab
  disconnected: boolean
  botStateFor: BotStateFor
  onOpenAgent: (id: string) => void
  bots: PublicBotRecord[]
  onClose: () => void
  /** Start from an empty editor instead of a template. */
  onBlank: (kind: 'bot' | 'room') => void
  /** Offered only while the built-in butler is missing. */
  onButler?: () => void
  onCreated: (id: string, example?: string) => void
}

interface Member { id: string; name: string; note?: string; avatar?: string; mode: 'chat' | 'agent'; existing?: PublicBotRecord }

/** The same three answers before anything is added: what it does, what it can touch, what will appear. */
function HirePreview({ does, output, members, room, children }: {
  does: string; output?: string; members: Member[]; room?: string
  /** Editable member rows, shown in place of the plain list. */
  children?: ReactNode
}) {
  const tools = members.filter(member => member.mode === 'agent')
  const standing = useStandingPolicy()
  const defaults = permissionOptions[standing]
  const reused = tools.flatMap(member => member.existing ? [member.existing] : [])
  const added = members.filter(member => !member.existing).length
  return <div className="cete_hire">
    <dl>
      <dt>{t('做什么')}</dt>
      <dd>{does}{output && <small>{t('会交给你：{output}', { output })}</small>}</dd>
      <dt>{t('能接触什么')}</dt>
      <dd>{!tools.length ? t('仅对话，不能直接读写工作目录。') : <>
        {tools.length > reused.length && <>{t('新成员默认权限为「{access}」。', { access: defaults.title })}{defaults.desc}</>}
        {reused.length > 0 && <div>{t('已有成员在群工作目录中沿用各自的权限。')}{reused.map(member =>
          t('{name}（{access}）', { name: member.name, access: permissionOptions[member.permissionPreset ?? standing].title })).join(t('、'))}</div>}
      </>}{tools.length > 0 && tools.length < members.length &&
        <small>{t('只有 {names} 可以使用工作区工具。', { names: new Intl.ListFormat(getLocale()).format(tools.map(member => member.name)) })}</small>}</dd>
      <dt>{t('会添加')}</dt>
      <dd>{!room && members.length === 1 ? t('智能体「{name}」', { name: members[0]!.name }) : [added === 1 ? t('1 个智能体') : added ? t('{count} 个智能体', { count: added }) : '', room ? t('群聊「{name}」', { name: room }) : ''].filter(Boolean).join(t('和'))}
        {members.length > added && <small>{t('已有的智能体会直接加入，不会重复创建')}</small>}</dd>
    </dl>
    {children ?? ((room || members.length > 1) && <ul>{members.map(member => <li key={member.id}>
      <BotAvatar seed={member.id} preset={member.avatar} size={32} letter={member.name[0] ?? ''} />
      <span><strong>{member.name}</strong>{member.note && <small>{member.note}</small>}</span>
      <em>{member.existing ? t('已添加') : member.mode === 'agent' ? t('可用工具') : t('仅对话')}</em>
    </li>)}</ul>)}
  </div>
}

export function ButlerWizard({ initialMode, disconnected, botStateFor, onOpenAgent, bots, onClose, onBlank, onButler, onCreated }: Props) {
  const [tab, setTab] = useState<DockTab>(initialMode === 'mine' && !bots.some(bot => bot.kind === 'bot') ? 'single' : initialMode)
  const single = tab !== 'team'
  // Built-in agents keep fixed identities, so they are previewed as they are.
  const [starter, setStarter] = useState<StarterId | 'butler'>()
  const [studio, setStudio] = useState<StudioKind>()
  const [studioDirty, setStudioDirty] = useState(false)
  const dialog = useShellDialog()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Specialty>('all')
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<TeamDraft>()
  // An untouched template can be picked again. Generated or edited text cannot.
  const [pristine, setPristine] = useState<string>()
  const guard = useDiscardGuard(studio ? studioDirty : draft ? JSON.stringify(draft) !== pristine : Boolean(prompt.trim()))
  const [index, setIndex] = useState(-1)
  const expanded = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    expanded.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const [renamed, setRenamed] = useState(false)
  const [reused, setReused] = useState(false)
  // Details stay folded for a template. Generated text and names that clash need a look first.
  const [adjust, setAdjust] = useState(false)
  const [output, setOutput] = useState('')
  const [example, setExample] = useState('')
  const [useExample, setUseExample] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const taken = new Set(bots.map(bot => bot.name.toLowerCase()))
  const role = draft?.roles[index]
  const names = draft ? [...(single ? [] : [draft.name]), ...draft.roles.map(r => r.name)].map(n => n.trim().toLowerCase()) : []
  const issue = names.includes('') ? t('请填写名称')
    : names.some((name, i) => taken.has(name) || names.indexOf(name) !== i) ? t('名称重复，请修改后创建')
    : draft?.roles.some(r => !r.systemPrompt.trim()) ? t('请填写每位成员的职责') : ''

  function suggest(name: string, used: Set<string>) {
    let candidate = name
    for (let i = 2; used.has(candidate.toLowerCase()); i++) {
      const suffix = ' ' + i
      candidate = name.slice(0, 80 - suffix.length) + suffix
    }
    used.add(candidate.toLowerCase())
    return candidate
  }

  const sources = !draft && !single ? bots.filter(b => b.kind === 'room' && b.memberIds.length >= 2 &&
    b.memberIds.length <= 8 && b.memberIds.every(id => bots.some(m => m.kind === 'bot' && m.id === id))) : []

  function preview(next: TeamDraft, reuse = false, generated = false, result = '', sample = '') {
    setOutput(result)
    setExample(sample)
    setUseExample(false)
    setReused(reuse)
    const used = new Set(taken)
    const name = suggest(next.name, used)
    const roles = next.roles.map(r => ({ ...r, name: suggest(r.name, used) }))
    setRenamed(name !== next.name || roles.some((r, i) => r.name !== next.roles[i]?.name))
    setError('')
    setIndex(single ? 0 : -1)
    const shown = { ...next, name, roles }
    setAdjust(generated || reuse)
    setPristine(generated ? undefined : JSON.stringify(shown))
    setDraft(shown)
  }

  async function generate() {
    setBusy(true)
    setError('')
    const controller = new AbortController()
    request.current = controller
    try {
      preview(await ceteApi.draftTeam(prompt.trim(), single, controller.signal), false, true)
    } catch (e) {
      if (!controller.signal.aborted) setError(t('未能生成草稿，请重试或选用模板。') + ' ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function addStarter() {
    if (busy || !starter) return
    if (starter === 'butler') return onButler?.()
    setBusy(true)
    setError('')
    try {
      const bot = await ceteApi.openStarter(starter)
      onCreated(bot.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  async function save() {
    if (!draft || busy || issue) return
    setBusy(true)
    setError('')
    try {
      const created = await ceteApi.saveTeamDraft(draft)
      const target = created.at(-1)
      if (!target) throw new Error(t('未收到创建结果，请刷新后检查。'))
      onCreated(target.id, useExample && example ? example : undefined)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  function update(patch: Partial<Role>) {
    if (draft) setDraft({ ...draft, roles: draft.roles.map((r, i) => i === index ? { ...r, ...patch } : r) })
    setError('')
  }

  const preset = starters.find(item => item.id === starter)
  const presetMembers: Member[] = starter === 'butler'
    ? [{ id: BUTLER_ID, name: t(BUTLER_NAME), note: t(BUTLER_DESCRIPTION), avatar: butlerProfile.avatarPreset, mode: butlerProfile.mode }]
    : !preset ? [] : ('members' in preset ? preset.members : [preset.id]).map(id => {
      const item = starters.find(entry => entry.id === id)!
      const existing = bots.find(bot => bot.id === id)
      return { id, name: existing?.name ?? t(item.name), note: existing ? displayBotDescription(existing) : t(item.description), avatar: existing?.avatarPreset ?? item.avatar,
        mode: existing?.mode ?? ('mode' in item ? item.mode : 'chat'), existing }
    })
  const presetTitle = starter === 'butler' ? t(BUTLER_NAME) : preset ? t(preset.name) : ''
  const fields = role && <>
    <div className="cete_wizard_row">
      <label>{t('智能体名称')}<input autoFocus={single} className="cete_input" maxLength={80} value={role.name} onChange={e => update({ name: e.target.value })} /></label>
      <label>{t('工作模式')}<select className="cete_input" value={role.mode} onChange={e => update({ mode: e.target.value as Role['mode'] })}>
        <option value="chat">{t('仅对话')}</option><option value="agent">{t('按权限使用工具')}</option>
      </select></label>
    </div>
    <label>{t('智能体简介')}<input className="cete_input" value={role.description} maxLength={200} onChange={e => update({ description: e.target.value })} /></label>
    <label>{t('长期职责')}<textarea className="cete_textarea" rows={4} maxLength={4000} value={role.systemPrompt} onChange={e => update({ systemPrompt: e.target.value })} /></label>
    {role.mode === 'agent' && <div className="cete_hint">{t('职责说明不会限制工具权限。只读检查请选「交付验收」。')}</div>}
  </>

  return (
    <dialog ref={dialog} closedby="any" onKeyDown={e => {
        // Browsers may refuse to cancel a second close request, so handle Escape before it becomes one.
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        e.preventDefault()
        if (!((studio || draft) && busy) && !guard.asking) guard.leave(onClose)
      }} className="cete_modal cete_wizard" data-browse={!draft && !starter && !studio} aria-labelledby="cete-wizard-title"
      onCancel={e => { e.preventDefault(); if (!((studio || draft) && busy) && !guard.asking) guard.leave(onClose) }}>
      {studio ? <StudioForm kind={studio} disconnected={disconnected} busy={busy} setBusy={setBusy} onDirty={() => setStudioDirty(true)}
        back={() => guard.leave(() => { setStudio(undefined); setStudioDirty(false) })}
        close={() => guard.leave(onClose)} created={onCreated} /> : starter ? <>
        <div className="cete_modal_head">
          {preset && 'members' in preset ? <Icon name="users" size={22} />
            : <BotAvatar seed={starter} preset={presetMembers[0]?.avatar} size={34} letter={presetTitle[0] ?? ''} />}
          <div className="cete_modal_title_wrap"><div className="cete_modal_title" id="cete-wizard-title">{presetTitle}</div></div>
          <button type="button" className="cete_dock_close" disabled={busy} aria-label={t('取消')} title={t('取消')} onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <div className="cete_modal_body">
          <HirePreview does={t(preset ? preset.description : BUTLER_DESCRIPTION)} members={presetMembers}
            room={preset && 'members' in preset ? t(preset.name) : undefined} />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="cete_modal_foot">
          <button type="button" className="cete_btn" disabled={busy} onClick={() => { setStarter(undefined); setError('') }}>{t('返回')}</button>
          <button type="button" className="cete_btn cete_btn_primary" autoFocus disabled={busy} onClick={() => void addStarter()}>{busy ? t('正在添加…') : t('添加')}</button>
        </div>
      </> : !draft ? <>
        <button className="cete_dock_close" aria-label={t('取消')} title={t('取消')} onClick={() => guard.leave(onClose)}>
          <Icon name="close" size={18} />
        </button>
        <div className="cete_dock_tabs">
          {([['mine', t('我的智能体')], ['single', t('招募')], ['team', t('团队模板')]] as const).map(([value, label]) => <button key={value} type="button"
            aria-pressed={tab === value} disabled={busy} onClick={() => { setTab(value); setError('') }}>{label}</button>)}
        </div>
        <div className="cete_dock_search">
          <Icon name="search" size={16} />
          <input type="search" aria-label={t('搜索鱼才码头')} placeholder={tab === 'mine' ? t('搜索') : t('搜索职责')}
            value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <CrewDock onButler={onButler && (() => setStarter('butler'))} bots={bots} stateFor={botStateFor} openStarter={setStarter} openStudio={setStudio} single={single} disabled={busy}
          category={category} select={next => { setCategory(next); if (tab === 'mine') setTab('single') }}
          query={query} clear={() => { setQuery(''); setCategory('all') }} preview={(next, result, sample) => preview(next, false, false, result, sample)}
          mine={tab === 'mine' && <MyCrew bots={bots} query={query} stateFor={botStateFor} open={onOpenAgent} hire={() => setTab('single')} />} />
        {tab !== 'mine' && <div className="cete_dock_footer">
          <div className="cete_dock_origin">
          <button type="button" className="cete_text_action" disabled={busy}
            onClick={() => guard.leave(() => onBlank(single ? 'bot' : 'room'))}>
            <Icon name="plus" size={14} />{single ? t('从空白创建智能体') : t('从空白创建群聊')}
          </button>
          {sources.length > 0 && <select className="cete_dock_reuse" value="" aria-label={t('沿用已有团队分工')} disabled={busy}
              onChange={e => {
                const source = sources.find(b => b.id === e.target.value)
                if (!source) return
                preview({
                  name: source.name, description: '', roomMode: source.roomMode ?? DEFAULT_ROOM_MODE,
                  roles: source.memberIds.map(id => {
                    const { name, description, systemPrompt, avatarPreset } = bots.find(b => b.id === id)!
                    return { name, avatarPreset, description, systemPrompt, mode: 'chat' }
                  }),
                }, true)
              }}>
              <option value="">{t('沿用已有团队分工')}</option>
              {sources.map(room => <option key={room.id} value={room.id}>{displayBotName(room.id, room.name)}</option>)}
            </select>}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="cete_dock_generate">
            <Icon name="edit" size={17} />
            <textarea rows={1} maxLength={4000} disabled={busy} value={prompt}
              aria-label={t('创建需求')} onChange={e => setPrompt(e.target.value)}
              onKeyDown={e => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing && prompt.trim() && !busy) {
                  e.preventDefault()
                  void generate()
                }
              }}
              placeholder={single ? t('描述你需要的智能体…') : t('描述你想组建的团队…')} />
            <button type="button" aria-label={busy ? t('正在生成…') : t('生成草稿')}
              title={t('让模型起草，确认后创建')} disabled={busy || !prompt.trim()} onClick={generate}>
              <span>{busy ? t('正在生成…') : t('生成草稿')}</span>
              <Icon name={busy ? 'clock' : 'arrowUp'} size={16} strokeWidth={2} />
            </button>
          </div>
        </div>}
      </> : <>
        <div className="cete_modal_head">
          {single && role ? <BotAvatar seed={role.name} preset={role.avatarPreset} size={34} letter={role.name[0] ?? ''} />
            : <Icon name="users" size={22} />}
          <div className="cete_modal_title_wrap">
            <div className="cete_modal_title" id="cete-wizard-title">{single ? role?.name.trim() || t('未命名') : draft.name.trim() || t('未命名')}</div>
          </div>
          <button className="cete_dock_close" disabled={busy} aria-label={t('取消')} title={t('取消')} onClick={() => guard.leave(onClose)}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="cete_modal_body">
          {reused ? <div className="cete_hint">{t('新智能体默认只对话。请核对复制的简介和职责。不会复制聊天、记忆、权限或工作目录。')}</div>
            : renamed && <div className="cete_hint">{t('重名的成员或群聊已自动加上编号。')}</div>}
          {single && role ? <>
            <HirePreview does={role.description || t('按你写的职责工作')} output={output} members={[{ ...role, id: role.name, avatar: role.avatarPreset, note: role.description }]} />
            <details className="cete_agreement" open={adjust} onToggle={e => setAdjust(e.currentTarget.open)}>
              <summary><Icon name="edit" size={16} />{t('调整名称和职责')}<span /><Icon name="chevronRight" size={15} /></summary>
              <div className="cete_role_fields">{fields}</div>
            </details>
          </> : <>
            <HirePreview does={draft.description || t('一起完成你交给群聊的工作')} room={draft.name}
              members={draft.roles.map((r, i) => ({ ...r, id: String(i), avatar: r.avatarPreset }))}>
              <div className="cete_wizard_section">
                {t('成员分工')}
                {draft.roles.length < 8 && <select className="cete_input" value="" aria-label={t('添加成员')} onChange={e => {
                  const member = makeRole(e.target.value as typeof ROLE_TEMPLATES[number]['id'])
                  member.name = suggest(member.name, new Set([...taken, ...names]))
                  setIndex(draft.roles.length)
                  setDraft({ ...draft, roles: [...draft.roles, member] })
                }}>
                  <option value="" disabled>{t('添加成员')}</option>
                  {ROLE_TEMPLATES.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}
                </select>}
              </div>
              <div className="cete_wizard_members" role="group" aria-label={t('成员分工')}>
                {draft.roles.map((r, i) => (
                  <div key={i} ref={i === index ? expanded : undefined}>
                    <button className="cete_role_toggle" aria-expanded={i === index}
                      onClick={() => setIndex(i === index ? -1 : i)}>
                      <span className="cete_role_initial" aria-hidden="true">
                        <BotAvatar seed={r.name} preset={r.avatarPreset} size={32} letter={r.name.trim()[0] || String(i + 1)} />
                      </span>
                      <strong>{r.name.trim() || t('未命名')}</strong>
                      {r.description && <small>{r.description}</small>}
                      <span className="cete_role_mode">{r.mode === 'agent' ? t('可用工具') : t('仅对话')}</span>
                      <Icon name={i === index ? 'chevronDown' : 'chevronRight'} size={15} />
                    </button>
                    {i === index && <div className="cete_role_fields">
                      {fields}
                      <div className="cete_template_picker">
                        {draft.roles.length > 2 && <button className="cete_btn" onClick={() => {
                          setDraft({ ...draft, roles: draft.roles.filter((_, i) => i !== index) })
                          setIndex(-1)
                        }}>{t('移除此成员')}</button>}
                        {index > 0 && draft.roomMode === 'coordinator' && <button className="cete_btn" onClick={() => {
                          setDraft({ ...draft, roles: [r, ...draft.roles.filter((_, i) => i !== index)] })
                          setIndex(0)
                        }}>{t('设为总管')}</button>}
                      </div>
                    </div>}
                  </div>
                ))}
              </div>
            </HirePreview>
            {example && <div className="cete_team_example">
              <label><input type="checkbox" checked={useExample} disabled={busy}
                onChange={e => setUseExample(e.target.checked)} /> {t('添加后填入示例草稿')}</label>
              <div className="cete_hint">{example}</div>
              {useExample && <small>{t('可编辑，确认后再发送')}</small>}
            </div>}
            <details className="cete_agreement" open={adjust} onToggle={e => {
              setAdjust(e.currentTarget.open)
              if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
            }}>
              <summary>
                <Icon name="edit" size={16} />
                {t('调整群聊')}
                <span>{draft.channelMemory}</span>
                <Icon name="chevronRight" size={15} />
              </summary>
              <div className="cete_role_fields">
            <div className="cete_wizard_row">
              <label>{t('群聊名称')}<input className="cete_input" maxLength={80} value={draft.name}
                onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
              <label>{t('协作模式')}<select className="cete_input" aria-describedby="cete-creation-mode" value={draft.roomMode ?? DEFAULT_ROOM_MODE}
                onChange={event => {
                  const roomMode = event.target.value
                  if (isRoomMode(roomMode)) setDraft({ ...draft, roomMode })
                }}>
                {wizardRoomModes.map(mode => <option key={mode} value={mode}>{ROOM_MODE_META[mode].label}</option>)}
              </select></label>
            </div>
            <div className="cete_hint" id="cete-creation-mode">
              {draft.roomMode === 'coordinator'
                ? t('由 {name} 分工并汇总一轮回复。', { name: draft.roles[0]?.name.trim() || t('总管') })
                : ROOM_MODE_META[draft.roomMode ?? DEFAULT_ROOM_MODE].desc}
            </div>
                <label>{t('群聊简介')}<input className="cete_input" maxLength={200} value={draft.description}
                  onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
                <label>{t('群聊约定')}<textarea className="cete_textarea" rows={2} maxLength={8000} value={draft.channelMemory ?? ''}
                  placeholder={t('共享目标、约束和验收标准。临时任务留到群聊里发送。')}
                  onChange={e => setDraft({ ...draft, channelMemory: e.target.value })} /></label>
              </div>
            </details>
          </>}
        </div>
      </>}
      {draft && (issue || error) && <Notice tone="error">{issue || error}</Notice>}
      {draft && <div className="cete_modal_foot">
        <button className="cete_btn" disabled={busy} onClick={() => guard.leave(() => { setDraft(undefined); setError('') })}>{t('返回')}</button>
        <button className="cete_btn cete_btn_primary" disabled={busy || !!issue} onClick={save}>{busy ? t('正在添加…') : t('添加')}</button>
      </div>}
      {guard.prompt}
    </dialog>
  )
}
