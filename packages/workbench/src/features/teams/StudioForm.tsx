import { useRef, useState } from 'react'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { studioAvatars, studioCatalog, studioStages, type ResearchSource, type StudioKind } from '@cete/contracts/studios.ts'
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
  if (!file.size) throw Error(t('The selected file is empty.'))
  if (file.size > 12_000_000) throw Error(t('Choose a file up to 12 MB.'))
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onerror = () => reject(Error(t('Couldn’t read the file. Choose it again.')))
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
    <legend>{t('Source {number}', { number: index + 1 })}</legend>
    <label>{t('Source title')}<input className="cete_input" name="title" maxLength={400} required /></label>
    <label hidden={pdf}>{t('Abstract or excerpt (up to 16,000 characters)')}
      <textarea className="cete_textarea" name="excerpt" rows={3} required={!pdf} disabled={pdf} />
    </label>
    <label hidden={!pdf}>{t('Page numbers (up to 8, separated by commas)')}
      <input className="cete_input" name="pages" placeholder="1, 2, 5" required={pdf} disabled={!pdf} />
    </label>
    <div className="cete_studio_controls">
      <button type="button" className="cete_text_action" onClick={() => setPdf(!pdf)}>
        <Icon name="paperclip" size={15} />{pdf ? t('Use an excerpt') : t('Use a PDF')}
      </button>
      {remove && <button type="button" className="cete_text_action" onClick={remove}>{t('Remove source')}</button>}
    </div>
    {pdf && <input name="pdf" aria-label={t('Choose a PDF')} type="file" accept=".pdf" required />}
  </fieldset>
}

function Table() {
  const [file, setFile] = useState(false)
  return <>
    <label hidden={file}>{t('Paste CSV with headers')}
      <textarea name="csv" className="cete_textarea" rows={4} spellCheck={false}
        placeholder={t("Month,Sales\nJanuary,42\nFebruary,56")} required={!file} disabled={file} />
    </label>
    {file && <label>{t('Choose a spreadsheet')}<input type="file" name="table" accept=".csv,.xlsx" required /></label>}
    <button className="cete_text_action" type="button" onClick={() => setFile(!file)}>
      <Icon name="paperclip" size={15} />{file ? t('Paste CSV instead') : t('Use a CSV or XLSX file')}
    </button>
    <div className="cete_studio_columns">
      <label>{t('Label column')}<input name="label" className="cete_input" placeholder={t('Month')} maxLength={60} required /></label>
      <label>{t('Value column')}<input name="value" className="cete_input" placeholder={t('Sales')} maxLength={60} required /></label>
      <label>{t('Comparison column (optional)')}<input name="compare" className="cete_input" maxLength={60} /></label>
    </div>
  </>
}

async function table(data: FormData) {
  const columns = { label: String(data.get('label')), value: String(data.get('value')), compare: String(data.get('compare')).trim() || undefined }
  const file = data.get('table')
  if (!(file instanceof File)) return { ...columns, csv: String(data.get('csv')) }
  if (/\.xlsx$/i.test(file.name)) return { ...columns, xlsxBase64: await encoded(file) }
  if (file.size > 4_000_000) throw Error(t('CSV files can contain up to 1 million characters.'))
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
      <button type="button" className="cete_dock_close" disabled={busy} aria-label={t('Cancel')} onClick={close}><Icon name="close" size={18} /></button>
    </div>
    <form className="cete_modal_body cete_studio_form" ref={form} onChange={() => { setError(''); onDirty() }}
      onSubmit={e => e.preventDefault()} inert={busy}>
      <details>
        <summary>{t('New room · {count} agents · {steps} stages, each independently reviewed', { count: spec.roles.length, steps: studioStages[kind] })}</summary>
        <dl>{spec.roles.map(([name, job], i) => <div key={name}>
          <dt><BotAvatar seed={name} preset={studioAvatars[kind][i]} letter={name[0]!} size={23} />{name}</dt>
          <dd>{job}</dd>
        </div>)}</dl>
        <label>{t('Room name')}<input name="room" className="cete_input" maxLength={60} placeholder={t('Leave blank to name automatically')} /></label>
      </details>
      <label>{research ? t('Research question') : t('Analysis question')}
        <textarea name="objective" autoFocus className="cete_textarea" rows={2} maxLength={4000} required
          placeholder={research ? t('Which claims have support? What experiments would help?') : t('What changed most? What are the limits of this analysis?')} />
      </label>
      {research ? <>
        {sources.map((id, index) => <Paper key={id} index={index} remove={sources.length > 1
          ? () => setSources(sources.filter(source => source !== id)) : undefined} />)}
        {sources.length < 10 && <button type="button" className="cete_text_action" onClick={() => setSources([...sources, ++sequence.current])}>
          <Icon name="plus" size={15} />{t('Add source')}
        </button>}
      </> : <Table />}
    </form>
    {disconnected ? <Notice tone="warning">{t('Connect a model in Settings before starting a studio.')}</Notice>
      : error && <Notice tone="error">{error}</Notice>}
    <div className="cete_modal_foot cete_studio_foot">
      <small>{t('Your question and materials go to the default model for up to {count} turns. Charges may apply.', { count: maxTurns })}</small>
      <div>
        <button type="button" className="cete_btn" disabled={busy} onClick={back}>{t('Back')}</button>
        <button type="button" className="cete_btn cete_btn_primary" disabled={busy || disconnected} onClick={() => void start()}>
          {busy ? t('Starting…') : t('Create and start')}
        </button>
      </div>
    </div>
  </>
}
