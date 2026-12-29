import { useRef, useState } from 'react'
import { studioCatalog, studioStages, type ResearchSource, type StudioKind } from '@cete/contracts/studios.ts'
import { ceteApi } from '../../api/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { getLocale, t } from '../../i18n/index.ts'

interface Props {
  kind: StudioKind
  disconnected: boolean
  busy: boolean
  setBusy: (value: boolean) => void
  onDirty: () => void
  back: () => void
  close: () => void
  created: (id: string) => void
}

async function encoded(file: File) {
  if (!file.size) throw Error(t('所选文件为空。'))
  if (file.size > 12_000_000) throw Error(t('文件不能超过 12 MB。'))
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onerror = () => reject(Error(t('无法读取文件，请重新选择。')))
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.readAsDataURL(file)
  })
}

async function paper(row: HTMLFieldSetElement): Promise<ResearchSource> {
  const input = (name: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!.value.trim()
  const source = { title: input('title') }
  const pdf = row.querySelector<HTMLInputElement>('input[type=file]')?.files?.[0]
  if (!pdf) return { ...source, text: input('excerpt'), access: 'excerpt' }
  const pages = input('pages').split(/[,，\s]+/).map(Number)
  return { ...source, pages, pdfBase64: await encoded(pdf) }
}

function Paper({ index, remove }: { index: number; remove?: () => void }) {
  const [pdf, setPdf] = useState(false)
  return <fieldset className="cete_studio_source">
    <legend>{t('资料 {number}', { number: index + 1 })}</legend>
    <label>{t('资料标题')}<input className="cete_input" name="title" maxLength={400} required /></label>
    <label hidden={pdf}>{t('摘要或原文摘录（最多 16,000 个字符）')}
      <textarea className="cete_textarea" name="excerpt" rows={3} required={!pdf} disabled={pdf} />
    </label>
    <label hidden={!pdf}>{t('页码（最多 8 页，用逗号分隔）')}
      <input className="cete_input" name="pages" placeholder="1, 2, 5" required={pdf} disabled={!pdf} />
    </label>
    <div className="cete_studio_controls">
      <button type="button" className="cete_text_action" onClick={() => setPdf(!pdf)}>
        <Icon name="paperclip" size={15} />{pdf ? t('改用摘录') : t('改用 PDF')}
      </button>
      {remove && <button type="button" className="cete_text_action" onClick={remove}>{t('移除资料')}</button>}
    </div>
    {pdf && <input name="pdf" aria-label={t('选择 PDF')} type="file" accept=".pdf" required />}
  </fieldset>
}

function Table() {
  const [file, setFile] = useState(false)
  return <>
    <label hidden={file}>{t('粘贴带表头的 CSV')}
      <textarea name="csv" className="cete_textarea" rows={4} spellCheck={false}
        placeholder={t('月份,销量\n一月,42\n二月,56')} required={!file} disabled={file} />
    </label>
    {file && <label>{t('选择表格')}<input type="file" name="table" accept=".csv,.xlsx" required /></label>}
    <button className="cete_text_action" type="button" onClick={() => setFile(!file)}>
      <Icon name="paperclip" size={15} />{file ? t('改为粘贴 CSV') : t('改用 CSV 或 XLSX 文件')}
    </button>
    <div className="cete_studio_columns">
      <label>{t('标签列')}<input name="label" className="cete_input" placeholder={t('月份')} maxLength={60} required /></label>
      <label>{t('数值列')}<input name="value" className="cete_input" placeholder={t('销量')} maxLength={60} required /></label>
      <label>{t('对比列（可选）')}<input name="compare" className="cete_input" maxLength={60} /></label>
    </div>
  </>
}

async function table(data: FormData) {
  const columns = { label: String(data.get('label')), value: String(data.get('value')), compare: String(data.get('compare')).trim() || undefined }
  const file = data.get('table')
  if (!(file instanceof File)) return { ...columns, csv: String(data.get('csv')) }
  if (/\.xlsx$/i.test(file.name)) return { ...columns, xlsxBase64: await encoded(file) }
  if (file.size > 4_000_000) throw Error(t('CSV 最多 100 万个字符。'))
  return { ...columns, csv: await file.text() }
}

export function StudioForm({ kind, disconnected, busy, setBusy, onDirty, back, close, created }: Props) {
  const language = getLocale()
  const spec = studioCatalog[kind][language]
  const research = kind === 'research'
  const [sources, setSources] = useState([0])
  const sequence = useRef(0)
  const form = useRef<HTMLFormElement>(null)
  const [error, setError] = useState('')
  const maxTurns = studioStages[kind] * 2 + 4

  async function start() {
    const node = form.current
    if (busy || disconnected || !node?.reportValidity()) return
    const data = new FormData(node)
    setError('')
    setBusy(true)
    try {
      const materials = research
        ? { sources: await Promise.all(Array.from(node.querySelectorAll<HTMLFieldSetElement>('fieldset'), paper)) }
        : { table: await table(data) }
      const { goal } = await ceteApi.startStudio({ template: kind, language, objective: String(data.get('objective')),
        name: String(data.get('room')).trim() || undefined, maxTurns, ...materials })
      created(goal.conversationId)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return <>
    <div className="cete_modal_head">
      <Icon name={research ? 'book' : 'chart'} size={22} />
      <div className="cete_modal_title_wrap"><div className="cete_modal_title" id="cete-wizard-title">{spec.name}</div></div>
      <button type="button" className="cete_dock_close" disabled={busy} aria-label={t('取消')} onClick={close}><Icon name="close" size={18} /></button>
    </div>
    <form className="cete_modal_body cete_studio_form" ref={form} onChange={() => { setError(''); onDirty() }}
      onSubmit={e => e.preventDefault()} inert={busy}>
      <details>
        <summary>{t('新建群聊 · {count} 位成员 · {steps} 个阶段，逐项复核', { count: spec.roles.length, steps: studioStages[kind] })}</summary>
        <dl>{spec.roles.map(([name, job]) => <div key={name}><dt>{name}</dt><dd>{job}</dd></div>)}</dl>
        <label>{t('群聊名称')}<input name="room" className="cete_input" maxLength={60} placeholder={t('留空自动命名')} /></label>
      </details>
      <label>{research ? t('研究问题') : t('分析问题')}
        <textarea name="objective" autoFocus className="cete_textarea" rows={2} maxLength={4000} required
          placeholder={research ? t('哪些结论有证据支持？还需要什么实验？') : t('哪些变化最明显？结果有哪些局限？')} />
      </label>
      {research ? <>
        {sources.map((id, index) => <Paper key={id} index={index} remove={sources.length > 1
          ? () => setSources(sources.filter(source => source !== id)) : undefined} />)}
        {sources.length < 10 && <button type="button" className="cete_text_action" onClick={() => setSources([...sources, ++sequence.current])}>
          <Icon name="plus" size={15} />{t('添加资料')}
        </button>}
      </> : <Table />}
    </form>
    {disconnected ? <Notice tone="warning">{t('请先在设置中连接模型，再启动工作室。')}</Notice>
      : error && <Notice tone="error">{error}</Notice>}
    <div className="cete_modal_foot cete_studio_foot">
      <small>{t('将向默认模型发送问题和材料，最多 {count} 回合，可能产生费用。', { count: maxTurns })}</small>
      <div>
        <button type="button" className="cete_btn" disabled={busy} onClick={back}>{t('返回')}</button>
        <button type="button" className="cete_btn cete_btn_primary" disabled={busy || disconnected} onClick={() => void start()}>
          {busy ? t('正在启动…') : t('创建并启动')}
        </button>
      </div>
    </div>
  </>
}
