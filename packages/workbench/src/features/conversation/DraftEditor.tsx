import { useLayoutEffect, useRef } from 'react'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { onMac } from '../../components/ui/shortcuts.ts'
import { t } from '../../i18n/index.ts'
import { continueMarkdownList } from './listFormat.ts'

const marks = { b: '**', i: '*', e: '`' }
type Shortcut = keyof typeof marks

function editRange(input: HTMLTextAreaElement, update: (value: string) => void, from: number, to: number,
  replacement: string, start: number, end = start) {
  input.focus({ preventScroll: true })
  input.setSelectionRange(from, to)
  // Chromium adds editor commands to the native undo history. Programmatic value changes bypass it.
  const applied = replacement ? document.execCommand('insertText', false, replacement) : document.execCommand('delete')
  if (!applied) {
    input.setRangeText(replacement, from, to)
    update(input.value)
  }
  input.setSelectionRange(start, end)
}

export function continueList(event: React.KeyboardEvent<HTMLTextAreaElement>, update: (value: string) => void) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
      event.ctrlKey || event.metaKey || event.altKey) return
  const el = event.currentTarget
  const edit = continueMarkdownList(el.value, el.selectionStart, el.selectionEnd)
  if (edit) {
    event.preventDefault()
    const delta = edit.text.length - el.value.length
    const from = delta > 0 ? el.selectionStart : edit.cursor
    editRange(el, update, from, edit.cursor - delta, edit.text.slice(from, edit.cursor), edit.cursor)
  }
}

function format(input: HTMLTextAreaElement, update: (value: string) => void, shortcut: Shortcut) {
  const { value, selectionStart: start, selectionEnd: end } = input
  const mark = marks[shortcut]
  const before = value.slice(0, start)
  const selected = value.slice(start, end)
  const after = value.slice(end)
  const wrapped = before.endsWith(mark) && after.startsWith(mark)
    && !(shortcut === 'i' && before.endsWith('**') && !before.endsWith('***'))
  const offset = wrapped ? -mark.length : mark.length
  editRange(input, update, wrapped ? start + offset : start, wrapped ? end - offset : end,
    wrapped ? selected : mark + selected + mark, start + offset, end + offset)
}

export function formatShortcut(event: React.KeyboardEvent<HTMLTextAreaElement>, update: (value: string) => void, toggle: () => void) {
  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.altKey ||
      !(onMac() ? event.metaKey : event.ctrlKey)) return false
  const key = event.key.toLowerCase()
  if (event.shiftKey) {
    if (key !== 'p') return false
    event.preventDefault()
    event.stopPropagation()
    toggle()
    return true
  }
  if (key !== 'b' && key !== 'i' && key !== 'e') return false
  event.preventDefault()
  event.stopPropagation()
  format(event.currentTarget, update, key)
  return true
}

/** Both views edit the same unsent draft. The expanded editor never sends on Enter. */
export function DraftEditor({ text, update, composer, onClose }: {
  text: string; update: (value: string) => void; composer: React.RefObject<HTMLTextAreaElement | null>; onClose: () => void
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const original = composer.current
    if (original) input.current?.setSelectionRange(original.selectionStart, original.selectionEnd, original.selectionDirection)
  }, [composer])
  const close = () => {
    const { selectionStart, selectionEnd, selectionDirection } = input.current!
    onClose()
    requestAnimationFrame(() => {
      const original = composer.current
      if (!original || original.value !== text || document.querySelector('dialog:modal')) return
      original.focus({ preventScroll: true })
      original.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
    })
  }
  const options = [
    ['b', t("Bold"), <b>B</b>],
    ['i', t("Italic"), <i>I</i>],
    ['e', t("Inline code"), <Icon name="code" size={15} />],
  ] as const
  return <Dialog label={t("Format and preview")} className="cete_draft_editor" onClose={close}>
    <DialogHead title={t("Format and preview")} onClose={close} />
    <div className="cete_modal_body">
      <div className="cete_draft_source">
        <div className="cete_draft_tools">
          <span className="cete_label">{t("Draft")}</span>
          {options.map(([key, label, icon]) => <button type="button" className="cete_icon_btn" key={key}
            title={label + ' · ' + (onMac() ? '⌘' : 'Ctrl+') + key.toUpperCase()}
            aria-label={label} onClick={() => input.current && format(input.current, update, key)}>{icon}</button>)}
        </div>
        <textarea className="cete_textarea" data-autofocus ref={input} aria-label={t("Draft")}
          placeholder={t("Write in Markdown…")} value={text} onChange={e => update(e.target.value)}
          onKeyDown={event => {
            if (!formatShortcut(event, update, close)) continueList(event, update)
          }} />
      </div>
      <div className="cete_draft_result">
        <span className="cete_label">{t("Preview")}</span>
        <div tabIndex={0} role="region" aria-label={t("Preview")}>
          {text.trim() ? <SafeMarkdown text={text} botMentions={false} /> : <span className="cete_hint">{t("Formatted text will appear here.")}</span>}
        </div>
      </div>
    </div>
    <div className="cete_modal_foot">
      <span className="cete_modal_foot_start cete_hint">{t("Changes stay in the draft.")}</span>
      <button type="button" className="cete_btn cete_btn_primary" onClick={close}>{t("Done")}</button>
    </div>
  </Dialog>
}
