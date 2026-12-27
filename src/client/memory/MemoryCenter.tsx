import { PageHeader } from '../workbench/PageFrame.tsx'
import { audienceText, MemoryStart } from './MemoryStart.tsx'
import { ConfirmDialog } from '../ConfirmDialog.tsx'
import { ConsolidatedList } from './ConsolidatedList.tsx'
import type { Consolidation, Finding } from '../../shared/consolidation.ts'
import { formatRule, readRule, type LessonRule } from '../../shared/lesson-rules.ts'
import { RuleEditor, ruleError, RuleText } from './LessonRule.tsx'
import { localize, t } from '../i18n.ts'
import React, { useEffect, useMemo, useState } from 'react'
import type { MemoryRecord, MemoryScope, MemoryType, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi, type MemorySavePayload } from '../api.ts'
import { LifetimeBadge, LifetimeEditor } from './MemoryLifetime.tsx'
import { MemoryDetails, MemoryDiff } from './MemoryDetails.tsx'
import { LessonOrigin, MemoryEntity } from './LessonOrigin.tsx'
import { Icon } from '../icons.tsx'
import { CeteSelect, TagChipsInput } from '../ui.tsx'
import { avatarFor } from '../workbench/display.tsx'

export interface MemoryCenterProps {
  conversation?: PublicBotRecord | null
  closeGuard?: React.MutableRefObject<(() => boolean) | undefined>
  onOpenConversation?: (id: string) => void
  /** Opens the message a memory was saved from. */
  onOpenSource?: (memory: MemoryRecord) => void
  onSettings?: () => void
  revision?: number
  bots: PublicBotRecord[]
  onEditBot: (bot: PublicBotRecord) => void
  onChanged?: () => void
}

type TabKey = 'expired' | 'lessons' | 'all' | 'user' | 'bot' | 'room' | 'pending' | 'archived'

const SCOPE_LABELS: Record<MemoryScope, string> = localize({
  user: t("全局偏好"),
  bot: t("智能体记忆"),
  room: t("群聊记忆"),
})

export const TYPE_LABELS: Record<MemoryType, string> = localize({
  preference: '偏好',
  fact: '事实',
  decision: '决策',
  constraint: '约束',
  summary: '摘要',
})

