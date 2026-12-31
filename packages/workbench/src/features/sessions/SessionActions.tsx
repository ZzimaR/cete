import { useEffect, useRef, useState } from 'react'
import { ceteApi } from '../../api/index.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { MenuItem } from '../../components/ui/Menu.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { t } from '../../i18n/index.ts'
import { sessionTitle, type WorkSession, type WorkSessions } from './useWorkSessions.ts'
import { manuallyUnread, toggleUnread } from './useReadReceipts.ts'
import { transcript } from './transcript.ts'

const colors = ['err', 'peach', 'lamp', 'ok', 'sky', 'code-keyword', 'code-number']
export const colorNames = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink']

function Dot({ color, title }: { color: number; title: string }) {
  return <i className="cete_label_dot" style={{ background: 'var(--cete-' + colors[color] + ')' }}
    role="img" title={title} aria-label={title} />
}

export function SessionMarks({ row }: { row: WorkSession }) {
  return <>{row.tags?.length ? <span className="cete_session_dots">{row.tags.map(tag =>
    <Dot key={tag.color} color={tag.color} title={tag.name || t(colorNames[tag.color]!)} />)}</span> : null}
    {row.muted && <span title={t("Mute notifications")}><Icon name="moon" size={12} /></span>}</>
}

export function SessionActions({ row, sessions, rename, busy }: {
  row: WorkSession; sessions: WorkSessions; rename?: () => void; busy?: boolean
}) {
  const id = row.legacy ? row.targetId : row.id
  const pinned = sessions.pins.has(row.id)
  const request = (kind: NonNullable<WorkSessions['operation']>['kind']) => () => sessions.setOperation({ row, kind })
  return <div role="group">
    {!row.draft && <MenuItem icon="pin" hint={pinned ? undefined : t("Keep this session at the top of its list.")}
      onClick={() => sessions.pin(row.id)}>{pinned ? t("Unpin session") : t("Pin session")}</MenuItem>}
    <MenuItem icon="edit" disabled={row.id === sessions.key && sessions.pending} onClick={rename ?? request('rename')}>{t("Rename session")}</MenuItem>
    {!row.draft && <>
      <div className="cete_session_tag_choices" role="group" aria-label={t("Color tags")}>
        {colorNames.map((color, index) => {
          const tag = row.tags?.find(item => item.color === index)
          const label = tag?.name || t(color)
          return <button type="button" className="cete_icon_btn" key={color} role="menuitemcheckbox" aria-checked={!!tag}
            aria-label={label} title={label} disabled={busy} onClick={() => sessions.setOperation({ row, kind: 'tags', color: index })}>
            <span aria-hidden="true"><Dot color={index} title={label} /></span>
          </button>
        })}
      </div>
      <MenuItem icon="edit" onClick={request('tags')}>{t("Edit tag names…")}</MenuItem>
      {!!row.messageCount && !row.archivedAtMs && <MenuItem icon="mail" onClick={() => toggleUnread(id)}>
        {manuallyUnread(id) ? t("Mark read") : t("Mark as unread")}</MenuItem>}
      <MenuItem icon="moon" onClick={request('mute')}>{row.muted ? t("Unmute") : t("Mute notifications")}</MenuItem>
      <MenuItem icon="copy" disabled={busy} onClick={request('copy')}>{t("Duplicate session")}</MenuItem>
      <MenuItem icon="arrowDown" onClick={request('export')}>{t("Export session")}</MenuItem>
    </>}
    {!row.legacy && !row.draft && <MenuItem icon="archive" disabled={busy} onClick={request('archive')}>
      {row.archivedAtMs ? t("Restore session") : t("Archive session")}</MenuItem>}
  </div>
}

async function duplicate(row: WorkSession) {
  const { targetId: botId, id: sessionId } = row
  const title = t("{name} copy", { name: sessionTitle(row).slice(0, 148) })
  const last = (await ceteApi.getMessages(botId, 1, undefined, undefined, undefined, sessionId)).messages.at(-1)
  return last ? ceteApi.changeSession({ action: 'branch', botId, sessionId, title, messageId: last.id })
    : ceteApi.changeSession({ action: 'create', botId, title, contextMode: row.contextMode, project: row.project,
      permission: row.permission === 'read-only' ? 'read-only' : undefined })
}

async function exportSession(row: WorkSession, format: 'md' | 'json', reasoning: boolean, tools: boolean) {
  const page = (before?: number) => ceteApi.getMessages(row.targetId, 100, before, undefined, undefined, row.id)
  let result = await page()
  const pages = [result.messages]
  while (result.hasMore) {
    const before = result.messages[0]?.seq
    if (!before) throw Error(t("The session changed. Try again."))
    result = await page(before)
    if (!result.messages.length || result.messages.at(-1)!.seq >= before) throw Error(t("The session changed. Try again."))
    pages.push(result.messages)
  }
  return window.ceteDesktop.saveTranscript(format, transcript(sessionTitle(row), pages.reverse().flat(), { format, reasoning, tools }))
}

