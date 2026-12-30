import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'

type Point = { x: number; y: number }
function point(event: PointerEvent) {
  const bounds = event.currentTarget.getBoundingClientRect()
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  return { x: clamp((event.clientX-bounds.left)/bounds.width), y: clamp((event.clientY-bounds.top)/bounds.height) }
}

export function WindowCapture({ close, upload }: { close: () => void; upload: (files: File[]) => Promise<void> }) {
  const image = useRef<HTMLImageElement>(null)
  const anchor = useRef<Point | undefined>(undefined)
  const [src, setSrc] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number }>()
  useEffect(() => {
    // Wait for the menu to close and paint before capturing this window.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void window.ceteDesktop.capture().then(setSrc).catch(() => setError(true))
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  function select(event: PointerEvent) {
    const start = anchor.current
    if (!start) return
    const end = point(event)
    setRect({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      w: Math.abs(start.x-end.x), h: Math.abs(start.y-end.y) })
  }
  async function attach() {
    if (!image.current || busy) return
    const picture = image.current
    const area = rect ?? { x: 0, y: 0, w: 1, h: 1 }
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(picture.naturalWidth * area.w)
    canvas.height = Math.floor(picture.naturalHeight * area.h)
    setBusy(true)
    try {
      canvas.getContext('2d')!.drawImage(picture, -Math.round(picture.naturalWidth*area.x), -Math.round(picture.naturalHeight*area.y))
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve))
      if (!blob) throw Error()
      await upload([new File([blob], 'Cete-' + Date.now() + '.png', { type: 'image/png' })])
      close()
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  if (!src && !error) return null
  return <Dialog label={t("Window screenshot")} className="cete_capture" onClose={close} busy={busy}>
    <DialogHead title={t("Window screenshot")} onClose={close} busy={busy} />
    <div className="cete_modal_body">
      {error ? <Notice tone="error">{t("Capture failed. Try again.")}</Notice> : <>
        <p className="cete_hint">{t("Drag to select an area or attach the entire window. Check for sensitive information before sending.")}</p>
        <div className="cete_crop" onPointerDown={event => {
          if (event.button !== 0) return
          anchor.current = point(event)
          event.currentTarget.setPointerCapture(event.pointerId)
          select(event)
        }} onPointerMove={select} onPointerUp={event => { select(event); anchor.current = undefined }}
          onPointerCancel={() => { anchor.current = undefined; setRect(undefined) }}>
          <img src={src} ref={image} alt={t("Window screenshot")} draggable={false} onError={() => setError(true)} />
          {rect && <i style={{ left: rect.x*100+'%', top: rect.y*100+'%', width: rect.w*100+'%', height: rect.h*100+'%' }} />}
        </div>
      </>}
    </div>
    <div className="cete_modal_foot">
      {rect && <button type="button" className="cete_btn" disabled={busy} onClick={() => setRect(undefined)}>{t("Clear selection")}</button>}
      <button type="button" className="cete_btn cete_btn_primary" disabled={busy || error || !!rect && (rect.w < .005 || rect.h < .005)}
        onClick={() => void attach()}>{rect ? t("Attach selection") : t("Attach window")}</button>
    </div>
  </Dialog>
}
