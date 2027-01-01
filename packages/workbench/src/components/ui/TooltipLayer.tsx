import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { overlayTop } from './useShellDialog.ts'

interface TipState {
  text: string
  target: HTMLElement
}

/**
 * Intercepts native HTML `title` tooltips on pointer hover inside a container,
 * temporarily stashing them into `data-cete-tip` so the OS/browser white-box
 * tooltip never appears, and renders a unified styled floating tooltip instead.
 */
const TIPPED = '[title], [data-cete-tip], button[aria-label], summary[aria-label]'

/** An icon has no words of its own, so its accessible name is the tip. Pictures and open menus need none. */
function nameOf(el: HTMLElement) {
  const open = el.getAttribute('aria-expanded') === 'true' || (el.parentElement as HTMLDetailsElement | null)?.open
  return open || el.offsetWidth > 120 || el.innerText.trim() ? '' : el.getAttribute('aria-label') ?? ''
}

/** The panel a button opened says more than its tip, which would cover the first row. */
const showsPanel = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('popovertarget') ?? '')?.matches(':popover-open') ?? false

export function TooltipLayer({ containerRef }: { containerRef: React.RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<TipState | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const activeEl = useRef<HTMLElement | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const lastClosedAt = useRef(0)

  const restore = (el: HTMLElement | null) => {
    if (!el) return
    const saved = el.dataset.ceteTip
    if (saved !== undefined && !el.hasAttribute('title')) {
      el.setAttribute('title', saved)
    }
    delete el.dataset.ceteTip
  }

  useEffect(() => {
    const root = containerRef.current
    if (!root) return

    const hide = () => {
      window.clearTimeout(timer.current)
      if (activeEl.current) {
        restore(activeEl.current)
        activeEl.current = null
      }
      setTip(prev => {
        if (prev) lastClosedAt.current = Date.now()
        return null
      })
    }

    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const el = (event.target as Element | null)?.closest<HTMLElement>(TIPPED)
      if (!el || !root.contains(el)) {
        if (activeEl.current) hide()
        return
      }
      if (el === activeEl.current) return
      if (activeEl.current) restore(activeEl.current)
      window.clearTimeout(timer.current)

      const raw = el.getAttribute('title') ?? el.dataset.ceteTip
      const text = (raw ?? nameOf(el)).trim()
      if (!text) {
        activeEl.current = null
        setTip(null)
        return
      }
      if (raw !== undefined) {
        el.dataset.ceteTip = raw
        el.removeAttribute('title')
      }
      activeEl.current = el

      const warm = Date.now() - lastClosedAt.current < 300
      timer.current = window.setTimeout(() => {
        if (activeEl.current === el && el.isConnected && !showsPanel(el)) {
          setTip({ text, target: el })
        }
      }, warm ? 60 : 260)
    }

    const onOut = (event: PointerEvent) => {
      const current = activeEl.current
      if (!current) return
      const next = event.relatedTarget as Node | null
      if (next && current.contains(next)) return
      hide()
    }

    const onFocusIn = (event: FocusEvent) => {
      const el = (event.target as Element | null)?.closest<HTMLElement>(TIPPED)
      if (!el || !root.contains(el) || !el.matches(':focus-visible')) return
      const raw = el.getAttribute('title') ?? el.dataset.ceteTip
      const text = (raw ?? nameOf(el)).trim()
      if (!text || showsPanel(el)) return
      if (activeEl.current && activeEl.current !== el) restore(activeEl.current)
      if (raw !== undefined) {
        el.dataset.ceteTip = raw
        el.removeAttribute('title')
      }
      activeEl.current = el
      window.clearTimeout(timer.current)
      // Native popovers can focus a control while their own show operation is still in progress.
      timer.current = window.setTimeout(() => {
        if (activeEl.current === el && el.isConnected && el.matches(':focus-visible') && !showsPanel(el)) {
          setTip({ text, target: el })
        }
      }, 0)
    }

    const onFocusOut = () => hide()

    root.addEventListener('pointerover', onOver, true)
    root.addEventListener('pointerout', onOut, true)
    root.addEventListener('pointerdown', hide, true)
    root.addEventListener('focusin', onFocusIn, true)
    root.addEventListener('focusout', onFocusOut, true)
    root.addEventListener('scroll', hide, true)
    window.addEventListener('keydown', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      root.removeEventListener('pointerover', onOver, true)
      root.removeEventListener('pointerout', onOut, true)
      root.removeEventListener('pointerdown', hide, true)
      root.removeEventListener('focusin', onFocusIn, true)
      root.removeEventListener('focusout', onFocusOut, true)
      root.removeEventListener('scroll', hide, true)
      window.removeEventListener('keydown', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [containerRef])

  useLayoutEffect(() => {
    const node = tipRef.current
    if (!tip || !node || !tip.target.isConnected) return
    // The top layer is placed against the window. Host panels with containment would shift a fixed element.
    if (!node.matches(':popover-open')) node.showPopover()
    const rect = tip.target.getBoundingClientRect()
    const tipRect = node.getBoundingClientRect()
    const gap = 7
    const margin = 8
    const topEdge = overlayTop()
    // Beside an open list, so the note never covers the next option.
    if (tip.target instanceof HTMLOptionElement) {
      const right = rect.right + 24
      node.style.left = `${Math.round(right + tipRect.width + margin <= window.innerWidth ? right : Math.max(margin, rect.left - tipRect.width - 16))}px`
      node.style.top = `${Math.round(Math.max(topEdge, Math.min(window.innerHeight - tipRect.height - margin, rect.top + (rect.height - tipRect.height) / 2)))}px`
      return
    }
    const preferBottom = rect.top < tipRect.height + gap + topEdge
    const top = preferBottom
      ? Math.min(window.innerHeight - tipRect.height - margin, rect.bottom + gap)
      : rect.top - tipRect.height - gap
    const center = rect.left + rect.width / 2 - tipRect.width / 2
    const left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, center))
    node.style.top = `${Math.round(top)}px`
    node.style.left = `${Math.round(left)}px`
    node.dataset.side = preferBottom ? 'bottom' : 'top'
  }, [tip])

  if (!tip) return null
  return (
    <div ref={tipRef} popover="manual" className="cete_tooltip" role="tooltip" aria-live="off">
      {tip.text}
    </div>
  )
}
