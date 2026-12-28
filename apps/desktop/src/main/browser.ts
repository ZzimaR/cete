import { BrowserWindow, session } from 'electron'
import { pageUrl } from '../extensions/browser.ts'

// Render one approved document. Never run page scripts or share Cete's session.
export function createReader() {
  const isolated = session.fromPartition('cete-reader', { cache: false })
  isolated.setPermissionRequestHandler((_wc, _permission, respond) => respond(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.on('will-download', event => event.preventDefault())
  const requests = new Map<number, BrowserWindow>()
  const sites = new Map<number, string>()
  isolated.webRequest.onBeforeRequest((request, respond) => {
    const target = sites.get(request.webContentsId ?? -1)
    respond({ cancel: !target || request.method !== 'GET' || request.resourceType !== 'mainFrame' ||
      request.url.split('#')[0] !== target })
  })
  isolated.webRequest.onBeforeSendHeaders((request, respond) => {
    for (const key of Object.keys(request.requestHeaders)) {
      if (/^(cookie|authorization|referer)$/i.test(key)) delete request.requestHeaders[key]
    }
    respond({ requestHeaders: request.requestHeaders })
  })
  isolated.webRequest.onHeadersReceived((request, respond) => {
    const headers = request.responseHeaders ?? {}
    for (const key of Object.keys(headers)) if (/^(set-cookie|refresh|content-security-policy)$/i.test(key)) delete headers[key]
    headers['Content-Security-Policy'] = ["default-src 'none'; form-action 'none'; base-uri 'none'"]
    respond({ cancel: request.statusCode < 200 || request.statusCode >= 300, responseHeaders: headers })
  })

  function cancel(id: number) {
    const window = requests.get(id)
    if (!window) return
    requests.delete(id)
    sites.delete(window.webContents.id)
    window.destroy()
  }
  async function read(id: number, value: string) {
    const url = pageUrl(value)
    if (requests.has(id) || requests.size >= 3) throw Error('Reader busy')
    const window = new BrowserWindow({ show: false, webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      javascript: false, devTools: false, disableDialogs: true,
    } })
    const page = window.webContents
    requests.set(id, window)
    sites.set(page.id, url.href.split('#')[0]!)
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-navigate', event => event.preventDefault())
    page.on('will-redirect', event => event.preventDefault())
    page.on('login', event => event.preventDefault())
    const timer = setTimeout(() => cancel(id), 20_000)
    try {
      await page.loadURL(url.href)
      if (page.getURL().split('#')[0] !== sites.get(page.id)) throw Error('Unexpected page')
      return await page.executeJavaScriptInIsolatedWorld(1001, [{ code: '(' + extract.toString() + ')()' }]) as string
    } finally {
      clearTimeout(timer)
      cancel(id)
    }
  }
  return { read, cancel, dispose() { for (const id of requests.keys()) cancel(id) } }
}

function extract() {
  const links = Array.from(document.links).filter(link => link.origin === location.origin).slice(0, 25)
    .map(link => [link.textContent?.trim().slice(0, 100), link.href.slice(0, 1024)])
  return JSON.stringify({ title: document.title.slice(0, 256), text: document.body.innerText.slice(0, 24000), links })
}
