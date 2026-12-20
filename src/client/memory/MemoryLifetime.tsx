import { useEffect, useState } from 'react'
import type { MemoryRecord } from '../../shared/types.ts'
import { ceteApi, type MemorySavePayload } from '../api.ts'
import { t } from '../i18n.ts'
import { CeteSelect } from '../ui.tsx'

type Lifetime = Pick<MemorySavePayload, 'idleDays' | 'expiresAtMs'>
const day = 86_400_000

function localDate(ms: number) {
  const date = new Date(ms)
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export function LifetimeEditor({ value, onChange }: { value: Lifetime; onChange: (next: Lifetime) => void }) {
  const mode = value.idleDays != null ? 'idle' : value.expiresAtMs != null ? 'date' : 'keep'
  return <>
    <div className="cete_field">
      <span className="cete_label">{t("保留方式")}</span>
      <CeteSelect ariaLabel={t("保留方式")} value={mode}
        options={[
          { value: 'keep', label: t("长期保留") },
          { value: 'idle', label: t("长期未引用后过期") },
          { value: 'date', label: t("到指定日期过期") },
        ]}
        onChange={next => onChange({
          idleDays: next === 'idle' ? 30 : null,
          expiresAtMs: next === 'date' ? Date.parse(localDate(Date.now() + 30 * day) + 'T23:59:59.999') : null,
        })} />
    </div>
    {mode === 'idle' && <label className="cete_field">
      <span className="cete_label">{t("未引用天数")}</span>
      <input className="cete_input" type="number" min={1} max={3650} required
        value={value.idleDays || ''} onChange={e => onChange({ idleDays: Number(e.target.value), expiresAtMs: null })} />
    </label>}
    {mode === 'date' && <label className="cete_field">
      <span className="cete_label">{t("保留至当天结束")}</span>
      <input className="cete_input" type="date" min={localDate(Date.now())} required
        value={localDate(value.expiresAtMs!)} onChange={e => {
          if (e.target.value) onChange({ idleDays: null, expiresAtMs: Date.parse(e.target.value + 'T23:59:59.999') })
        }} />
    </label>}
  </>
}

export function LifetimeBadge({ item }: { item: MemoryRecord }) {
  if (item.expiresAtMs == null) return null
  const date = new Date(item.expiresAtMs).toLocaleDateString()
  const expired = item.expiresAtMs <= Date.now()
  return <span className="cete_lifetime" data-expired={expired} title={new Date(item.expiresAtMs).toLocaleString()}>
    {expired ? t("已于 {date} 过期", { date }) : item.idleDays
      ? t("{days} 天未引用后过期", { days: item.idleDays }) : t("保留至 {date}", { date })}
  </span>
}

export function RevisionHistory({ item, onEdit }: { item: MemoryRecord; onEdit: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const [versions, setVersions] = useState<Awaited<ReturnType<typeof ceteApi.memoryHistory>>['history'] | null>()
  useEffect(() => {
    if (!open) return
    let current = true
    setVersions(undefined)
    void ceteApi.memoryHistory(item.id).then(({ history }) => {
      if (current) setVersions(history)
    }).catch(() => { if (current) setVersions(null) })
    return () => { current = false }
  }, [item.id, item.updatedAtMs, open])
  return <div className="cete_versions">
    <button type="button" className="cete_text_action" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? t("收起修订记录") : t("修订记录")}
    </button>
    {open && <div className="cete_version_list">
      <div className="cete_hint">{versions === null ? t("无法读取修订记录。") : versions === undefined
        ? t("加载中…") : t("仅保留最近 5 个旧版本。旧版本不参与自动召回。")}</div>
      {versions?.map((version, index) => <div className="cete_version_row" key={index}>
        <span className="cete_hint">{new Date(version.replacedAtMs).toLocaleString()}</span>
        <span>{version.content}</span>
        {item.status === 'active' && <button type="button" className="cete_text_action"
          onClick={() => onEdit(version.content)}>{t("用此版编辑")}</button>}
      </div>)}
    </div>}
  </div>
}
