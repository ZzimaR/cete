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
    } catch { setError(t("无法读取或导入对话，请重新扫描。")) }
    finally {
      setDone(results)
      await Promise.allSettled([...new Set(results.map(r => r.targetId))].map(id => refresh(id)))
      setBusy(false)
    }
  }
  const first = done.find(r => !r.duplicate) ?? done[0]
  return <Dialog className="cete_sessions_browser" label={t("导入对话")} onClose={back} busy={busy}>
    <DialogHead title={t("导入对话")} onClose={back} busy={busy} />
    <div className="cete_modal_body">
      <div className="cete_utility_actions">
        <Tabs kind="choice" label={t("来源")} disabled={busy} value={source} onChange={s => { clear(); setSource(s) }}
          items={[{ id: 'codex', label: 'Codex' }, { id: 'claude', label: 'Claude Code' }]} />
        <button type="button" className="cete_btn" disabled={busy} onClick={() => void run(false)}><Icon name="search" size={14} />{t("扫描本机记录")}</button>
      </div>
      <p className="cete_hint">{t("只读取本机对话文字，自动遮盖可识别的密钥。导入后以只读权限打开，不继承原项目和工具。")}</p>
      {error && <Notice tone="error">{error}</Notice>}
      {scan && <>
        <label>{t("导入到")}<select className="cete_input" disabled={busy} value={targetId} onChange={e => setTarget(e.target.value)}>
          {[...targets].map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        {!scan.items.length && <Empty>{t("未找到可导入的对话。")}</Empty>}
        {!!scan.skipped && <small>{t("有 {count} 份记录为空、不可读或超出扫描范围。", { count: scan.skipped })}</small>}
        <div className="cete_import_list">
          {scan.items.map(item => <label key={item.key}>
            <input type="checkbox" disabled={busy} checked={selected.includes(item.key)}
              onChange={e => setSelected(e.target.checked ? [...selected, item.key] : selected.filter(k => k !== item.key))} />
            <span>{item.title}<small>{new Date(item.time).toLocaleString(getLocale())} · {t("{count} 条消息", { count: item.count })}</small></span>
          </label>)}
          {scan.next !== undefined && <button type="button" className="cete_btn" disabled={busy} onClick={() => void run(false, scan.next)}>
            {t("加载更早的对话")}
          </button>}
        </div>
      </>}
      {first && <Notice actions={<button type="button" className="cete_btn" onClick={() => open(first.targetId, first.id)}>{t("打开会话")}</button>}>
        {t("已导入 {added} 个，跳过重复 {skipped} 个。", { added: done.filter(r => !r.duplicate).length, skipped: done.filter(r => r.duplicate).length })}
      </Notice>}
    </div>
    <div className="cete_modal_foot">
      <button type="button" className="cete_btn" disabled={busy} onClick={back}>{t("返回")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={busy || !targets.has(targetId) || !selected.length}
        onClick={() => void run(true)}>{busy ? t("正在处理…") : t("导入 {count} 个会话", { count: selected.length })}</button>
    </div>
  </Dialog>
}
