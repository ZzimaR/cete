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
    className="cete_sidebar_resize" aria-label={t("调整侧栏宽度")} title={t("拖动调整宽度，双击恢复默认")}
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

const rightKey = 'cete.rightPanelWidth.v1'
const rightMin = 280
const rightDefault = 380
const rightMax = 680

function initialRightWidth() {
  try {
    const value = Number(localStorage.getItem(rightKey))
    if (Number.isInteger(value) && value >= rightMin && value <= rightMax) return value
  } catch { /* Local preferences may be disabled. */ }
  return rightDefault
}

export function RightPanelResize() {
  const grip = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; start: number; previous: number } | null>(null)
  const [preferred, setPreferred] = useState(initialRightWidth)
  const [limit, setLimit] = useState(rightMax)
  const [overlay, setOverlay] = useState(false)
  const width = Math.min(preferred, limit)
  useLayoutEffect(() => {
    const panel = grip.current?.parentElement
    const host = panel?.parentElement
    if (!panel || !host) return
    const update = () => {
      const narrowOverlay = host.clientWidth <= 790
      setOverlay(narrowOverlay)
      setLimit(Math.max(rightMin, Math.min(rightMax, host.clientWidth - 340)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const panel = grip.current?.parentElement
    if (!panel) return
    if (overlay) {
      panel.style.removeProperty('--cete-right-panel-w')
      return
    }
    panel.style.setProperty('--cete-right-panel-w', width + 'px')
    return () => { panel.style.removeProperty('--cete-right-panel-w') }
  }, [width, overlay])
  const clamp = (value: number) => Math.max(rightMin, Math.min(limit, Math.round(value)))
  const commit = (value: number) => {
    const next = clamp(value)
    setPreferred(next)
    try { localStorage.setItem(rightKey, String(next)) } catch { /* Keep the in-memory width. */ }
  }
  return <div ref={grip} role="separator" aria-orientation="vertical" tabIndex={0}
    className="cete_right_resize" aria-label={t("调整侧栏宽度")} title={t("拖动调整宽度，双击恢复默认")}
    aria-valuemin={rightMin} aria-valuemax={limit} aria-valuenow={width}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, x: event.clientX, start: width, previous: preferred }
    }}
    onPointerMove={event => {
      const d = drag.current
      if (d?.id === event.pointerId) setPreferred(clamp(d.start + d.x - event.clientX))
    }}
    onPointerUp={event => {
      const d = drag.current
      if (d?.id !== event.pointerId) return
      drag.current = null
      if (event.clientX !== d.x) commit(d.start + d.x - event.clientX)
      else setPreferred(d.previous)
    }}
    onLostPointerCapture={() => {
      if (drag.current) setPreferred(drag.current.previous)
      drag.current = null
    }}
    onDoubleClick={() => commit(rightDefault)}
    onKeyDown={event => {
      const step = event.shiftKey ? 32 : 8
      const next = { ArrowLeft: width + step, ArrowRight: width - step, Home: rightMin, End: limit, Enter: rightDefault }[event.key]
      if (typeof next !== 'number') return
      event.preventDefault()
      commit(next)
    }} />
}