export function SessionOperation({ sessions, open, error }: {
  sessions: WorkSessions; open: (row: WorkSession) => void; error: (text: string) => void
}) {
  const { kind, row, color } = sessions.operation!
  const close = () => sessions.setOperation(undefined)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [name, setName] = useState(sessionTitle(row))
  const [tags, setTags] = useState(() => {
    const selected = new Map(row.tags?.map(tag => [tag.color, tag.name]))
    if (color !== undefined && !selected.delete(color)) selected.set(color, '')
    return selected
  })
  const [format, setFormat] = useState<'md' | 'json'>('md')
  const [reasoning, setReasoning] = useState(false)
  const [tools, setTools] = useState(false)
  const once = useRef(false)
  const title = kind === 'rename' ? t("Rename session") : kind === 'tags' ? t("Color tags") : t("Export session")
  const immediate = kind === 'mute' || kind === 'copy' || kind === 'archive' || color !== undefined
  async function run() {
    setBusy(true)
    try {
      if (kind === 'rename') await sessions.save(row, 'rename', name.trim())
      if (kind === 'archive') await sessions.save(row, row.archivedAtMs ? 'restore' : 'archive')
      if (kind === 'copy') {
        const copy = await duplicate(row)
        await sessions.refresh(row.targetId)
        open({ ...copy, messageCount: row.messageCount })
      }
      if (kind === 'mute' || kind === 'tags') {
        await ceteApi.changeSession({ action: 'organize', botId: row.targetId, sessionId: row.id,
          ...(kind === 'mute' ? { muted: !row.muted } : { tags: Array.from(tags, ([color, name]) => ({ color, name })) }) })
        await sessions.refresh(row.targetId)
      }
      if (kind === 'export' && !await exportSession(row, format, reasoning, tools)) return
      close()
    } catch (err) {
      const text = kind === 'export' ? t("Export failed. Check file permissions and try again.") : String(err)
      if (immediate) { error(text); close() }
      else setProblem(text)
    } finally { setBusy(false) }
  }
  useEffect(() => {
    if (immediate && !once.current) { once.current = true; void run() }
  }, [])
  if (immediate) return null
  return <Dialog className="cete_group_dialog" label={title} busy={busy} onClose={close}>
    <form onSubmit={event => { event.preventDefault(); if (!busy) void run() }}>
      <DialogHead title={title} busy={busy} onClose={close} />
      <div className="cete_modal_body cete_group_form">
        {kind === 'rename' ? <input className="cete_input" data-autofocus aria-label={title} value={name} maxLength={160}
          onChange={event => setName(event.target.value)} /> : <strong className="cete_action_subject">{sessionTitle(row)}</strong>}
        {kind === 'tags' && colorNames.map((color, index) => <div key={color} className="cete_session_tag_edit">
          <label><input type="checkbox" checked={tags.has(index)} onChange={event => {
            const next = new Map(tags)
            if (event.target.checked) next.set(index, '')
            else next.delete(index)
            setTags(next)
          }} /><span aria-hidden="true"><Dot color={index} title={t(color)} /></span>{t(color)}</label>
          <input className="cete_input" aria-label={t("{color} tag name", { color: t(color) })} maxLength={32}
            placeholder={t("Custom name")} value={tags.get(index) ?? ''}
            onChange={e => setTags(new Map(tags).set(index, e.target.value))} />
        </div>)}
        {kind === 'export' && <>
          <Tabs<'md' | 'json'> label={t("Export format")} value={format} onChange={setFormat} kind="choice" fill
            items={[{ id: 'md', label: 'Markdown' }, { id: 'json', label: 'JSON' }]} />
          <label><input type="checkbox" checked={reasoning} onChange={e => setReasoning(e.target.checked)} /> {t("Include reasoning")}</label>
          <label><input type="checkbox" checked={tools} onChange={e => setTools(e.target.checked)} /> {t("Include tool result previews")}</label>
          <small>{t("Recognized secrets are hidden. Check the text and tool output before sharing.")}</small>
        </>}
        {problem && <Notice tone="error">{problem}</Notice>}
      </div>
      <div className="cete_modal_foot">
        <button type="button" className="cete_btn" disabled={busy} onClick={close}>{t("Cancel")}</button>
        <button className="cete_btn cete_btn_primary" disabled={busy || (kind === 'rename' && !name.trim())}>{kind === 'export' ? t("Save as") : t("Save")}</button>
      </div>
    </form>
  </Dialog>
}
