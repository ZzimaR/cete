import { Notice } from '../../components/ui/Notice.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { audienceText, MemoryStart } from './MemoryStart.tsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { useDiscardGuard, usePageGuard, type PageGuard } from '../../components/ui/useDiscardGuard.tsx'
import { canOrganize, ConsolidatedList } from './ConsolidatedList.tsx'
import type { Consolidation, Finding } from '@cete/contracts/consolidation.ts'
import { formatRule, readRule, type LessonRule } from '@cete/contracts/lesson-rules.ts'
import { RuleEditor, ruleError } from './LessonRule.tsx'
import { displayBotDescription, displayError, displayRosterName, t } from '../../i18n/index.ts'
import React, { useEffect, useMemo, useState } from 'react'
import type { MemoryRecord, MemoryScope, MemoryType, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi, type MemorySavePayload } from '../../api/index.ts'
import { canBelongToProject } from '@cete/contracts/projects.ts'
import { projectLabel, useProjects } from '../workspace/projects.ts'
import { TYPE_LABELS } from './labels.ts'
import { LifetimeEditor } from './MemoryLifetime.tsx'
import { MemoryRow, type MemoryAction } from './MemoryRow.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { MenuButton, MenuItem } from '../../components/ui/Menu.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { CeteSelect, TagChipsInput } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

export interface MemoryCenterProps {
  conversation?: PublicBotRecord | null
  closeGuard?: React.RefObject<PageGuard>
  onOpenConversation?: (id: string) => void
  /** Opens the message a memory was saved from. */
  onOpenSource?: (memory: MemoryRecord) => void
  onSettings?: () => void
  revision?: number
  bots: PublicBotRecord[]
  onEditBot: (bot: PublicBotRecord) => void
  onChanged?: () => void
}

type View = 'active' | 'pending' | 'archived' | 'expired' | 'lessons'

