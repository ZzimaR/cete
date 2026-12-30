import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../ui/icons.tsx'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { resolveBuiltInTheme } from '../../themes/index.ts'
import type { DiagramImage, DrawDiagram } from './asset.ts'

let loading: Promise<DrawDiagram> | undefined

/** The drawing code is large, so it is only fetched when a reply contains a diagram. */
function loadDrawing() {
  loading ??= new Promise<DrawDiagram>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '/diagram.js'
    script.onload = () => window.ceteDrawDiagram ? resolve(window.ceteDrawDiagram) : reject(new Error('Diagram code unavailable'))
    script.onerror = () => reject(new Error('Diagram code unavailable'))
    document.head.append(script)
  }).catch(error => { loading = undefined; throw error })
  return loading
}

/** Follow the colour the page really has. The theme may come from Cete or the system. */
function useDarkSurface(ref: React.RefObject<HTMLElement | null>, shown: boolean) {
  const [dark, setDark] = useState<boolean>()
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const read = () => {
      const color = getComputedStyle(node).backgroundColor
      const [r = 1, g = 1, b = 1] = color.match(/[\d.]+/g)?.map(value => Number(value) / (color.startsWith('rgb') ? 255 : 1)) ?? []
      setDark(r * .3 + g * .59 + b * .11 < .5)
    }
    read()
    const observer = new MutationObserver(read)
    for (const target of [document.documentElement, document.body, node.closest('[data-cete-theme]')]) {
      if (target) observer.observe(target, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-cete-theme'] })
    }
    const system = matchMedia('(prefers-color-scheme: dark)')
    system.addEventListener('change', read)
    return () => { observer.disconnect(); system.removeEventListener('change', read) }
  }, [shown])
  return dark
}

/** Draw a Mermaid block. `source` is the usual code block, shown on request or when the diagram cannot be drawn. */
export function Diagram({ code, source }: { code: string; source: (action?: ReactNode) => ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<DiagramImage>()
  const [failed, setFailed] = useState(false)
  const [showSource, setShowSource] = useState(false)
  const dark = useDarkSurface(frame, !showSource)
  const { palette } = useWorkbenchPreferences()
  const [large, setLarge] = useState(false)
  useEffect(() => {
    if (dark === undefined) return
    let current = true
    setFailed(false)
    loadDrawing().then(draw => draw(code, dark, resolveBuiltInTheme(palette))).then(
      next => { if (current) setImage(next) },
      () => { if (current) setFailed(true) },
    )
    return () => { current = false }
  }, [code, dark, palette])
  if (failed) return <>{source()}<div className="cete_diagram_note">{t("This diagram could not be drawn, so here is its source.")}</div></>
  if (showSource) return source(<button type="button" className="cete_icon_btn" aria-label={t("Show diagram")} title={t("Show diagram")}
    onClick={() => setShowSource(false)}><Icon name="image" size={14} /></button>)
  return <>
    <div ref={frame} className="cete_diagram">
      <div className="cete_diagram_tools">
        {image && <button type="button" className="cete_icon_btn" aria-label={t("Enlarge")} title={t("Enlarge")} onClick={() => setLarge(true)}>
          <Icon name="maximize" size={14} /></button>}
        <button type="button" className="cete_icon_btn" aria-label={t("Show source")} title={t("Show source")}
          onClick={() => setShowSource(true)}><Icon name="code" size={14} /></button>
      </div>
      {image
        ? <button type="button" className="cete_diagram_image" aria-label={t("Enlarge")} onClick={() => setLarge(true)}>
          <img src={image.url} width={Math.ceil(image.width)} height={Math.ceil(image.height)} alt={t("Diagram")}
            style={{ minWidth: Math.round(image.width * .6) }} /></button>
        : <div className="cete_diagram_wait" role="status">{t("Drawing…")}</div>}
    </div>
    {large && image && <LargeDiagram image={image} onClose={() => setLarge(false)} />}
  </>
}

function LargeDiagram({ image, onClose }: { image: DiagramImage; onClose: () => void }) {
  return <Dialog className="cete_diagram_large" label={t("Diagram")} onClose={onClose}>
    <button type="button" className="cete_icon_btn" aria-label={t("Close")} onClick={onClose}><Icon name="close" /></button>
    <div><img src={image.url} alt={t("Diagram")} style={{ minWidth: Math.min(image.width, 1600) }} /></div>
  </Dialog>
}
