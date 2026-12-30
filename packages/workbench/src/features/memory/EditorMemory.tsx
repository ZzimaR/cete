import { Notice } from '../../components/ui/Notice.tsx'
import { RuleText } from './LessonRule.tsx'
import { SupportLabel } from './MemoryDetails.tsx'
import { LifetimeBadge } from './MemoryLifetime.tsx'
import { useEffect, useId, useState } from 'react'
import type { MemoryRecord, PublicBotRecord } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'
import { lessonLabel } from './LessonOrigin.tsx'
import { TYPE_LABELS } from './labels.ts'
import { MemorySuggestionList } from './MemorySuggestion.tsx'
import { projectLabel, useProjects } from '../workspace/projects.ts'

interface Props {
  kind: 'room' | 'bot'
  targetId?: string
  bots: PublicBotRecord[]
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  note: string
  setNote: (note: string) => void
  onResolved?: () => void
}

export function EditorMemory({ kind, targetId, bots, enabled, setEnabled, note, setNote, onResolved }: Props) {
  const room = kind === 'room'
  const infoId = useId()
  const noteId = useId()
  const projects = useProjects()
  const [revision, setRevision] = useState(0)
  const [records, setRecords] = useState<MemoryRecord[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!targetId) return
    let current = true
    setError('')
    const filter = { scope: kind, scopeId: targetId }
    void Promise.all([
      ceteApi.listMemories({ ...filter, status: 'pending' }),
      ceteApi.listMemories({ ...filter, status: 'active', limit: 10 }),
    ]).then(([pending, active]) => {
      if (current) setRecords([...pending.memories, ...active.memories].filter(m =>
        m.scope === kind && m.scopeId === targetId && (m.expiresAtMs == null || m.expiresAtMs > Date.now())))
    }).catch(err => { if (current) setError(String(err)) })
    return () => { current = false }
  }, [kind, targetId, revision])

  const pending = records?.filter(m => m.status === 'pending') ?? []
  const active = records?.filter(m => m.status === 'active' &&
    !pending.some(p => p.suggestedAction !== 'add' && p.targetMemoryId === m.id && !!p.dmOnly === !!m.dmOnly &&
      (!p.previousContent || p.previousContent === m.content) &&
      (p.suggestedAction === 'archive' || p.content !== m.content))).slice(0, 3) ?? []
  const toggle = room ? t("允许成员参考各自的记忆") : t("启用长期说明")
  const limit = room ? 8000 : 16000
  const control = (
    <div className="cete_memory_control">
      <div>
        <strong>{toggle}</strong>
        <div id={infoId} className="cete_hint">{room
          ? t("仅在本群生效。标为「仅单聊」的记忆始终不会带入群聊。")
          : t("仅控制下方手写内容。单聊和允许成员记忆的群聊会参考它。")}</div>
      </div>
      <button type="button" role="switch" className="cete_memory_switch" aria-label={toggle}
        aria-describedby={infoId} aria-checked={enabled} onClick={() => setEnabled(!enabled)} />
    </div>
  )
  return (
    <div className="cete_editor_memory">
      {!room && control}
      <div className="cete_field">
        <div className="cete_memory_line">
          <label htmlFor={noteId}>{room ? t("群备忘") : t("长期说明")}</label>
          <span className="cete_hint">{note.length} / {limit}</span>
        </div>
        <textarea id={noteId} className="cete_textarea" maxLength={limit} value={note}
          onChange={e => setNote(e.target.value)} rows={2}
          placeholder={room ? t("记录群聊目标、背景约束、技术栈或输出规范，群内每位成员回复时都会自动参考…") : t("填写仅对该智能体生效的长期约束或规范…")} />
        {room ? <span className="cete_hint">{t("所有成员共享，后台任务和验收也会参考。")}</span>
          : !enabled && <span className="cete_hint">{t("关闭时仍可编辑和保存，开启后才会引用。")}</span>}
      </div>
      {room && control}
      {targetId && <section className="cete_memory_records">
        {error ? <Notice tone="error">{error}</Notice> : !records ? <div className="cete_hint">{t("加载中…")}</div> : <>
          {!!pending.length && <>
            <div className="cete_memory_line"><strong>{t("待确认")}</strong><span className="cete_hint">{t("确认或忽略后立即生效")}</span></div>
            <MemorySuggestionList suggestions={pending} bots={bots} onResolved={() => {
              setRevision(n => n + 1)
              onResolved?.()
            }} />
          </>}
          <strong>{room ? t("本群记忆") : t("智能体经验")}</strong>
          <div className="cete_hint">{room ? t("仅本群按需引用。可在记忆中心管理全部记录。") : t("按需引用，独立于长期说明。可在记忆中心管理全部记录。")}</div>
          {active.map(m => <div className="cete_memory_entry" key={m.id}>
            <span className="cete_chip">{m.lessonKind ? lessonLabel(m.lessonKind) : TYPE_LABELS[m.type]}</span>
            <span>{m.lessonKind ? <RuleText content={m.content} /> : m.content}
              {m.lessonKind && !room && !m.dmOnly && <span className="cete_chip">
                {t("仅限{room}", { room: bots.find(b => b.id === m.sourceConversationId)?.name ?? t("原群聊") })}
              </span>}
              <SupportLabel item={m} /> <LifetimeBadge item={m} />
              {m.projectId && <span className="cete_chip">{projectLabel(projects, m.projectId)}</span>}
              {m.dmOnly && <span className="cete_chip">{t("仅单聊")}</span>}</span>
          </div>)}
          {!active.length && <div className="cete_hint">{t("暂无可引用的记录")}</div>}
        </>}
      </section>}
    </div>
  )
}
