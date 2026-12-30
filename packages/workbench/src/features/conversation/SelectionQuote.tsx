import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'

interface Picked { messageId: string; text: string; range: Range }

/** The selected part of one finished reply. A selection that spans several messages has no single source. */
function pickedText(): Picked | undefined {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  const body = start?.closest('.cete_turn_body')
  const messageId = body?.closest<HTMLElement>('.cete_turn[data-role="bot"][data-cete-message]')?.dataset.ceteMessage
  if (!body || !messageId) return
  // A triple click on the last paragraph ends at the start of whatever follows the reply.
  if (!body.contains(range.endContainer) && range.endOffset !== 0) return
  const text = selection.toString().trim()
  return text ? { messageId, text, range } : undefined
}

/** A small button next to text selected in a reply. */
export function SelectionQuote({ onQuote }: { onQuote: (messageId: string, text: string) => void }) {
  const [picked, setPicked] = useState<Picked>()
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let dragging = false
    let timer: number | undefined
    const update = () => { window.clearTimeout(timer); timer = window.setTimeout(() => setPicked(dragging ? undefined : pickedText()), 80) }
    const down = (event: PointerEvent) => { dragging = !button.current?.contains(event.target as Node) }
    const up = () => { dragging = false; update() }
    const hide = () => setPicked(undefined)
    document.addEventListener('selectionchange', update)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', up, true)
    document.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', up, true)
      document.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [])
  useLayoutEffect(() => {
    const node = button.current
    if (!node || !picked) return
    // The top layer is placed against the window, even inside a host panel with containment.
    if (!node.matches(':popover-open')) node.showPopover()
    const lines = [...picked.range.getClientRects()].filter(rect => rect.width > 1)
    const first = lines[0] ?? picked.range.getBoundingClientRect(), last = lines.at(-1) ?? first
    const { width, height } = node.getBoundingClientRect()
    const headerBottom = document.querySelector('.cete_header')?.getBoundingClientRect().bottom ?? 56
    const above = first.top - height - 8
    node.style.top = Math.round(above > headerBottom + 4 ? above : Math.min(last.bottom + 8, window.innerHeight - height - 8)) + 'px'
    node.style.left = Math.round(Math.max(8, Math.min(first.left + first.width / 2 - width / 2, window.innerWidth - width - 8))) + 'px'
  }, [picked])
  if (!picked) return null
  return <button ref={button} type="button" popover="manual" className="cete_selection_quote"
    onMouseDown={event => event.preventDefault()}
    onClick={() => {
      onQuote(picked.messageId, picked.text)
      document.getSelection()?.removeAllRanges()
      setPicked(undefined)
    }}><Icon name="quote" size={14} />{t("Quote and ask")}</button>
}
