import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PublicBotRecord, TeamDraft } from '../shared/types.ts'
import { ROLE_TEMPLATES } from '../shared/roles.ts'
import { useShellDialog } from './workbench/useShellDialog.ts'
import { BotAvatar, getPreset } from './avatars.tsx'
import { ceteApi } from './api.ts'
import { Icon } from './icons.tsx'
import { t } from './i18n.ts'
import { ROOM_MODE_META } from './workbench/display.tsx'

const teams = [
  {
    title: '修复搭档', icon: 'wrench', ids: ['developer', 'reviewer'], mode: 'relay',
    goal: '修小问题，核对改动', agreement: '先复现再修复，由另一人独立验证。说明哪些测试还没跑。',
  },
  {
    title: '回归排查组', icon: 'search', ids: ['tester', 'developer', 'reviewer'], mode: 'relay',
    goal: '定位反复出现的问题，验证修复', agreement: '测试先复现并留下可重跑的用例，开发修复，复核按原始要求核对修复前后的结果。说明尚未运行的检查。',
  },
  {
    title: '软件交付组', icon: 'layers', ids: ['coordinator', 'developer', 'reviewer'], mode: 'coordinator',
    goal: '拆分需求，汇总交付', agreement: '先明确验收条件，再实施和自测。复核时按原需求检查，单列未解决的问题。',
  },
  {
    title: '科研分析组', icon: 'brain', ids: ['coordinator', 'researcher', 'analyst', 'reviewer'], mode: 'coordinator',
    goal: '查证来源，复算数据', agreement: '结论附来源和计算依据。把尚未验证的推测单独列出。',
  },
  {
    title: '内容编辑组', icon: 'edit', ids: ['researcher', 'editor', 'reviewer'], mode: 'relay',
    goal: '整理材料，撰写和校对', agreement: '先核实素材再成稿。保留出处，标明待核实的说法。',
  },
  {
    title: '产品设计组', icon: 'layers', ids: ['product', 'ux', 'reviewer'], mode: 'coordinator',
    goal: '把需求变成界面流程和验收样例', agreement: '产品负责人确认范围，设计师交付界面状态表，复核者独立走查主路径和失败路径。汇总时交付需求稿、界面状态表和待决项。',
  },
  {
    title: '文档验收组', icon: 'edit', ids: ['docs', 'tester', 'reviewer'], mode: 'relay',
    goal: '让另一位成员照着指南完成一次安装', agreement: '文档作者整理步骤，测试人员在授权环境逐步验证，复核者列出阻碍首次使用的缺口。交付修订稿和每一步的验证记录。',
  },
  {
    title: '需求评审组', icon: 'brain', ids: ['product', 'developer', 'tester', 'reviewer'], mode: 'roundtable',
    goal: '分别评估用户价值、实现成本和测试风险', agreement: '产品、研发和测试分别给出判断依据。复核者找出冲突和遗漏，列出必须先验证的假设。交付优先级、风险和下一步验证计划。',
  },
] as const

const specialties = {
  coordinator: { avatar: 'blue-whale', output: '分工表与交付清单' },
  developer: { avatar: 'octopus', output: '实现改动与自测记录' },
  tester: { avatar: 'pufferfish', output: '复现步骤与回归用例' },
  reviewer: { avatar: 'orca', output: '独立复核报告' },
  researcher: { avatar: 'narwhal', output: '来源与证据清单' },
  analyst: { avatar: 'dolphin', output: '计算步骤与结果表' },
  editor: { avatar: 'jellyfish', output: '校订稿与待核实项' },
  product: { avatar: 'humpback', output: '需求稿与验收样例' },
  ux: { avatar: 'beluga', output: '界面状态表与交互流程' },
  docs: { avatar: 'sperm-whale', output: '分步指南与版本说明' },
} as const

type Role = TeamDraft['roles'][number]
function makeRole(id: typeof ROLE_TEMPLATES[number]['id']): Role {
  const item = ROLE_TEMPLATES.find(template => template.id === id)!
  return { name: t(item.name), avatarPreset: specialties[id].avatar, mode: item.mode, description: t(item.description), systemPrompt: t(item.prompt) }
}

