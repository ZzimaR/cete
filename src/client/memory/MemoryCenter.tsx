import { ConsolidatedList } from './ConsolidatedList.tsx'
import type { Consolidation, Finding } from '../../shared/consolidation.ts'
import { formatRule, readRule, type LessonRule } from '../../shared/lesson-rules.ts'
import { RuleEditor, ruleError, RuleText } from './LessonRule.tsx'
import { localize, t } from '../i18n.ts'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import type { MemoryRecord, MemoryScope, MemoryStatus, MemoryType, PublicBotRecord } from '../../shared/types.ts'
import { ceteApi, type MemorySavePayload } from '../api.ts'
import { LifetimeBadge, LifetimeEditor } from './MemoryLifetime.tsx'
import { MemoryDetails, MemoryDiff } from './MemoryDetails.tsx'
import { LessonOrigin, MemoryEntity } from './LessonOrigin.tsx'
import { Icon } from '../icons.tsx'
import { CeteSelect, TagChipsInput } from '../ui.tsx'
import { avatarFor } from '../workbench/display.tsx'

export interface MemoryCenterProps {
  revision?: number
  bots: PublicBotRecord[]
  onEditBot: (bot: PublicBotRecord) => void
  onClose?: () => void
  onChanged?: () => void
}

type TabKey = 'expired' | 'lessons' | 'all' | 'user' | 'bot' | 'room' | 'pending' | 'archived'

const SCOPE_LABELS: Record<MemoryScope, string> = localize({
  user: t("全局偏好"),
  bot: t("角色记忆"),
  room: t("群聊记忆"),
})

export const TYPE_LABELS: Record<MemoryType, string> = localize({
  preference: '偏好',
  fact: '事实',
  decision: '决策',
  constraint: '约束',
  summary: '摘要',
})

