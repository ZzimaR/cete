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
export const colorNames = ['红色', '橙色', '黄色', '绿色', '蓝色', '紫色', '粉色']

function Dot({ color, title }: { color: number; title: string }) {
  return <i className="cete_label_dot" style={{ background: 'var(--cete-' + colors[color] + ')' }}
    role="img" title={title} aria-label={title} />
}

export function SessionMarks({ row }: { row: WorkSession }) {
  return <>{row.tags?.length ? <span className="cete_session_dots">{row.tags.map(tag =>
    <Dot key={tag.color} color={tag.color} title={tag.name || t(colorNames[tag.color]!)} />)}</span> : null}
    {row.muted && <span title={t("免打扰")}><Icon name="moon" size={12} /></span>}</>
}

export function SessionActions({ row, sessions, rename, busy }: {
  row: WorkSession; sessions: WorkSessions; rename?: () => void; busy?: boolean
}) {
  const id = row.legacy ? row.targetId : row.id
  const request = (kind: NonNullable<WorkSessions['operation']>['kind']) => () => sessions.setOperation({ row, kind })
  return <div role="group">
    {!row.draft && <MenuItem icon="pin" onClick={() => sessions.pin(row.id)}>
      {sessions.pins.has(row.id) ? t("取消置顶") : t("置顶")}</MenuItem>}
    <MenuItem icon="edit" disabled={row.id === sessions.key && sessions.pending} onClick={rename ?? request('rename')}>{t("重命名会话")}</MenuItem>
    {!row.draft && window.ceteDesktop && <>
      <MenuItem icon="grid" onClick={request('tags')}>{t("颜色标签")}</MenuItem>
      {!!row.messageCount && !row.archivedAtMs && <MenuItem icon="mail" onClick={() => toggleUnread(id)}>
        {manuallyUnread(id) ? t("标为已读") : t("标为未读")}</MenuItem>}
      <MenuItem icon="moon" onClick={request('mute')}>{row.muted ? t("关闭免打扰") : t("免打扰")}</MenuItem>
      <MenuItem icon="copy" disabled={busy} onClick={request('copy')}>{t("复制会话")}</MenuItem>
      <MenuItem icon="arrowDown" onClick={request('export')}>{t("导出会话")}</MenuItem>
    </>}
    {!row.legacy && !row.draft && <MenuItem icon="archive" disabled={busy} onClick={request('archive')}>
      {row.archivedAtMs ? t("恢复会话") : t("归档会话")}</MenuItem>}
  </div>
}

async function duplicate(row: WorkSession) {
  const { targetId: botId, id: sessionId } = row
  const title = t("{name} 副本", { name: sessionTitle(row).slice(0, 148) })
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
    if (!before) throw Error(t("会话已改变，请重试。"))
    result = await page(before)
    if (!result.messages.length || result.messages.at(-1)!.seq >= before) throw Error(t("会话已改变，请重试。"))
    pages.push(result.messages)
  }
  return window.ceteDesktop!.saveTranscript(format, transcript(sessionTitle(row), pages.reverse().flat(), { format, reasoning, tools }))
}

export function SessionOperation({ sessions, open, error }: {
  sessions: WorkSessions; open: (row: WorkSession) => void; error: (text: string) => void
}) {
  const { kind, row } = sessions.operation!
  const close = () => sessions.setOperation(undefined)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [name, setName] = useState(sessionTitle(row))
  const [tags, setTags] = useState(() => new Map(row.tags?.map(tag => [tag.color, tag.name])))
  const [format, setFormat] = useState<'md' | 'json'>('md')
  const [reasoning, setReasoning] = useState(false)
  const [tools, setTools] = useState(false)
  const once = useRef(false)
  const title = kind === 'rename' ? t("重命名会话") : kind === 'tags' ? t("颜色标签") : t("导出会话")
  const immediate = kind === 'mute' || kind === 'copy' || kind === 'archive'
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
      const text = kind === 'export' ? t("导出失败，请检查文件权限后重试。") : String(err)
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
          <input className="cete_input" aria-label={t("{color}标签名称", { color: t(color) })} maxLength={32}
            placeholder={t("自定义名称")} value={tags.get(index) ?? ''}
            onChange={e => setTags(new Map(tags).set(index, e.target.value))} />
        </div>)}
        {kind === 'export' && <>
          <Tabs<'md' | 'json'> label={t("导出格式")} value={format} onChange={setFormat} kind="choice" fill
            items={[{ id: 'md', label: 'Markdown' }, { id: 'json', label: 'JSON' }]} />
          <label><input type="checkbox" checked={reasoning} onChange={e => setReasoning(e.target.checked)} /> {t("包含思考过程")}</label>
          <label><input type="checkbox" checked={tools} onChange={e => setTools(e.target.checked)} /> {t("包含工具结果摘要")}</label>
          <small>{t("自动隐藏可识别的密钥。分享前请检查正文和工具结果。")}</small>
        </>}
        {problem && <Notice tone="error">{problem}</Notice>}
      </div>
      <div className="cete_modal_foot">
        <button type="button" className="cete_btn" disabled={busy} onClick={close}>{t("取消")}</button>
        <button className="cete_btn cete_btn_primary" disabled={busy || (kind === 'rename' && !name.trim())}>{kind === 'export' ? t("另存为") : t("保存")}</button>
      </div>
    </form>
  </Dialog>
}
