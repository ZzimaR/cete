import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PublicBotRecord, TeamDraft } from '../shared/types.ts'
import { ROLE_TEMPLATES } from '../shared/roles.ts'
import { useDiscardGuard } from './useDiscardGuard.tsx'
import { useShellDialog } from './workbench/useShellDialog.ts'
import { BotAvatar, getPreset } from './avatars.tsx'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { displayBotName, t } from './i18n.ts'
import { ROOM_MODE_META } from './workbench/display.tsx'
import { makeRole, type Role } from './role-library.ts'
import { CrewDock, type Specialty } from './CrewDock.tsx'

interface Props {
  initialMode: 'single' | 'team'
  bots: PublicBotRecord[]
  onClose: () => void
  /** Start from an empty editor instead of a template. */
  onBlank: (kind: 'bot' | 'room') => void
  /** Offered only while the built-in butler is missing. */
  onButler?: () => void
  onCreated: (id: string) => void
}

export function ButlerWizard({ initialMode, bots, onClose, onBlank, onButler, onCreated }: Props) {
  const [single, setSingle] = useState(initialMode === 'single')
  const dialog = useShellDialog()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Specialty>('all')
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<TeamDraft>()
  // An untouched template can be picked again. Generated or edited text cannot.
  const [pristine, setPristine] = useState<string>()
  const guard = useDiscardGuard(draft ? JSON.stringify(draft) !== pristine : Boolean(prompt.trim()))
  const [index, setIndex] = useState(-1)
  const expanded = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    expanded.current?.scrollIntoView({ block: 'nearest' })
  }, [index])
  const [renamed, setRenamed] = useState(false)
  const [reused, setReused] = useState(false)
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

  function preview(next: TeamDraft, reuse = false, generated = false) {
    setReused(reuse)
    const used = new Set(taken)
    const name = suggest(next.name, used)
    const roles = next.roles.map(r => ({ ...r, name: suggest(r.name, used) }))
    setRenamed(name !== next.name || roles.some((r, i) => r.name !== next.roles[i]?.name))
    setError('')
    setIndex(single ? 0 : -1)
    const shown = { ...next, name, roles }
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

  async function openStarter(id: import('../shared/starters.ts').StarterId) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const bot = await ceteApi.openStarter(id)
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
      onCreated(target.id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  function update(patch: Partial<Role>) {
    if (draft) setDraft({ ...draft, roles: draft.roles.map((r, i) => i === index ? { ...r, ...patch } : r) })
    setError('')
  }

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
        if (!(draft && busy) && !guard.asking) guard.leave(onClose)
      }} className="cete_modal cete_wizard" data-browse={!draft} aria-labelledby="cete-wizard-title"
      onCancel={e => { e.preventDefault(); if (!(draft && busy) && !guard.asking) guard.leave(onClose) }}>
      {!draft ? <>
        <button className="cete_dock_close" aria-label={t('取消')} title={t('取消')} onClick={() => guard.leave(onClose)}>
          <Icon name="close" size={18} />
        </button>
        <div className="cete_dock_tabs">
          {[true, false].map(value => <button key={String(value)} type="button"
            aria-pressed={single === value} disabled={busy} onClick={() => { setSingle(value); setError('') }}>
            {value ? t('智能体') : t('团队模板')}
          </button>)}
        </div>
        <div className="cete_dock_search">
          <Icon name="search" size={16} />
          <input type="search" aria-label={t('搜索鱼才码头')} placeholder={t('搜索职责')}
            value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <CrewDock onButler={onButler} bots={bots} openStarter={openStarter} single={single} disabled={busy} category={category} select={setCategory}
          query={query} clear={() => { setQuery(''); setCategory('all') }} preview={next => preview(next)} />
        <div className="cete_dock_footer">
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
                  name: source.name, description: '', roomMode: source.roomMode ?? 'relay',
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
          {error && <div role="alert" className="cete_modal_error">{error}</div>}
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
        </div>
      </> : <>
        <div className="cete_modal_head">
          {single && role ? <BotAvatar seed={role.name} preset={role.avatarPreset} color={getPreset(role.avatarPreset)?.color ?? '#545352'} size={34} letter={role.name[0] ?? ''} />
            : <Icon name="users" size={22} />}
          <div className="cete_modal_title_wrap">
            <div className="cete_modal_title" id="cete-wizard-title">{single ? t('确认智能体') : t('确认分工')}</div>
          </div>
          <button className="cete_dock_close" disabled={busy} aria-label={t('取消')} title={t('取消')} onClick={() => guard.leave(onClose)}>
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="cete_modal_body">
          {reused ? <div className="cete_hint">{t('新智能体默认只对话。请核对复制的简介和职责。不会复制聊天、记忆、权限或工作目录。')}</div>
            : renamed && <div className="cete_hint">{t('重名的成员或群聊已自动加上编号。')}</div>}
          {single ? fields : <>
            {draft.channelMemory && <p className="cete_dock_plan">{draft.channelMemory}</p>}
            <div className="cete_wizard_row">
              <label>{t('群聊名称')}<input className="cete_input" maxLength={80} value={draft.name}
                onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
              <label>{t('协作模式')}<select className="cete_input" aria-describedby="cete-creation-mode" value={draft.roomMode ?? 'relay'}
                onChange={e => setDraft({ ...draft, roomMode: e.target.value as TeamDraft['roomMode'] })}>
                <option value="coordinator">{t('总管统筹')}</option><option value="relay">{t('智能协作')}</option>
                <option value="roundtable">{t('多轮圆桌')}</option><option value="once">{t('单轮发言')}</option>
              </select></label>
            </div>
            <div className="cete_hint" id="cete-creation-mode">
              {draft.roomMode === 'coordinator'
                ? t('由 {name} 分工并汇总一轮回复。', { name: draft.roles[0]?.name.trim() || t('总管') })
                : ROOM_MODE_META[draft.roomMode ?? 'relay'].desc}
            </div>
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
                      <BotAvatar seed={r.name} preset={r.avatarPreset} color={getPreset(r.avatarPreset)?.color ?? '#545352'} size={32} letter={r.name.trim()[0] || String(i + 1)} />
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
            <details className="cete_agreement" onToggle={e => {
              if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
            }}>
              <summary>
                <Icon name="edit" size={16} />
                {t('简介和约定')}
                <span>{draft.channelMemory || draft.description}</span>
                <Icon name="chevronRight" size={15} />
              </summary>
              <div className="cete_role_fields">
                <label>{t('群聊简介')}<input className="cete_input" maxLength={200} value={draft.description}
                  onChange={e => setDraft({ ...draft, description: e.target.value })} /></label>
                <label>{t('项目约定')}<textarea className="cete_textarea" rows={2} maxLength={8000} value={draft.channelMemory ?? ''}
                  placeholder={t('共享目标、约束和验收标准。临时任务留到群聊里发送。')}
                  onChange={e => setDraft({ ...draft, channelMemory: e.target.value })} /></label>
              </div>
            </details>
          </>}
        </div>
      </>}
      {draft && (issue || error) && <div role="alert" className="cete_modal_error">{issue || error}</div>}
      {draft && <div className="cete_modal_foot">
        <button className="cete_btn" disabled={busy} onClick={() => guard.leave(() => { setDraft(undefined); setError('') })}>{t('重新选择')}</button>
        <button className="cete_btn cete_btn_primary" disabled={busy || !!issue} onClick={save}>{busy ? t('创建中…') : t('确认创建')}</button>
      </div>}
      {guard.prompt}
    </dialog>
  )
}