interface Props {
  initialMode: 'single' | 'team'
  bots: PublicBotRecord[]
  onClose: () => void
  onCreated: (id: string) => void
}

export function ButlerWizard({ initialMode, bots, onClose, onCreated }: Props) {
  const [single, setSingle] = useState(initialMode === 'single')
  const dialog = useShellDialog()
  const [query, setQuery] = useState('')
  const matches = (...values: string[]) => {
    const text = values.join(' ').toLocaleLowerCase()
    return query.trim().toLocaleLowerCase().split(/\s+/).every(part => text.includes(part))
  }
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<TeamDraft>()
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

  function preview(next: TeamDraft, reuse = false) {
    setReused(reuse)
    const used = new Set(taken)
    const name = suggest(next.name, used)
    const roles = next.roles.map(r => ({ ...r, name: suggest(r.name, used) }))
    setRenamed(name !== next.name || roles.some((r, i) => r.name !== next.roles[i]?.name))
    setError('')
    setIndex(single ? 0 : -1)
    setDraft({ ...next, name, roles })
  }

  async function generate() {
    setBusy(true)
    setError('')
    const controller = new AbortController()
    request.current = controller
    try {
      preview(await ceteApi.draftTeam(prompt.trim(), single, controller.signal))
    } catch (e) {
      if (!controller.signal.aborted) setError(t('生成失败，可直接选用下方模板。') + ' ' + (e as Error).message)
    } finally {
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
      <label>{t('助手名称')}<input autoFocus={single} className="cete_input" maxLength={80} value={role.name} onChange={e => update({ name: e.target.value })} /></label>
      <label>{t('工作模式')}<select className="cete_input" value={role.mode} onChange={e => update({ mode: e.target.value as Role['mode'] })}>
        <option value="chat">{t('仅对话')}</option><option value="agent">{t('按权限使用工具')}</option>
      </select></label>
    </div>
    <label>{t('助手简介')}<input className="cete_input" value={role.description} maxLength={200} onChange={e => update({ description: e.target.value })} /></label>
    <label>{t('长期职责')}<textarea className="cete_textarea" rows={4} maxLength={4000} value={role.systemPrompt} onChange={e => update({ systemPrompt: e.target.value })} /></label>
    {role.mode === 'agent' && <div className="cete_hint">{t('职责说明不会限制工具权限。只读检查请选「交付验收」。')}</div>}
  </>

  return (
    <dialog ref={dialog} className="cete_modal cete_wizard" aria-labelledby="cete-wizard-title"
      onCancel={e => { e.preventDefault(); if (!(draft && busy)) onClose() }}>
      <div className="cete_modal_head">
        <span className="cete_guide_icon"><Icon name={draft ? 'check' : single ? 'sparkle' : 'users'} size={20} /></span>
        <div className="cete_modal_title_wrap">
          <div className="cete_modal_title" id="cete-wizard-title">{draft ? t('确认分工') : t('人才市场')}</div>
          {!draft && <div className="cete_modal_sub">{t('本地模板可直接预览，确认后才会创建。')}</div>}
        </div>
        <button className="cete_btn" disabled={!!draft && busy} onClick={onClose}>{t('取消')}</button>
      </div>
      <div key={draft ? 'preview' : 'start'} className="cete_modal_body">
        {!draft ? <>
          <div className="cete_segment">
            {[true, false].map(value => <button key={String(value)} className="cete_segment_opt" data-active={single === value}
              aria-pressed={single === value} disabled={busy} onClick={() => { setSingle(value); setError('') }}>
              {value ? t('单个助手') : t('协作团队')}
            </button>)}
          </div>
          <div className="cete_wizard_templates">
            <div className="cete_market_search">
              <Icon name="search" size={16} />
              <input type="search" aria-label={t('搜索人才市场')} placeholder={t('搜索职责、交付物或团队')}
                value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            {sources.length > 0 && <select className="cete_input" value="" aria-label={t('沿用已有团队分工')} disabled={busy}
              onChange={e => {
                const source = sources.find(b => b.id === e.target.value)
                if (!source) return
                preview({
                  name: source.name, description: '', roomMode: source.roomMode ?? 'relay',
                  roles: source.memberIds.map(id => {
                    const { name, description, systemPrompt } = bots.find(b => b.id === id)!
                    return { name, description, systemPrompt, mode: 'chat' }
                  }),
                }, true)
              }}>
              <option value="">{t('沿用已有团队分工')}</option>
              {sources.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select>}
          </div>
          <div className="cete_wizard_cards">
            {single ? ROLE_TEMPLATES.filter(item => matches(t(item.title), t(item.name), t(item.description), t(specialties[item.id].output), item.id)).map(item => (
              <button key={item.id} disabled={busy} onClick={() => preview({ name: '', description: '', roles: [makeRole(item.id)] })}>
                <span className="cete_wizard_team">
                  <BotAvatar seed={item.id} preset={specialties[item.id].avatar} letter={item.title[0]!}
                    color={getPreset(specialties[item.id].avatar)?.color ?? '#137563'} size={30} />
                  <strong>{t(item.title)}</strong><span>{item.mode === 'agent' ? t('可用工具') : t('仅对话')}</span>
                </span>
                <span>{t(item.description)}</span>
                <small>{t('交付')} · {t(specialties[item.id].output)}</small>
              </button>
            )) : teams.map(team => {
              const roles = team.ids.map(makeRole)
              const description = team.ids.map(id => t(ROLE_TEMPLATES.find(item => item.id === id)!.title)).join(' · ')
              if (!matches(t(team.title), t(team.goal), t(team.agreement), description)) return null
              return <button key={team.title} data-icon={team.icon} disabled={busy}
                title={ROOM_MODE_META[team.mode].label + ' · ' + description} onClick={() => preview({
                  name: t(team.title), description: t(team.goal), roles, roomMode: team.mode, channelMemory: t(team.agreement),
                })}>
                <span className="cete_wizard_team"><span className="cete_guide_icon"><Icon name={team.icon} size={17} /></span><strong>{t(team.title)}</strong>
                  <span>{t('新增 {count} 位助手', { count: roles.length })}</span>
                </span>
                <span>{t(team.goal)}</span>
                <small>{description}</small>
              </button>
            })}
          </div>
          <p className="cete_market_empty cete_hint">{t('没有匹配项')}</p>
          <div className="cete_wizard_generate">
            <textarea className="cete_textarea" rows={2} maxLength={4000} disabled={busy} value={prompt}
              aria-label={t('创建需求')} onChange={e => setPrompt(e.target.value)}
              placeholder={single ? t('例如，帮我检查论文的统计方法，标出缺失的证据。') : t('比如，找人写初稿，再请另一位检查事实。')} />
            <button className="cete_btn cete_btn_primary" disabled={busy || !prompt.trim()} onClick={generate}>
              <Icon name="sparkle" size={15} />{busy ? t('正在生成…') : t('生成草稿')}
            </button>
          </div>
          {error && <div role="alert" className="cete_modal_error">{error}</div>}
        </> : <>
          {reused ? <div className="cete_hint">{t('新助手默认只对话。请核对复制的简介和职责。不会复制聊天、记忆、权限或工作目录。')}</div>
            : renamed && <div className="cete_hint">{t('重名的成员或群聊已自动加上编号。')}</div>}
          {single ? fields : <>
            {draft.channelMemory && <p className="cete_market_plan">{draft.channelMemory}</p>}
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
                    <span className="cete_role_initial" aria-hidden="true">{Array.from(r.name.trim())[0] || i + 1}</span>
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
        </>}
      </div>
      {draft && (issue || error) && <div role="alert" className="cete_modal_error">{issue || error}</div>}
      {draft && <div className="cete_modal_foot">
        <button className="cete_btn" disabled={busy} onClick={() => { setDraft(undefined); setError('') }}>{t('重新选择')}</button>
        <button className="cete_btn cete_btn_primary" disabled={busy || !!issue} onClick={save}>{busy ? t('创建中…') : t('确认创建')}</button>
      </div>}
    </dialog>
  )
}
