import { useLayoutEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'

const key = 'cete.sidebarWidth'
const minimum = 224
const standard = 258
const maximum = 440

function initialWidth() {
  try {
    const value = Number(localStorage.getItem(key))
    if (Number.isInteger(value) && value >= minimum && value <= maximum) return value
  } catch { /* Local preferences may be disabled. */ }
  return standard
}

/** Constrain the visible width without replacing a preference when the window shrinks. */
export function SidebarResize({ split }: { split: boolean }) {
  const grip = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; start: number; previous: number } | null>(null)
  const [preferred, setPreferred] = useState(initialWidth)
  const [limit, setLimit] = useState(maximum)
  const width = Math.min(preferred, limit)
  useLayoutEffect(() => {
    const shell = grip.current!.parentElement!
    const update = () => setLimit(Math.max(standard, Math.min(maximum, shell.clientWidth - (split ? 791 : 460))))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(shell)
    return () => observer.disconnect()
  }, [split])
  useLayoutEffect(() => {
    const shell = grip.current!.parentElement!
    shell.style.setProperty('--cete-sidebar-w', width + 'px')
    return () => { shell.style.removeProperty('--cete-sidebar-w') }
  }, [width])
  const clamp = (value: number) => Math.max(minimum, Math.min(limit, Math.round(value)))
  const commit = (value: number) => {
    const next = clamp(value)
    setPreferred(next)
    try { localStorage.setItem(key, String(next)) } catch { /* Keep the in-memory width. */ }
  }
  return <div ref={grip} role="separator" aria-orientation="vertical" tabIndex={0}
    className="cete_sidebar_resize" aria-label={t("Resize sidebar")} title={t("Drag to resize. Double-click to reset.")}
    aria-valuemin={minimum} aria-valuemax={limit} aria-valuenow={width}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, x: event.clientX, start: width, previous: preferred }
    }}
    onPointerMove={event => {
      const d = drag.current
      if (d?.id === event.pointerId) setPreferred(clamp(d.start + event.clientX - d.x))
    }}
    onPointerUp={event => {
      const d = drag.current
      if (d?.id !== event.pointerId) return
      drag.current = null
      if (event.clientX !== d.x) commit(d.start + event.clientX - d.x)
      else setPreferred(d.previous)
    }}
    onLostPointerCapture={() => {
      if (drag.current) setPreferred(drag.current.previous)
      drag.current = null
    }}
    onDoubleClick={() => commit(standard)}
    onKeyDown={event => {
      const step = event.shiftKey ? 32 : 8
      const next = { ArrowLeft: width - step, ArrowRight: width + step, Home: minimum, End: limit, Enter: standard }[event.key]
      if (typeof next !== 'number') return
      event.preventDefault()
      commit(next)
    }} />
}
