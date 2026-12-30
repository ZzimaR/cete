import { useState } from 'react'
import { importPath, type HistorySource, type ImportScan, type ImportResult } from '@cete/contracts/desktop.ts'
import { fetchJson } from '../../api/http.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { getLocale, t } from '../../i18n/index.ts'

export function ImportHistory({ targets, initial, back, open, refresh }: {
  targets: Map<string, string>; initial: string; back: () => void
  open: (id: string, session: string) => void; refresh: (id: string) => Promise<unknown>
}) {
  const [source, setSource] = useState<HistorySource>('codex')
  const [targetId, setTarget] = useState(targets.has(initial) ? initial : targets.keys().next().value ?? '')
  const [scan, setScan] = useState<ImportScan>()
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<ImportResult[]>([])
  const request = <T,>(fields: object) => fetchJson<T>(importPath, { method: 'POST', body: JSON.stringify({ source, ...fields }) })
  function clear() { setSelected([]); setDone([]); setError(''); setScan(undefined) }
  async function run(save: boolean, offset = 0) {
    setBusy(true)
    setError('')
    const results: ImportResult[] = []
    try {
      if (!save) {
        if (!offset) clear()
        const page = await request<ImportScan>({ offset })
        const items = [...(offset && scan ? scan.items : []), ...page.items]
        setScan({ ...page, items: [...new Map(items.map(item => [item.key, item])).values()],
          skipped: page.skipped + (offset && scan ? scan.skipped : 0) })
      } else {
        for (const item of scan?.items ?? []) if (selected.includes(item.key)) {
          results.push(await request<ImportResult>({ targetId, key: item.key, time: item.time }))
        }
      }
    } catch { setError(t("Could not read or import this chat. Scan again.")) }
    finally {
      setDone(results)
      await Promise.allSettled([...new Set(results.map(r => r.targetId))].map(id => refresh(id)))
      setBusy(false)
    }
  }
  const first = done.find(r => !r.duplicate) ?? done[0]
  return <Dialog className="cete_sessions_browser" label={t("Import chats")} onClose={back} busy={busy}>
    <DialogHead title={t("Import chats")} onClose={back} busy={busy} />
    <div className="cete_modal_body">
      <div className="cete_utility_actions">
        <Tabs kind="choice" label={t("Source")} disabled={busy} value={source} onChange={s => { clear(); setSource(s) }}
          items={[{ id: 'codex', label: 'Codex' }, { id: 'claude', label: 'Claude Code' }]} />
        <button type="button" className="cete_btn" disabled={busy} onClick={() => void run(false)}><Icon name="search" size={14} />{t("Scan local history")}</button>
      </div>
      <p className="cete_hint">{t("Read local chat text and mask recognized secrets. Imported chats start read-only without the original project or tools.")}</p>
      {error && <Notice tone="error">{error}</Notice>}
      {scan && <>
        <label>{t("Import into")}<select className="cete_input" disabled={busy} value={targetId} onChange={e => setTarget(e.target.value)}>
          {[...targets].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        {!scan.items.length && <Empty>{t("No chats found to import.")}</Empty>}
        {!!scan.skipped && <small>{t("Skipped {count} empty, unreadable or out-of-range records.", { count: scan.skipped })}</small>}
        <div className="cete_import_list">
          {scan.items.map(item => <label key={item.key}>
            <input type="checkbox" disabled={busy} checked={selected.includes(item.key)}
              onChange={e => setSelected(e.target.checked ? [...selected, item.key] : selected.filter(k => k !== item.key))} />
            <span>{item.title}<small>{new Date(item.time).toLocaleString(getLocale())} · {t("{count} messages", { count: item.count })}</small></span>
          </label>)}
          {scan.next !== undefined && <button type="button" className="cete_btn" disabled={busy} onClick={() => void run(false, scan.next)}>
            {t("Load older chats")}
          </button>}
        </div>
      </>}
      {first && <Notice actions={<button type="button" className="cete_btn" onClick={() => open(first.targetId, first.id)}>{t("Open session")}</button>}>
        {t("Imported {added}. Skipped {skipped} duplicates.", { added: done.filter(r => !r.duplicate).length, skipped: done.filter(r => r.duplicate).length })}
      </Notice>}
    </div>
    <div className="cete_modal_foot">
      <button type="button" className="cete_btn" disabled={busy} onClick={back}>{t("Close")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={busy || !targets.has(targetId) || !selected.length}
        onClick={() => void run(true)}>{busy ? t("stream::Working…") : t("Import {count} sessions", { count: selected.length })}</button>
    </div>
  </Dialog>
}
