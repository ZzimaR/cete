import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { t } from '../i18n.ts'
import { Icon } from '../icons.tsx'
import { useShellDialog } from '../workbench/useShellDialog.ts'
import { clampOffset, cropArea, MAX_ZOOM, type Offset } from './crop.ts'

const STAGE = 240

/** Opens the system picker. The same file can be chosen twice in a row. */
export function PhotoInput({ inputRef, onPick }: { inputRef: RefObject<HTMLInputElement | null>; onPick: (file: File) => void }) {
  return <input ref={inputRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onPick(file)
  }} />
}

/**
 * Place a photo inside the round frame an avatar is shown in.
 * The result is drawn again on this device, which leaves location and camera data behind.
 */
export function PhotoEditor({ file, size, onDone, onAnother, onClose }: {
  file: File
  /** Side of the square result in pixels. */
  size: number
  onDone: (dataUrl: string) => void
  onAnother: () => void
  onClose: () => void
}) {
  const dialog = useShellDialog()
  const image = useRef<HTMLImageElement>(null)
  const grab = useRef<{ x: number; y: number; from: Offset } | undefined>(undefined)
  const [url, setUrl] = useState('')
  const [natural, setNatural] = useState<{ width: number; height: number }>()
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 })
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    setNatural(undefined)
    setFailed(false)
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    return () => URL.revokeObjectURL(next)
  }, [file])

  const fit = natural ? STAGE / Math.min(natural.width, natural.height) : 1
  const move = (next: Offset, scale = zoom) => { if (natural) setOffset(clampOffset(next, natural, scale, STAGE)) }
  const scaleTo = (value: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, value))
    // Zoom around the middle of the frame, so the face stays in place.
    move({ x: offset.x * next / zoom, y: offset.y * next / zoom }, next)
    setZoom(next)
  }
  const drag = (event: PointerEvent) => {
    const from = grab.current
    if (from) move({ x: from.from.x + event.clientX - from.x, y: from.from.y + event.clientY - from.y })
  }
  const nudge = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 20 : 4
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
    if (by) {
      event.preventDefault()
      move({ x: offset.x + by[0]!, y: offset.y + by[1]! })
    }
  }
  const finish = () => {
    if (!natural || !image.current) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    const { x, y, side } = cropArea(offset, natural, zoom, STAGE)
    if (!context) return setFailed(true)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image.current, x, y, side, side, 0, 0, size, size)
    // Browsers without WebP encoding answer with PNG.
    onDone(canvas.toDataURL('image/webp', 0.9))
  }

  return <dialog ref={dialog} className="cete_modal cete_photo_dialog" aria-label={t("调整头像")} onCancel={event => { event.preventDefault(); onClose() }}
    onKeyDown={event => {
      if (event.key === 'Escape') event.stopPropagation()
      // Enter must not submit the form behind this dialog.
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        if (natural && !failed) finish()
      }
    }}
    onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="cete_modal_head">
      <strong className="cete_modal_title">{t("调整头像")}</strong>
      <button type="button" className="cete_icon_btn" title={t("关闭")} aria-label={t("关闭")} onClick={onClose}><Icon name="close" /></button>
    </div>
    <div className="cete_modal_body">
      {failed ? <p className="cete_photo_error" role="alert">{t("这张图片打不开，请换一张 JPG、PNG 或 WebP。")}</p> : <>
        <div className="cete_photo_stage" tabIndex={0} role="group" aria-label={t("拖动图片，或用方向键移动")} data-ready={!!natural || undefined}
          onKeyDown={nudge} onWheel={event => scaleTo(zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08))}
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId)
            grab.current = { x: event.clientX, y: event.clientY, from: offset }
          }} onPointerMove={drag} onPointerUp={() => { grab.current = undefined }} onPointerCancel={() => { grab.current = undefined }}>
          {url && <img ref={image} src={url} alt="" draggable={false} onError={() => setFailed(true)}
            onLoad={event => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget
              if (width && height) setNatural({ width, height })
              else setFailed(true)
            }}
            style={natural && { width: natural.width * fit * zoom, height: natural.height * fit * zoom, translate: `calc(-50% + ${offset.x}px) calc(-50% + ${offset.y}px)` }} />}
        </div>
        <label className="cete_photo_zoom">
          <Icon name="image" size={13} />
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} disabled={!natural} aria-label={t("缩放")}
            aria-valuetext={Math.round(zoom * 100) + '%'} onChange={event => scaleTo(Number(event.target.value))} />
          <Icon name="image" size={19} />
        </label>
      </>}
    </div>
    <div className="cete_modal_foot cete_photo_foot">
      <button type="button" className="cete_btn cete_btn_ghost" onClick={onAnother}>{t("换一张")}</button>
      <button type="button" className="cete_btn" onClick={onClose}>{t("取消")}</button>
      <button type="button" className="cete_btn cete_btn_primary" disabled={!natural || failed} onClick={finish}>{t("使用")}</button>
    </div>
  </dialog>
}