export function MemoryCenter({ closeGuard, onOpenConversation, onOpenSource, conversation, onSettings, bots, onEditBot, onChanged, revision }: MemoryCenterProps) {
  const [view, setView] = useState<View>('active')
  /** Empty for everything, 'user' for shared preferences, otherwise an agent or room. */
  const [place, setPlace] = useState('')
  const projects = useProjects()
  const [organizing, setOrganizing] = useState(false)
  const [notice, setNotice] = useState<{ text: string; targetId?: string }>()
  const [examples, setExamples] = useState(false)
  const [approvedMove, setApprovedMove] = useState(false)
  const [toDelete, setToDelete] = useState<MemoryRecord | null>(null)
  const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<MemoryType | ''>('')
  const [memories, setMemories] = useState<MemoryRecord[]>([])
  const [findings, setFindings] = useState<Finding[]>([])
  const [groups, setGroups] = useState<Consolidation[]>([])
  const [counts, setCounts] = useState({ active: 0, pending: 0, archived: 0, expired: 0 })
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refresh, reload] = React.useReducer(n => n + 1, 0)
  const changed = () => { reload(); onChanged?.() }
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<(MemorySavePayload & { rule?: LessonRule }) | null>(null)
  const editor = React.useRef<HTMLFormElement>(null)
  const [original, setOriginal] = useState<MemoryRecord>()
  const sharedRooms = original?.publications?.length
  const moving = original && editing && (editing.scope !== original.scope || editing.scopeId !== original.scopeId ||
    (original.projectId && (editing.projectId ?? undefined) !== original.projectId) ||
    (original.scope === 'bot' && original.dmOnly && !editing.dmOnly))
  const drafts = React.useRef(new Map<string, MemorySavePayload>())
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ block: 'nearest' }) }, [editing?.id, Boolean(editing)])
  const [saving, setSaving] = useState(false)
  const pristine = React.useRef('')
  const begin = (next: NonNullable<typeof editing>) => { pristine.current = JSON.stringify(next); setEditing(next) }
  const dirty = Boolean(editing) && JSON.stringify(editing) !== pristine.current
  const guard = useDiscardGuard(dirty)
  usePageGuard(closeGuard, dirty, saving, guard.leave)

  const soloBots = useMemo(() => bots.filter(b => b.kind === 'bot'), [bots])
  const rooms = useMemo(() => bots.filter(b => b.kind === 'room'), [bots])
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const placeTarget = botById.get(place)
  const scope: MemoryScope | undefined = place === 'user' ? 'user' : placeTarget?.kind
  const preferredBot = [placeTarget, conversation].find(bot => bot?.kind === 'bot') ?? soloBots[0]
  const preferredRoom = [placeTarget, conversation].find(bot => bot?.kind === 'room') ?? rooms[0]
  const target = editing?.scopeId ? botById.get(editing.scopeId) : undefined
  const missingTarget = !!editing && editing.scope !== 'user' && (!target || target.kind !== editing.scope)
  const newAudience = (scope: MemoryScope, scopeId?: string, dmOnly = scope === 'bot') => {
    if (!editing) return
    setApprovedMove(false)
    const audience = { scope, scopeId, dmOnly, projectId: null }
    // Never carry an unsaved private note into a different audience.
    if (editing.id) return setEditing({ ...editing, ...audience })
    const key = (item: Pick<MemorySavePayload, 'scope' | 'scopeId' | 'dmOnly'>) => JSON.stringify([item.scope, item.scopeId, !!item.dmOnly])
    drafts.current.set(key(editing), editing)
    setEditing(drafts.current.get(key(audience)) ?? {
      ...audience, content: '', type: scope === 'room' ? 'decision' : 'preference',
      tags: [], importance: 3, pinned: false,
    })
  }

  // Mutations invalidate the current view. Never reload the tab a request started in.
  useEffect(() => {
    let current = true
    const timer = window.setTimeout(async () => {
      setError('')
      try {
        const res = await ceteApi.listMemories({
          status: view === 'lessons' ? 'all' : view === 'expired' ? 'active' : view,
          lessonsOnly: view === 'lessons',
          availability: view === 'expired' ? 'expired' : view === 'active' || view === 'lessons' ? 'current' : undefined,
          scope,
          scopeId: placeTarget?.id,
          type: typeFilter || undefined,
          query: query.trim() || undefined,
        })
        if (!current) return
        setGroups(res.consolidations ?? [])
        setFindings(res.findings ?? [])
        setMemories(view === 'lessons'
          ? res.memories.filter(m => m.lessonKind && m.status !== 'archived')
            .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
          : res.memories)
        setCounts({ ...res.counts, expired: res.counts.expired ?? 0 })
      } catch (err) {
        if (current) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (current) setHasLoaded(true)
      }
    }, query ? 180 : 0)
    return () => { current = false; window.clearTimeout(timer) }
  }, [view, scope, placeTarget?.id, typeFilter, query, revision, refresh])

  const show = (next: View, where = place, type = typeFilter) => {
    if (saving || (next === view && where === place && type === typeFilter)) return
    guard.leave(() => open(next, where, type))
  }
  const open = (next: View, where: string, type: MemoryType | '') => {
    setNotice(undefined)
    setExamples(false)
    setOrganizing(false)
    setEditing(null)
    setMemories([])
    setGroups([])
    setFindings([])
    setHasLoaded(false)
    setView(next)
    setPlace(where)
    setTypeFilter(type)
  }

  const openNew = (forScope?: MemoryScope, text = '') => {
    const defaultScope = forScope ?? scope ?? conversation?.kind ?? 'user'
    const defaultScopeId = defaultScope === 'bot' ? preferredBot?.id : defaultScope === 'room' ? preferredRoom?.id : undefined
    setNotice(undefined)
    setExamples(false)
    setOriginal(undefined)
    setApprovedMove(false)
    drafts.current.clear()
    begin({
      scope: defaultScope,
      dmOnly: defaultScope === 'bot',
      ...(defaultScopeId ? { scopeId: defaultScopeId } : {}),
      type: defaultScope === 'room' ? 'decision' : 'preference',
      content: text,
      tags: [],
      importance: 3,
      pinned: false,
    })
  }

  const cancel = () => {
    drafts.current.clear()
    setEditing(null)
    setError('')
  }

  const edit = (mem: MemoryRecord, content = mem.content) => {
    if (saving) return
    guard.leave(() => startEdit(mem, content))
  }
  const startEdit = (mem: MemoryRecord, content: string) => {
    setOriginal(mem)
    setNotice(undefined)
    setApprovedMove(false)
    const expired = (mem.expiresAtMs ?? Infinity) <= Date.now()
    begin({
      id: mem.id, expectedUpdatedAtMs: mem.updatedAtMs, rule: mem.lessonKind ? readRule(content) : undefined,
      scope: mem.scope, scopeId: mem.scopeId, projectId: mem.projectId ?? null, type: mem.type, content,
      tags: mem.tags ?? [], importance: mem.importance, pinned: mem.pinned, dmOnly: mem.dmOnly,
      idleDays: expired ? null : mem.idleDays, expiresAtMs: expired ? null : mem.expiresAtMs,
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving || !editing || missingTarget || (moving && !approvedMove) || (editing.rule ? ruleError(editing.rule) : !editing.content.trim())) return
    setSaving(true)
    setError('')
    try {
      const { rule, ...fields } = editing
      const { memory } = await ceteApi.saveMemory({
        ...fields,
        content: rule ? formatRule(rule) : editing.content.trim(),
        scopeId: editing.scope === 'user' ? undefined : editing.scopeId,
      })
      setEditing(null)
      drafts.current.clear()
      if (!editing.id) {
        setView('active')
        setPlace('')
        setQuery('')
        setTypeFilter('')
      }
      setNotice({
        text: t("已保存到「{name}」", { name: memory.scope === 'user' ? t("全局偏好") : displayRosterName(target) }),
        targetId: memory.scope === 'user' ? conversation?.id : memory.scopeId,
      })
      changed()
    } catch (err) {
      setError(displayError(err))
    } finally {
      setSaving(false)
    }
  }

  const handleAction = async (mem: MemoryRecord, action: MemoryAction) => {
    setNotice(undefined)
    try {
      if (action === 'pin') {
        await ceteApi.saveMemory({
          id: mem.id, expectedUpdatedAtMs: mem.updatedAtMs, scope: mem.scope,
          scopeId: mem.scopeId, content: mem.content, pinned: !mem.pinned,
        })
        return reload()
      }
      if (action === 'approve' || action === 'dismiss' || action === 'replace') {
        const res = await ceteApi.confirmMemory({ id: mem.id, action })
        if (res.stale) return setError(res.reason || t("这条记忆在建议生成后已被修改或归档，请检查最新内容或忽略此建议。"))
      } else {
        await ceteApi.memoryAction(mem.id, action)
      }
      changed()
    } catch (err) {
      setError(displayError(err))
    }
  }

  function emptyMessage() {
    if (query.trim() || typeFilter) return t("没有匹配的记忆条目。")
    if (view === 'pending') return t("没有待确认的记忆。")
    if (view === 'archived') return t("没有已归档的记忆。")
    if (view === 'expired') return t("没有已过期的记忆。")
    if (view === 'lessons') return t("这里会显示从纠正、验收退回和返工中学到的做法。")
    if (placeTarget) return t("「{name}」还没有专属记忆。可以从一条常用约定开始。", { name: displayRosterName(placeTarget) })
    return t("还没有结构化记忆。点击「新增记忆」，或在任意对话消息下点击「保存为记忆」。")
  }

  const plain = view === 'active' && !place && !query && !typeFilter
  const firstVisit = hasLoaded && !error && plain &&
    !counts.active && !counts.archived && !counts.pending && !counts.expired
  const views: Record<View, string> = {
    active: t("使用中"), pending: t("待确认"), archived: t("已归档"), expired: t("已过期"), lessons: t("经验学习"),
  }
  const clearAll = () => { setQuery(''); show('active', '', '') }
  const places = [...bots].sort((a, b) => Number(b.id === conversation?.id) - Number(a.id === conversation?.id) ||
    a.kind.localeCompare(b.kind))
  return (
    <section className="cete_page" aria-label={t("记忆")}>
      <PageHeader icon="brain" title={t("记忆")} bottomBar={
        <Tabs<View> look="line" label={t("记忆状态")} value={view} onChange={next => show(next)} items={[
          { id: 'active', label: views.active, count: !place ? counts.active || undefined : undefined },
          { id: 'pending', label: views.pending, count: !place ? counts.pending || undefined : undefined },
          { id: 'lessons', label: views.lessons },
          { id: 'archived', label: views.archived, count: !place ? counts.archived || undefined : undefined },
          { id: 'expired', label: views.expired, count: !place ? counts.expired || undefined : undefined },
        ]} />
      }>
        {!editing && <button type="button" className="cete_btn cete_btn_primary" onClick={() => openNew()}>
          <Icon name="plus" size={14} /> {t("新增记忆")}
        </button>}
      </PageHeader>
    <div className="cete_center_view cete_memory_center" data-editing={!!editing} data-empty={firstVisit}>
      <div className="cete_memory_bar">
        <label className="cete_memory_search">
          <Icon name="search" size={15} />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)}
            placeholder={t("搜索记忆")} aria-label={t("搜索记忆")} />
        </label>
        <CeteSelect ariaLabel={t("记忆范围")} value={place} onChange={next => show(view, next)} options={[
          { value: '', label: t("全部记忆") },
          { value: 'user', label: t("所有对话都会用到"), leading: <Icon name="users" size={16} /> },
          ...places.map(bot => ({ value: bot.id, label: displayRosterName(bot), leading: avatarFor(bot, 20) })),
        ]} />
        <MenuButton label={t("筛选")} text={t("筛选")} icon="filter" className="cete_btn cete_memory_filter"
          filtered={view !== 'active' || !!typeFilter}>{() => <>
          <div role="group" aria-label={t("记忆状态")}>
            <span className="cete_menu_title">{t("状态")}</span>
            {(Object.keys(views) as View[]).map(key => <MenuItem key={key} checked={view === key} onClick={() => show(key)}>
              {views[key]}{key !== 'lessons' && !place && <small>{counts[key]}</small>}
            </MenuItem>)}
          </div>
          <div role="group" aria-label={t("按类型筛选")}>
            <span className="cete_menu_title">{t("类型")}</span>
            {([['', t("全部类型")], ...Object.entries(TYPE_LABELS)] as [MemoryType | '', string][]).map(([key, label]) =>
              <MenuItem key={key} checked={typeFilter === key} onClick={() => show(view, place, key)}>{label}</MenuItem>)}
          </div>
        </>}</MenuButton>
        <MenuButton label={t("更多操作")} className="cete_icon_btn cete_memory_menu">{() => <>
          {!!counts.active && <MenuItem icon="sparkle" onClick={() => setExamples(!examples)}>{examples ? t("收起示例") : t("试用示例")}</MenuItem>}
          {canOrganize({ records: memories, groups, findings }) &&
            <MenuItem icon="book" onClick={() => setOrganizing(true)}>{t("归纳记忆")}</MenuItem>}
          {onSettings && <MenuItem icon="settings" onClick={onSettings}>{t("记忆设置")}</MenuItem>}
        </>}</MenuButton>
      </div>
      {(view !== 'active' || typeFilter) && <div className="cete_memory_filters">
        {view !== 'active' && <button type="button" aria-label={t("取消筛选：{name}", { name: views[view] })} onClick={() => show('active')}>
          {views[view]}<Icon name="close" size={13} /></button>}
        {typeFilter && <button type="button" aria-label={t("取消筛选：{name}", { name: TYPE_LABELS[typeFilter] })}
          onClick={() => show(view, place, '')}>{TYPE_LABELS[typeFilter]}<Icon name="close" size={13} /></button>}
      </div>}
      {!!counts.pending && view === 'active' && !editing && <button type="button" className="cete_memory_waiting" onClick={() => show('pending', '', '')}>
        <span>{t("有 {count} 条记忆等你确认", { count: counts.pending })}</span><Icon name="chevronRight" size={15} />
      </button>}

      {notice && <Notice tone="success" actions={notice.targetId && botById.has(notice.targetId) && onOpenConversation &&
        <button type="button" className="cete_btn cete_btn_sm" onClick={() => onOpenConversation(notice.targetId!)}>{t("去对话里试试")}</button>}>
        {notice.text}
      </Notice>}
      {hasLoaded && !editing && !error && (examples || (!counts.active && plain)) &&
        <MemoryStart bot={preferredBot} room={preferredRoom} onUse={openNew} />}
      {error ? <Notice tone="error">{error}</Notice> : null}

      {editing ? (
        <form ref={editor} className="cete_cfg_card cete_center_editor" onSubmit={handleSave} aria-busy={saving}
          inert={saving || undefined}>
          <div className="cete_cfg_head">
            <strong>{editing.id ? t("编辑记忆") : t("新增记忆")}</strong>
            <button type="button" disabled={saving} className="cete_icon_btn" onClick={cancel} title={t("取消")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <div className="cete_field_grid">
            {!editing.rule && <>
              <div className="cete_field">
                <span className="cete_label">{t("谁可以使用")}</span>
                <CeteSelect
                  ariaLabel={t("记忆作用域")}
                  value={editing.scope}
                  onChange={v => {
                    const nextScope = v as MemoryScope
                    const nextScopeId = nextScope === 'bot' ? preferredBot?.id : nextScope === 'room' ? preferredRoom?.id : undefined
                    newAudience(nextScope, nextScopeId)
                  }}
                  options={[
                    { value: 'user', label: t("全局偏好（所有智能体）") },
                    { value: 'bot', label: t("智能体记忆（单个智能体）") },
                    { value: 'room', label: t("群聊记忆（单个群聊）") },
                  ]}
                />
              </div>
              {editing.scope !== 'user' ? (
                <div className="cete_field">
                  <span className="cete_label">{editing.scope === 'bot' ? t("目标智能体") : t("目标群聊")}</span>
                  <CeteSelect
                    ariaLabel={t("选择目标")}
                    value={editing.scopeId ?? ''}
                    onChange={v => newAudience(editing.scope, v)}
                    placeholder={editing.scope === 'bot' ? t("选择智能体") : t("选择群聊")}
                    options={(editing.scope === 'bot' ? soloBots : rooms).map(b => ({
                      value: b.id,
                      label: displayRosterName(b),
                      sub: displayBotDescription(b) || undefined,
                      leading: avatarFor(b, 20),
                    }))}
                  />
                </div>
              ) : null}
            </>}
          </div>
          {editing.scope === 'bot' && !editing.rule ? (
            <label className="cete_member_row">
              <input
                type="checkbox"
                checked={Boolean(editing.dmOnly)}
                onChange={e => newAudience(editing.scope, editing.scopeId, e.target.checked)}
              />
              {t("仅用于你和该智能体的单聊")}
            </label>
          ) : null}
          {!editing.rule && (projects.length > 0 || editing.projectId) && canBelongToProject(editing) && (
            <div className="cete_field">
              <span className="cete_label">{t("用在哪些项目")}</span>
              <CeteSelect ariaLabel={t("用在哪些项目")} value={editing.projectId ?? ''}
                onChange={id => { setApprovedMove(false); setEditing({ ...editing, projectId: id || null }) }}
                options={[
                  { value: '', label: t("所有项目") },
                  ...(editing.projectId && !projects.some(({ id }) => id === editing.projectId)
                    ? [{ value: editing.projectId, label: projectLabel(projects, editing.projectId), leading: <Icon name="folder" size={16} /> }] : []),
                  ...projects.map(({ id, cwd }) => ({ value: id, label: projectLabel(projects, id), sub: cwd, leading: <Icon name="folder" size={16} /> })),
                ]} />
            </div>
          )}
          {!editing.rule && <div className="cete_audience">{audienceText(editing.scope, target, !!editing.dmOnly)}</div>}
          {moving && <label className="cete_member_row">
            <input type="checkbox" checked={approvedMove} onChange={e => setApprovedMove(e.target.checked)} />
            {t("我已检查内容，确认更改使用范围")}
          </label>}
          {editing.rule ? <RuleEditor rule={editing.rule} onChange={rule => setEditing({ ...editing, rule })} /> : <label className="cete_field">
            {t("记忆内容")}
            <textarea
              className="cete_textarea"
              required
              rows={3}
              maxLength={4000}
              placeholder={t("例如：默认使用简体中文回复，先给结论再展开细节。")}
              value={editing.content}
              onChange={e => setEditing({ ...editing, content: e.target.value })}
            />
          </label>}
          <details className="cete_memory_options" key={JSON.stringify([editing.scope, editing.scopeId, editing.dmOnly, editing.id])} open={!!editing.id}>
            <summary>{t("类型、标签与保留方式")}</summary>
            <div className="cete_field_grid">
              <div className="cete_field">
                <span className="cete_label">{t("类型")}</span>
                <CeteSelect
                  ariaLabel={t("记忆类型")}
                  value={editing.type ?? 'fact'}
                  onChange={v => setEditing({ ...editing, type: v as MemoryType })}
                  options={typeOptions}
                />
              </div>
              <div className="cete_field">
                <span className="cete_label">{t("重要度 (1-5)")}</span>
                <CeteSelect
                  ariaLabel={t("重要度")}
                  value={String(editing.importance ?? 3)}
                  onChange={v => setEditing({ ...editing, importance: Number(v) })}
                  options={[
                    { value: '5', label: t("5 · 核心") },
                    { value: '4', label: t("4 · 重要") },
                    { value: '3', label: t("3 · 普通") },
                    { value: '2', label: t("2 · 较低") },
                    { value: '1', label: t("1 · 参考") },
                  ]}
                />
              </div>
              <LifetimeEditor value={editing} onChange={lifetime => setEditing({ ...editing, ...lifetime })} />
            </div>
            <div className="cete_hint">{t("过期后停止引用，仍可在「已过期」中重新启用。")}</div>
            <div className="cete_field">
              <span className="cete_label">{t("标签（可选）")}</span>
              <TagChipsInput
                ariaLabel={t("标签")}
                placeholder={t("例如：写作风格、中文、报告（回车添加）")}
                values={editing.tags ?? []}
                onChange={tags => setEditing({ ...editing, tags })}
              />
            </div>
            <div className="cete_center_checks">
              <label className="cete_member_row">
                <input
                  type="checkbox"
                  checked={Boolean(editing.pinned)}
                  onChange={e => setEditing({ ...editing, pinned: e.target.checked })}
                />
                {t("置顶（每次优先加载）")}
              </label>
            </div>
          </details>
          {sharedRooms ? <div role="note" className="cete_lesson_help">
            <Icon name="users" size={16} />
            <span>{t("修改原文会停用 {count} 个群的共享结论。新内容不会同步，需要时请重新共享。", { count: sharedRooms })}</span>
          </div> : null}
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || (editing.rule ? Boolean(ruleError(editing.rule)) : !editing.content.trim()) || missingTarget || !!(moving && !approvedMove)}>
              {saving ? t("保存中...") : t("保存记忆")}
            </button>
            <button type="button" className="cete_btn" disabled={saving} onClick={cancel}>{t("取消")}</button>
          </div>
        </form>
      ) : null}

      {view === 'lessons' && (
        <div className="cete_lesson_help">
          <Icon name="book" size={16} />
          <span>{t("退回意见需确认后才会引用。返工经验只用于原执行人在本群的同类任务。")}</span>
        </div>
      )}
      {view === 'expired' && <div className="cete_lesson_help">
        <Icon name="history" size={15} />
        <span>{t("过期记忆已停止引用。重新启用前可以修改内容和保留方式。")}</span>
      </div>}
      <div className="cete_center_list">
        {!hasLoaded ? <p className="cete_hint">{t("加载中...")}</p> : null}
        {hasLoaded && !editing && !error && memories.length === 0 && (counts.active > 0 || !plain) ? (
          <div className="cete_memory_none">
            <p className="cete_hint">{emptyMessage()}</p>
            {!plain && <button type="button" className="cete_memory_link" onClick={clearAll}>{t("查看全部记忆")}</button>}
          </div>
        ) : null}
        <ConsolidatedList key={JSON.stringify([view, place, typeFilter, query])} records={memories} groups={groups} findings={findings} bots={bots} projects={projects}
          organizing={organizing} onOrganized={() => setOrganizing(false)} onOpen={onEditBot} onChange={changed}>
          {mem => <MemoryRow key={mem.id} item={mem} expired={view === 'expired'} searching={!!query.trim()} rooms={rooms}
            onAction={(item, action) => void handleAction(item, action)} onEdit={edit} onDelete={setToDelete}
            onSource={onOpenSource} reload={changed} />}
        </ConsolidatedList>
      </div>

      {view === 'active' && !place && !query && !typeFilter && (soloBots.some(b => b.roleMemory?.content?.trim()) || rooms.some(r => r.channelMemory?.trim())) ? (
        <details className="cete_memory_fixed">
          <summary>{t("手写的智能体说明与群备忘")}</summary>
          <div>
            {soloBots.filter(b => b.roleMemory?.content?.trim()).map(bot => (
              <button type="button" className="cete_workspace_result" key={bot.id} onClick={() => onEditBot(bot)}>
                <strong>{t("{name}（智能体说明）", { name: displayRosterName(bot) })}</strong>
                <span>{bot.roleMemory?.enabled ? t("已启用") : t("已关闭")} · {t("点击编辑")}</span>
              </button>
            ))}
            {rooms.filter(r => r.channelMemory?.trim()).map(room => (
              <button type="button" className="cete_workspace_result" key={room.id} onClick={() => onEditBot(room)}>
                <strong>{t("{name}（群备忘）", { name: displayRosterName(room) })}</strong>
                <span>{t("点击编辑")}</span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
      {guard.prompt}
      {toDelete && (() => {
        const readable = toDelete.content.replace(/^例外「([^「」\r\n]+)」：/gm, (_, when: string) => t("例外：{when} → ", { when }))
        return (
        <ConfirmDialog
          title={t("永久删除这条记忆？")}
          message={t("删除后无法恢复。\n{preview}", { preview: readable.length > 80 ? readable.slice(0, 80) + '…' : readable })}
          confirmLabel={t("永久删除")}
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            setToDelete(null)
            void handleAction(toDelete, 'remove')
          }}
        />
        )
      })()}
    </div>
    </section>
  )
}