export function MemoryCenter({ bots, onEditBot, onClose, onChanged, revision }: MemoryCenterProps) {
  const [tab, setTab] = useState<TabKey>('all')
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<MemoryType | ''>('')
  const [memories, setMemories] = useState<MemoryRecord[]>([])
  const [findings, setFindings] = useState<Finding[]>([])
  const [groups, setGroups] = useState<Consolidation[]>([])
  const [counts, setCounts] = useState({ active: 0, pending: 0, archived: 0, expired: 0 })
  const [hasLoaded, setHasLoaded] = useState(false)
  const loadSeqRef = React.useRef(0)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<(MemorySavePayload & { rule?: LessonRule }) | null>(null)
  const editor = React.useRef<HTMLFormElement>(null)
  useEffect(() => { if (editing) editor.current?.scrollIntoView({ block: 'nearest' }) }, [editing?.id, Boolean(editing)])
  const [saving, setSaving] = useState(false)

  const soloBots = useMemo(() => bots.filter(b => b.kind === 'bot'), [bots])
  const rooms = useMemo(() => bots.filter(b => b.kind === 'room'), [bots])
  const botById = useMemo(() => new Map(bots.map(b => [b.id, b])), [bots])

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setError('')
    try {
      const status: MemoryStatus = tab === 'archived' ? 'archived' : tab === 'pending' ? 'pending' : 'active'
      const scope: MemoryScope | undefined = tab === 'user' || tab === 'bot' || tab === 'room' ? tab : undefined
      const res = await ceteApi.listMemories({
        status: tab === 'lessons' ? 'all' : status,
        lessonsOnly: tab === 'lessons',
        availability: tab === 'expired' ? 'expired' : tab === 'archived' || tab === 'pending' ? undefined : 'current',
        ...(scope ? { scope } : {}),
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(query.trim() ? { query: query.trim() } : {}),
      })
      if (loadSeqRef.current !== seq) return
      setGroups(res.consolidations ?? [])
      setFindings(res.findings ?? [])
      setMemories(tab === 'lessons'
        ? res.memories.filter(m => m.lessonKind && m.status !== 'archived')
          .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
        : res.memories)
      setCounts({ ...res.counts, expired: res.counts.expired ?? 0 })
    } catch (err) {
      if (loadSeqRef.current !== seq) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (loadSeqRef.current === seq) setHasLoaded(true)
    }
  }, [tab, typeFilter, query])

  useEffect(() => {
    const timer = window.setTimeout(() => { void load() }, query ? 180 : 0)
    return () => window.clearTimeout(timer)
  }, [load, query, revision])

  const switchTab = (next: TabKey) => {
    if (next === tab) return
    loadSeqRef.current++
    setEditing(null)
    setMemories([])
    setHasLoaded(false)
    setTab(next)
  }

  const openNew = () => {
    const defaultScope: MemoryScope = tab === 'bot' ? 'bot' : tab === 'room' ? 'room' : 'user'
    const defaultScopeId = defaultScope === 'bot' ? soloBots[0]?.id : defaultScope === 'room' ? rooms[0]?.id : undefined
    setEditing({
      scope: defaultScope,
      ...(defaultScopeId ? { scopeId: defaultScopeId } : {}),
      type: defaultScope === 'user' ? 'preference' : 'fact',
      content: '',
      tags: [],
      importance: 3,
      pinned: false,
    })
  }

  const edit = (mem: MemoryRecord, content = mem.content) => {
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
    if (!editing || (editing.rule ? ruleError(editing.rule) : !editing.content.trim())) return
    setSaving(true)
    setError('')
    try {
      const { rule, ...fields } = editing
      await ceteApi.saveMemory({
        ...fields,
        content: rule ? formatRule(rule) : editing.content.trim(),
        scopeId: editing.scope === 'user' ? undefined : editing.scopeId,
      })
      setEditing(null)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const togglePin = async (mem: MemoryRecord) => {
    try {
      await ceteApi.saveMemory({
        id: mem.id,
        expectedUpdatedAtMs: mem.updatedAtMs,
        scope: mem.scope,
        scopeId: mem.scopeId,
        content: mem.content,
        pinned: !mem.pinned,
      })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleArchiveAction = async (mem: MemoryRecord, action: 'archive' | 'restore' | 'remove') => {
    try {
      await ceteApi.memoryAction(mem.id, action)
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handlePendingConfirm = async (mem: MemoryRecord, action: 'approve' | 'dismiss') => {
    try {
      const res = await ceteApi.confirmMemory({ id: mem.id, action })
      if (res.stale) {
        setError(res.reason || t("这条记忆在建议生成后已被修改或归档，请检查最新内容或忽略此建议。"))
        return
      }
      await load()
      onChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const scopeTargetName = (mem: MemoryRecord): string => {
    if (mem.scope === 'user') return t("全部智能体")
    return (mem.scopeId && botById.get(mem.scopeId)?.name) || mem.scopeId || SCOPE_LABELS[mem.scope]
  }

  return (
    <div className="cete_center_view cete_memory_center">
      <div className="cete_center_head">
        <div>
          <h2 className="cete_center_title"><Icon name="brain" size={18} /> {t("记忆中心")}</h2>
          <p className="cete_hint">{t("管理跨智能体用户偏好、角色经验与群聊共享记忆。所有记忆按作用域隔离，并按相关性自动召回。")}</p>
        </div>
        <div className="cete_center_actions">
          <button type="button" className="cete_btn cete_btn_primary" onClick={openNew}>
            <Icon name="plus" size={14} /> {t("新增记忆")}
          </button>
          {onClose ? (
            <button type="button" className="cete_btn" onClick={onClose}>{t("返回对话")}</button>
          ) : null}
        </div>
      </div>

      <div className="cete_center_toolbar">
        <div className="cete_segment" role="tablist" aria-label={t("记忆作用域筛选")}>
          {([
            ['all', `${t("全部")} (${counts.active})`],
            ['lessons', t("经验学习")],
            ['user', t("全局偏好")],
            ['bot', t("角色记忆")],
            ['room', t("群聊记忆")],
            ['pending', `${t("待确认")} (${counts.pending})`],
            ['expired', t("已过期") + ' (' + counts.expired + ')'],
            ['archived', `${t("已归档")} (${counts.archived})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              className="cete_segment_opt"
              aria-selected={tab === key}
              data-active={tab === key}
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
          <CeteSelect
            ariaLabel={t("按类型筛选")}
            value={typeFilter}
            onChange={v => setTypeFilter(v as MemoryType | '')}
            options={[
              { value: '', label: t("全部类型") },
              { value: 'preference', label: t("偏好") },
              { value: 'fact', label: t("事实") },
              { value: 'decision', label: t("决策") },
              { value: 'constraint', label: t("约束") },
              { value: 'summary', label: t("摘要") },
            ]}
          />
        </div>
      </div>

      {error ? <div role="alert" className="cete_modal_error">{error}</div> : null}

      {editing ? (
        <form ref={editor} className="cete_cfg_card cete_center_editor" onSubmit={handleSave}>
          <div className="cete_cfg_head">
            <strong>{editing.id ? t("编辑记忆") : t("新增记忆")}</strong>
            <button type="button" className="cete_icon_btn" onClick={() => setEditing(null)} title={t("取消")}>
              <Icon name="close" size={15} />
            </button>
          </div>
          <div className="cete_field_grid">
            {!editing.rule && <>
            <div className="cete_field">
              <span className="cete_label">{t("作用域")}</span>
              <CeteSelect
                ariaLabel={t("记忆作用域")}
                value={editing.scope}
                onChange={v => {
                  const nextScope = v as MemoryScope
                  const nextScopeId = nextScope === 'bot' ? soloBots[0]?.id : nextScope === 'room' ? rooms[0]?.id : undefined
                  setEditing({ ...editing, scope: nextScope, scopeId: nextScopeId })
                }}
                options={[
                  { value: 'user', label: t("全局偏好（所有智能体）") },
                  { value: 'bot', label: t("角色记忆（单个智能体）") },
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
                  onChange={v => setEditing({ ...editing, scopeId: v })}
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
            <div className="cete_field">
              <span className="cete_label">{t("类型")}</span>
              <CeteSelect
                ariaLabel={t("记忆类型")}
                value={editing.type ?? 'fact'}
                onChange={v => setEditing({ ...editing, type: v as MemoryType })}
                options={Object.entries(TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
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
            {editing.scope === 'bot' && !editing.rule ? (
              <label className="cete_member_row">
                <input
                  type="checkbox"
                  checked={Boolean(editing.dmOnly)}
                  onChange={e => setEditing({ ...editing, dmOnly: e.target.checked })}
                />
                {t("仅在单聊生效（不在群聊加载）")}
              </label>
            ) : null}
          </div>
          <div className="cete_workspace_actions">
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || (editing.rule ? Boolean(ruleError(editing.rule)) : !editing.content.trim()) || (editing.scope !== 'user' && !editing.scopeId)}>
              {saving ? t("保存中...") : t("保存记忆")}
            </button>
            <button type="button" className="cete_btn" onClick={() => setEditing(null)}>{t("取消")}</button>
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
        {hasLoaded && !editing && memories.length === 0 ? (
          <div className="cete_cfg_card">
            <p className="cete_hint">
              {query.trim() ? t("没有匹配的记忆条目。") : tab === 'expired' ? t("没有已过期的记忆。") : tab === 'lessons' ? t("这里会显示从纠正、验收退回和返工中学到的做法。") : t("还没有结构化记忆。点击「新增记忆」，或在任意对话消息下点击「保存为记忆」。")}
            </p>
          </div>
        ) : null}
        <ConsolidatedList key={JSON.stringify([tab, typeFilter, query])} records={memories} groups={groups} findings={findings} bots={bots}
          onOpen={onEditBot} onChange={() => { void load(); onChanged?.() }}>
          {mem => {
            const pinLabel = mem.pinned ? t("取消置顶") : t("置顶")
            const scopeEntity = mem.scope !== 'user' && mem.scopeId ? botById.get(mem.scopeId) : undefined
            return (
              <div className="cete_cfg_card cete_memory_card" key={mem.id}>
                <div className="cete_memory_card_head" data-compact={mem.status === 'active' && tab !== 'expired'}>
                  <div className="cete_memory_badges">
                    {mem.pinned ? <span className="cete_chip" data-tone="agent">{t("置顶")}</span> : null}
                    {mem.lessonKind ? <LessonOrigin item={mem} bots={bots} onOpen={onEditBot} /> : <>
                    {scopeEntity ? (
                      <MemoryEntity bot={scopeEntity} onOpen={onEditBot} />
                    ) : (
                      <span className="cete_chip" data-tone={mem.scope === 'room' ? 'room' : undefined}>
                        {SCOPE_LABELS[mem.scope]} · {scopeTargetName(mem)}
                      </span>
                    )}
                    <span className="cete_chip">{TYPE_LABELS[mem.type]}</span>
                    {mem.dmOnly ? <span className="cete_chip">{t("仅单聊")}</span> : null}
                    </>}
                    <LifetimeBadge item={mem} />
                    {mem.lessonKind && mem.status === 'pending' && <span className="cete_chip">{t("待确认")}</span>}
                    {!mem.lessonKind && (mem.tags ?? []).map(tag => <span className="cete_chip" key={tag}>#{tag}</span>)}
                  </div>
                  <div className="cete_memory_actions">
                    {mem.status === 'pending' ? (
                      <>
                        <button type="button" disabled={(mem.expiresAtMs ?? Infinity) <= Date.now()} className="cete_btn cete_btn_primary" onClick={() => void handlePendingConfirm(mem, 'approve')}>
                          {mem.suggestedAction === 'update' || mem.suggestedAction === 'merge'
                            ? t("确认更新")
                            : mem.suggestedAction === 'archive'
                              ? t("确认归档")
                              : t("确认记住")}
                        </button>
                        <button type="button" className="cete_btn" onClick={() => void handlePendingConfirm(mem, 'dismiss')}>
                          {t("忽略")}
                        </button>
                      </>
                    ) : mem.status !== 'archived' ? (
                      <>
                        {tab !== 'expired' && <button type="button" className="cete_icon_btn" title={pinLabel} aria-label={pinLabel}
                          data-active={mem.pinned} onClick={() => void togglePin(mem)}><Icon name="pin" size={16} /></button>}
                        {tab === 'expired' ? <button type="button" className="cete_btn" onClick={() => edit(mem)}>{t("重新启用")}</button>
                          : <button type="button" className="cete_icon_btn" title={t("编辑")} aria-label={t("编辑")}
                            onClick={() => edit(mem)}><Icon name="edit" size={16} /></button>}
                        <button type="button" className="cete_icon_btn" title={t("归档")} aria-label={t("归档")}
                          onClick={() => void handleArchiveAction(mem, 'archive')}><Icon name="archive" size={16} /></button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="cete_btn" onClick={() => void handleArchiveAction(mem, 'restore')}>
                          {t("恢复")}
                        </button>
                        <button type="button" className="cete_btn" onClick={() => void handleArchiveAction(mem, 'remove')}>
                          {t("永久删除")}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {mem.suggestedPinned !== undefined ? <div className="cete_hint">{t("确认后将{action}此记忆", { action: mem.suggestedPinned ? t("置顶") : t("取消置顶") })}</div> : null}
                {mem.status === 'pending' && mem.previousContent && (mem.suggestedAction === 'archive' || mem.content !== mem.previousContent) ? (
                  <div className="cete_hint">{t("待确认期间暂停引用原记录，忽略后恢复。")}</div>
                ) : null}
                {mem.previousContent ? (
                  <MemoryDiff item={mem} />
                ) : (
                  <div className="cete_memory_content">{mem.lessonKind ? <RuleText content={mem.content} /> : mem.content}</div>
                )}
                <MemoryDetails item={mem} reload={load} onEdit={text => edit(mem, text)} />
              </div>
            )
          }}
        </ConsolidatedList>
      </div>

      {tab !== 'expired' && tab !== 'archived' && tab !== 'lessons' && (soloBots.some(b => b.roleMemory?.content?.trim()) || rooms.some(r => r.channelMemory?.trim())) ? (
        <details className="cete_cfg_card">
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t("固定角色说明与频道备忘（兼容旧版配置）")}</summary>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {soloBots.filter(b => b.roleMemory?.content?.trim()).map(bot => (
              <button type="button" className="cete_workspace_result" key={bot.id} onClick={() => onEditBot(bot)}>
                <strong>{bot.name}（角色说明）</strong>
                <span>{bot.roleMemory?.enabled ? t("已启用") : t("已关闭")} · 点击编辑</span>
              </button>
            ))}
            {rooms.filter(r => r.channelMemory?.trim()).map(room => (
              <button type="button" className="cete_workspace_result" key={room.id} onClick={() => onEditBot(room)}>
                <strong>{room.name}（群备忘）</strong>
                <span>{t("点击编辑")}</span>
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  )
}