export function MemoryCenter({ closeGuard, onOpenConversation, onOpenSource, conversation, onSettings, bots, onEditBot, onChanged, revision }: MemoryCenterProps) {
  const [tab, setTab] = useState<TabKey>('all')
  const [currentOnly, setCurrentOnly] = useState(false)
  const [notice, setNotice] = useState<{ text: string; targetId?: string }>()
  const [examples, setExamples] = useState(false)
  const [approvedMove, setApprovedMove] = useState(false)
  const [toDelete, setToDelete] = useState<MemoryRecord | null>(null)
  const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))
  const section = tab === 'pending' || tab === 'archived' ? tab : 'all'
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
    (original.scope === 'bot' && original.dmOnly && !editing.dmOnly))
  const drafts = React.useRef(new Map<string, MemorySavePayload>())
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ block: 'nearest' }) }, [editing?.id, Boolean(editing)])
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!closeGuard) return
    closeGuard.current = () => !saving && (!editing || window.confirm(t("放弃正在编辑的记忆？")))
    return () => { closeGuard.current = undefined }
  }, [closeGuard, editing, saving])

  const soloBots = useMemo(() => bots.filter(b => b.kind === 'bot'), [bots])
  const rooms = useMemo(() => bots.filter(b => b.kind === 'room'), [bots])
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const localTarget = currentOnly && tab === conversation?.kind ? conversation : undefined
  const preferredBot = conversation?.kind === 'bot' ? conversation : soloBots[0]
  const preferredRoom = conversation?.kind === 'room' ? conversation : rooms[0]
  const target = editing?.scopeId ? botById.get(editing.scopeId) : undefined
  const missingTarget = !!editing && editing.scope !== 'user' && (!target || target.kind !== editing.scope)
  const newAudience = (scope: MemoryScope, scopeId?: string, dmOnly = scope === 'bot') => {
    if (!editing) return
    setApprovedMove(false)
    const audience = { scope, scopeId, dmOnly }
    // Never carry an unsaved private note into a different audience.
    if (editing.id) return setEditing({ ...editing, ...audience })
    const key = (item: typeof audience | MemorySavePayload) => JSON.stringify([item.scope, item.scopeId, !!item.dmOnly])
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
          status: tab === 'lessons' ? 'all' : section === 'all' ? 'active' : section,
          lessonsOnly: tab === 'lessons',
          availability: tab === 'expired' ? 'expired' : section === 'all' ? 'current' : undefined,
          scope: tab === 'user' || tab === 'bot' || tab === 'room' ? tab : undefined,
          scopeId: localTarget?.id,
          type: typeFilter || undefined,
          query: query.trim() || undefined,
        })
        if (!current) return
        setGroups(res.consolidations ?? [])
        setFindings(res.findings ?? [])
        setMemories(tab === 'lessons'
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
  }, [tab, localTarget?.id, section, typeFilter, query, revision, refresh])

  const switchTab = (next: TabKey, current = false) => {
    if (saving || (next === tab && current === currentOnly)) return
    if (editing && !window.confirm(t("放弃正在编辑的记忆？"))) return
    setNotice(undefined)
    setExamples(false)
    setCurrentOnly(current)
    setEditing(null)
    setMemories([])
    setGroups([])
    setFindings([])
    setHasLoaded(false)
    setTab(next)
  }

  const openNew = (scope?: MemoryScope, text = '') => {
    const defaultScope = scope ?? (tab === 'bot' || tab === 'room' || tab === 'user' ? tab : conversation?.kind ?? 'user')
    const defaultScopeId = defaultScope === 'bot' ? preferredBot?.id : defaultScope === 'room' ? preferredRoom?.id : undefined
    setNotice(undefined)
    setExamples(false)
    setOriginal(undefined)
    setApprovedMove(false)
    drafts.current.clear()
    setEditing({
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
    if (saving || (editing && !window.confirm(t("放弃正在编辑的记忆？")))) return
    setOriginal(mem)
    setNotice(undefined)
    setApprovedMove(false)
    const expired = (mem.expiresAtMs ?? Infinity) <= Date.now()
    setEditing({
      id: mem.id, expectedUpdatedAtMs: mem.updatedAtMs, rule: mem.lessonKind ? readRule(content) : undefined,
      scope: mem.scope, scopeId: mem.scopeId, type: mem.type, content,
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
        setTab('all')
        setCurrentOnly(false)
        setQuery('')
        setTypeFilter('')
      }
      setNotice({
        text: t("已保存到「{name}」", { name: memory.scope === 'user' ? t("全局偏好") : target?.name ?? '' }),
        targetId: memory.scope === 'user' ? conversation?.id : memory.scopeId,
      })
      changed()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleAction = async (mem: MemoryRecord, action: 'pin' | 'archive' | 'restore' | 'remove' | 'approve' | 'dismiss' | 'replace') => {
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
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function emptyMessage() {
    if (query.trim() || typeFilter) return t("没有匹配的记忆条目。")
    if (localTarget) return t("「{name}」还没有专属记忆。可以从一条常用约定开始。", { name: localTarget.name })
    if (tab === 'pending') return t("没有待确认的记忆。")
    if (tab === 'archived') return t("没有已归档的记忆。")
    if (tab === 'expired') return t("没有已过期的记忆。")
    if (tab === 'lessons') return t("这里会显示从纠正、验收退回和返工中学到的做法。")
    return t("还没有结构化记忆。点击「新增记忆」，或在任意对话消息下点击「保存为记忆」。")
  }

  const firstVisit = hasLoaded && !error && tab === 'all' && !query && !typeFilter &&
    !counts.active && !counts.archived && !counts.pending && !counts.expired
  return (
    <section className="cete_page" aria-label={t("记忆")}>
      <PageHeader icon="brain" title={t("记忆")}>
        {!editing && <button type="button" className="cete_btn cete_btn_primary" onClick={() => openNew()}>
          <Icon name="plus" size={14} /> {t("新增记忆")}
        </button>}
      </PageHeader>
    <div className="cete_center_view cete_memory_center" data-editing={!!editing} data-empty={firstVisit}>
      <div className="cete_memory_shortcuts">
        {conversation && <button type="button" className="cete_scope_shortcut" aria-pressed={!!localTarget}
          onClick={() => switchTab(localTarget ? 'all' : conversation.kind, !localTarget)}>
          {avatarFor(conversation, 20)}<span>{t("只看「{name}」", { name: conversation.name })}</span>
          {localTarget && <Icon name="check" size={14} />}
        </button>}
        {!!counts.active && !editing && <button type="button" className="cete_memory_link" aria-expanded={examples}
          onClick={() => setExamples(!examples)}>{t("试用示例")}</button>}
        {onSettings && <button type="button" className="cete_memory_link" onClick={onSettings}>
          <Icon name="settings" size={14} />{t("记忆偏好")}</button>}
      </div>
      <div className="cete_center_toolbar">
        <div className="cete_segment" role="tablist" aria-label={t("记忆状态")}>
          {([
            ['all', `${t("全部")} (${counts.active})`],
            ['pending', `${t("待确认")} (${counts.pending})`],
            ['archived', `${t("已归档")} (${counts.archived})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              className="cete_segment_opt"
              aria-selected={section === key}
              data-active={section === key}
              onClick={() => switchTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="cete_center_filters">
          <input
            className="cete_input"
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t("搜索记忆内容或标签...")}
            aria-label={t("搜索记忆")}
          />
          {section === 'all' && <CeteSelect
            ariaLabel={t("记忆范围")}
            value={tab}
            onChange={v => switchTab(v as TabKey)}
            options={[
              { value: 'all', label: t("全部范围") },
              ...Object.entries(SCOPE_LABELS).map(([value, label]) => ({ value, label })),
              { value: 'lessons', label: t("经验学习") },
              { value: 'expired', label: t("已过期") + ' (' + counts.expired + ')' },
            ]}
          />}
          <CeteSelect
            ariaLabel={t("按类型筛选")}
            value={typeFilter}
            onChange={v => setTypeFilter(v as MemoryType | '')}
            options={[
              { value: '', label: t("全部类型") },
              ...typeOptions,
            ]}
          />
        </div>
      </div>

      {notice && <div className="cete_saved_note" role="status">
        <Icon name="check" size={15} />{notice.text}
        {notice.targetId && botById.has(notice.targetId) && onOpenConversation &&
          <button type="button" className="cete_memory_link" onClick={() => onOpenConversation(notice.targetId!)}>
            {t("去对话里试试")}<Icon name="chevronRight" size={14} />
          </button>}
      </div>}
      {hasLoaded && !editing && !error && (examples || (!counts.active && tab === 'all' && !query && !typeFilter)) &&
        <MemoryStart bot={preferredBot} room={preferredRoom} onUse={openNew} />}
      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}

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
                      label: b.name,
                      sub: b.description || undefined,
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

      {tab === 'lessons' && (
        <div className="cete_lesson_help">
          <Icon name="book" size={16} />
          <span>{t("退回意见需确认后才会引用。返工经验只用于原执行人在本群的同类任务。")}</span>
        </div>
      )}
      {tab === 'expired' && <div className="cete_lesson_help">
        <Icon name="history" size={15} />
        <span>{t("过期记忆已停止引用。重新启用前可以修改内容和保留方式。")}</span>
      </div>}
      <div className="cete_center_list">
        {!hasLoaded ? <p className="cete_hint">{t("加载中...")}</p> : null}
        {hasLoaded && !editing && !error && memories.length === 0 && (counts.active > 0 || tab !== 'all' || !!query || !!typeFilter) ? (
          <div className="cete_cfg_card">
            <p className="cete_hint">{emptyMessage()}</p>
            {(query || typeFilter || localTarget) && <button type="button" className="cete_memory_link" onClick={() => {
              setQuery(''); setTypeFilter(''); switchTab('all')
            }}>{t("清除筛选")}</button>}
          </div>
        ) : null}
        <ConsolidatedList key={JSON.stringify([tab, typeFilter, query])} records={memories} groups={groups} findings={findings} bots={bots}
          onOpen={onEditBot} onChange={changed}>
          {mem => {
            const alternatives = mem.suggestedAction === 'add' && !!mem.targetMemoryId && !!mem.previousContent
            const pinLabel = mem.pinned ? t("取消置顶") : t("置顶")
            const scopeEntity = mem.scope !== 'user' && mem.scopeId ? botById.get(mem.scopeId) : undefined
            return (
              <div className="cete_cfg_card cete_memory_card" key={mem.id}>
                <div className="cete_memory_card_head" data-compact={mem.status === 'active' && tab !== 'expired'}>
                  <div className="cete_memory_badges">
                    {mem.pinned ? <span className="cete_chip" data-tone="agent">{t("已置顶")}</span> : null}
                    {mem.lessonKind ? <LessonOrigin item={mem} bots={bots} onOpen={onEditBot} /> : <>
                    {scopeEntity ? (
                      <MemoryEntity bot={scopeEntity} onOpen={onEditBot} />
                    ) : (
                      <span className="cete_chip" data-tone={mem.scope === 'room' ? 'room' : undefined}>
                        {SCOPE_LABELS[mem.scope]} · {mem.scope === 'user' ? t("全部智能体") : mem.scopeId}
                      </span>
                    )}
                    <span className="cete_chip">{TYPE_LABELS[mem.type]}</span>
                    {mem.published && <span className="cete_chip" data-tone="room">{t("已共享")}</span>}
                    {mem.scope === 'bot' && <span className="cete_chip">
                      {mem.sessionOnly ? t("仅限原会话") : mem.dmOnly ? t("仅单聊") : mem.scopeId && mem.sourceConversationId === mem.scopeId
                        ? t("来自单聊 · 群聊可用") : t("单聊与群聊")}
                    </span>}
                    </>}
                    {mem.correctedBy && <span className="cete_chip" data-tone="warn">
                      {mem.correctedBy.partial ? t("部分已更正") : t("已更正")}
                    </span>}
                    <LifetimeBadge item={mem} />
                    {mem.lessonKind && mem.status === 'pending' && <span className="cete_chip">{t("待确认")}</span>}
                    {!mem.lessonKind && (mem.tags ?? []).map(tag => <span className="cete_chip" key={tag}>#{tag}</span>)}
                  </div>
                  <div className="cete_memory_actions">
                    {mem.status === 'pending' ? (
                      <>
                        {alternatives && <button type="button" className="cete_btn" disabled={(mem.expiresAtMs ?? Infinity) <= Date.now()}
                          onClick={() => void handleAction(mem, 'replace')}>{t("替换原记录")}</button>}
                        <button type="button" disabled={(mem.expiresAtMs ?? Infinity) <= Date.now()} className={alternatives ? "cete_btn" : "cete_btn cete_btn_primary"} onClick={() => void handleAction(mem, 'approve')}>
                          {mem.suggestedAction === 'update' || mem.suggestedAction === 'merge'
                            ? t("确认更新")
                            : mem.suggestedAction === 'archive'
                              ? t("确认归档")
                              : alternatives ? t("两条都留") : mem.lessonKind ? t("确认记住") : t("确认新增")}
                        </button>
                        <button type="button" className="cete_btn" onClick={() => void handleAction(mem, 'dismiss')}>
                          {t("忽略")}
                        </button>
                      </>
                    ) : mem.status !== 'archived' ? (
                      <>
                        {tab !== 'expired' && <button type="button" className="cete_icon_btn" title={pinLabel} aria-label={pinLabel}
                          data-active={mem.pinned} onClick={() => void handleAction(mem, 'pin')}><Icon name="pin" size={16} /></button>}
                        {!mem.published && (tab === 'expired' ? <button type="button" className="cete_btn" onClick={() => edit(mem)}>{t("重新启用")}</button>
                          : <button type="button" className="cete_icon_btn" title={t("编辑")} aria-label={t("编辑")}
                            onClick={() => edit(mem)}><Icon name="edit" size={16} /></button>)}
                        <button type="button" className="cete_icon_btn" title={t("归档")} aria-label={t("归档")}
                          onClick={() => void handleAction(mem, 'archive')}><Icon name="archive" size={16} /></button>
                      </>
                    ) : (
                      <>
                        {!mem.published && <button type="button" className="cete_btn" onClick={() => void handleAction(mem, 'restore')}>
                          {t("恢复")}
                        </button>}
                        <button type="button" className="cete_btn" onClick={() => setToDelete(mem)}>
                          {t("永久删除")}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {mem.suggestedPinned !== undefined ? <div className="cete_hint">{t("确认后将{action}此记忆", { action: mem.suggestedPinned ? t("置顶") : t("取消置顶") })}</div> : null}
                {mem.status === 'pending' && !alternatives && mem.previousContent && (mem.suggestedAction === 'archive' || mem.content !== mem.previousContent) ? (
                  <div className="cete_hint">{t("待确认期间暂停引用原记录，忽略后恢复。")}</div>
                ) : null}
                {mem.previousContent ? (
                  <MemoryDiff item={mem} />
                ) : (
                  <div className="cete_memory_content">{mem.lessonKind ? <RuleText content={mem.content} /> : mem.content}</div>
                )}
                {mem.correctedBy && <div className="cete_hint">
                  {t("后来更正为：{text}", { text: mem.correctedBy.content })}
                </div>}
                <MemoryDetails item={mem} onSource={onOpenSource} reload={changed} rooms={rooms} onEdit={text => edit(mem, text)} />
              </div>
            )
          }}
        </ConsolidatedList>
      </div>

      {section === 'all' && tab !== 'expired' && tab !== 'lessons' && (soloBots.some(b => b.roleMemory?.content?.trim()) || rooms.some(r => r.channelMemory?.trim())) ? (
        <details className="cete_cfg_card">
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t("固定的智能体说明与群备忘（兼容旧版配置）")}</summary>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {soloBots.filter(b => b.roleMemory?.content?.trim()).map(bot => (
              <button type="button" className="cete_workspace_result" key={bot.id} onClick={() => onEditBot(bot)}>
                <strong>{t("{name}（智能体说明）", { name: bot.name })}</strong>
                <span>{bot.roleMemory?.enabled ? t("已启用") : t("已关闭")} · {t("点击编辑")}</span>
              </button>
            ))}
            {rooms.filter(r => r.channelMemory?.trim()).map(room => (
              <button type="button" className="cete_workspace_result" key={room.id} onClick={() => onEditBot(room)}>
                <strong>{t("{name}（群备忘）", { name: room.name })}</strong>
                <span>{t("点击编辑")}</span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
      {toDelete && (
        <ConfirmDialog
          title={t("永久删除这条记忆？")}
          message={t("删除后无法恢复。\n{preview}", { preview: toDelete.content.length > 80 ? toDelete.content.slice(0, 80) + '…' : toDelete.content })}
          confirmLabel={t("永久删除")}
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            setToDelete(null)
            void handleAction(toDelete, 'remove')
          }}
        />
      )}
    </div>
    </section>
  )
}
