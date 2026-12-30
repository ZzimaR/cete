import { useEffect, useRef, useState } from 'react'
import { browserPartition, pageAddress } from '@cete/contracts/desktop.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { t } from '../../i18n/index.ts'

/** The parts of Electron's page element that are used here. */
interface PageElement extends HTMLElement {
  loadURL(url: string): Promise<void>
  getURL(): string
  getTitle(): string
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
}

/** Pages the user opens beside a conversation. Agents cannot see or use them. */
export function BrowserPane({ url, active, onPage }: { url?: string; active: boolean; onPage: (page: { url: string; title?: string }) => void }) {
  // The element navigates on its own afterwards, so only the first address is passed to it.
  const [first, setFirst] = useState(url)
  const [address, setAddress] = useState(url ?? '')
  const [page, setPage] = useState({ loading: false, back: false, forward: false, failed: '' })
  const [refused, setRefused] = useState(false)
  const view = useRef<PageElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const report = useRef(onPage)
  report.current = onPage
  useEffect(() => { if (active && !first) input.current?.focus() }, [active, first])
  useEffect(() => {
    const element = view.current
    if (!element) return
    const follow = () => {
      const at = element.getURL()
      if (document.activeElement !== input.current) setAddress(at)
      setPage(previous => ({ ...previous, back: element.canGoBack(), forward: element.canGoForward() }))
      report.current({ url: at, title: element.getTitle() })
    }
    const events: [string, (event: Event) => void][] = [
      ['did-start-loading', () => setPage(previous => ({ ...previous, loading: true, failed: '' }))],
      ['did-stop-loading', () => setPage(previous => ({ ...previous, loading: false }))],
      ['did-navigate', follow], ['did-navigate-in-page', follow], ['page-title-updated', follow],
      ['did-fail-load', event => {
        const { errorCode, isMainFrame, validatedURL } = event as Event & { errorCode: number; isMainFrame: boolean; validatedURL: string }
        // -3 is a page that was left before it finished.
        if (isMainFrame && errorCode !== -3) setPage(previous => ({ ...previous, failed: validatedURL }))
      }],
    ]
    for (const [name, listener] of events) element.addEventListener(name, listener)
    return () => { for (const [name, listener] of events) element.removeEventListener(name, listener) }
  }, [first])
  const go = () => {
    const next = pageAddress(address)
    setRefused(!next && !!address.trim())
    if (!next) return
    setAddress(next)
    if (view.current) void view.current.loadURL(next).catch(() => {})
    else setFirst(next)
    input.current?.blur()
  }
  return <>
    <form className="cete_page_bar" onSubmit={event => { event.preventDefault(); go() }}>
      <button type="button" className="cete_icon_btn" disabled={!page.back} title={t("browser::Back")} aria-label={t("browser::Back")} onClick={() => view.current?.goBack()}><Icon name="arrowLeft" size={15} /></button>
      <button type="button" className="cete_icon_btn" disabled={!page.forward} title={t("Forward")} aria-label={t("Forward")} onClick={() => view.current?.goForward()}><Icon name="arrowRight" size={15} /></button>
      {page.loading ? <button type="button" className="cete_icon_btn" title={t("Stop")} aria-label={t("Stop")} onClick={() => view.current?.stop()}><Icon name="close" size={15} /></button>
        : <button type="button" className="cete_icon_btn" disabled={!first} title={t("Refresh")} aria-label={t("Refresh")} onClick={() => view.current?.reload()}><Icon name="refresh" size={15} /></button>}
      <span className="cete_hint" style={{ display: 'inline-flex', alignItems: 'center', flex: 'none' }}
        title={address.startsWith('https://') ? 'HTTPS' : /^http:\/\/(?:localhost|127\.|\[::1\])/.test(address) ? t("Local preview") : 'HTTP'}>
        <Icon name={address.startsWith('https://') ? 'shield' : 'globe'} size={14} />
      </span>
      <input ref={input} className="cete_input" aria-label={t("Address")} placeholder={t("Enter an address, e.g. localhost:3000")} value={address} spellCheck={false}
        onChange={event => { setAddress(event.target.value); setRefused(false) }} onFocus={event => event.target.select()} />
      <button type="button" className="cete_icon_btn" disabled={!first} title={t("Open in system browser")} aria-label={t("Open in system browser")}
        onClick={() => window.open(view.current?.getURL() || first)}><Icon name="external" size={15} /></button>
    </form>
    {refused && <Notice tone="warning">{t("Only web pages open here. Use Files for files on this computer.")}</Notice>}
    <div className="cete_page" data-own-keys="">
      {first ? <webview ref={view as never} src={first} partition={browserPartition} allowpopups={'true' as never} />
        : <Empty fill lead={<Icon name="globe" size={20} />}>{t("Enter an address to open a page, or preview a project running on this computer.")}</Empty>}
      {page.failed && !page.loading && <div className="cete_page_failed">
        <Empty lead={<Icon name="alert" size={20} />}>{t("Can't open {url}", { url: page.failed })}</Empty>
        <button type="button" className="cete_btn cete_btn_sm" onClick={() => view.current?.reload()}>{t("Retry")}</button>
      </div>}
    </div>
  </>
}
