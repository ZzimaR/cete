import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PlanState } from '@cete/contracts/desktop.ts'
import { planConnected, type PlanManifest, type ViewManifest, type PluginSurface } from '@cete/contracts/plans.ts'
import { getLocale, t } from '../../i18n/index.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { readsPlans, windowName } from '../models/PlanUsage.tsx'

type Props = { plan: PlanManifest | ViewManifest; state?: PlanState }

function PluginFrame({ plan, state, surface, close }: Props & { surface: PluginSurface; close(): void }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(0)
  const language = getLocale()
  const latest = useRef({ state, close, language })
  latest.current = { state, close, language }
  const notify = useRef<() => void>(undefined)
  useEffect(() => { notify.current?.() }, [state, language])
  useEffect(() => {
    const target = ref.current?.contentWindow
    if (!target || !loaded) return
    const { port1, port2 } = new MessageChannel()
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let generation = 0, last = 0
    const publish = async () => {
      const ticket = ++generation
      const { state, language } = latest.current
      const connected = planConnected(state)
      const rows = connected && readsPlans && plan.mode !== 'view' ? await window.ceteDesktop.planUsage(plan.quotaSource).catch(() => []) : []
      if (ticket !== generation) return
      port1.postMessage({
        language, surface, dark: document.documentElement.dataset.ceteTheme === 'dark',
        reducedMotion: media.matches, connected, models: state?.models.map(item => item.name) ?? [],
        limits: (rows ?? []).map(({ group, name, remaining, resetAt }) => ({ group, name: windowName(name), remaining, resetAt })),
      })
    }
    const timeout = window.setTimeout(() => setFailed(true), 5000)
    const observer = new MutationObserver(publish)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-cete-theme'] })
    media.addEventListener('change', publish)
    notify.current = publish
    port1.onmessage = ({ data }) => {
      if (data === 'close') return latest.current.close()
      if (data !== 'refresh' && data !== 'ready') return
      if (data === 'ready') clearTimeout(timeout)
      if (Date.now() - last < 500) return
      last = Date.now()
      void publish()
    }
    // The frame has an opaque origin. Only this specific frame receives the port.
    target.postMessage('cete.view.v1', '*', [port2])
    return () => {
      generation++
      clearTimeout(timeout)
      notify.current = undefined
      port1.close()
      observer.disconnect()
      media.removeEventListener('change', publish)
    }
  }, [loaded, plan, surface])
  return <>
    {failed && <Notice tone="error">{t("Plugin view unavailable. Close it and try again.")}</Notice>}
    <iframe ref={ref} className="cete_plugin_view" title={plan.name} sandbox="allow-scripts" referrerPolicy="no-referrer"
      src={'cete://views/' + plan.id} onLoad={() => setLoaded(n => n + 1)} />
  </>
}

export function PluginViews({ plan, state, children }: Props & { children: ReactNode }) {
  const [surface, setSurface] = useState<PluginSurface>()
  const close = () => setSurface(undefined)
  const frame = surface && <PluginFrame key={surface} plan={plan} state={state} surface={surface} close={close} />
  const label = { page: t("Open plugin page"), panel: t("Open plugin panel"), dialog: t("Open plugin dialog") }
  const actions = <div className="cete_plugin_views">
    {plan.views?.map(slot => <button type="button" key={slot} className="cete_btn cete_btn_sm" data-view={slot}
      onClick={() => setSurface(slot)}>{label[slot]}</button>)}
  </div>
  const content = <section className="cete_plugin_surface" data-slot={surface}>
    <button type="button" className="cete_btn cete_btn_sm" onClick={close}>{t("Close")}</button>
    {frame}
  </section>
  if (surface === 'page') return content
  return <>
    {actions}
    {surface === 'panel' ? <div className="cete_plugin_split"><div>{children}</div>{content}</div> : children}
    {surface === 'dialog' && <Dialog className="cete_plugin_dialog" label={plan.name} onClose={close}>
      <DialogHead title={plan.name} onClose={close} />
      <div className="cete_modal_body">{frame}</div>
    </Dialog>}
  </>
}
