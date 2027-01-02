import { Menu, session, type BrowserWindow } from 'electron'
import { browserPartition, webAddress } from '@cete/contracts/desktop.ts'
import { textMenu, type Translate } from './system.ts'

/**
 * Pages in the side panel are ordinary, untrusted websites. They get their own storage, no access to
 * Cete, no device permissions and no addresses other than the web.
 */
export function guardPages(window: BrowserWindow, t: Translate) {
  const pages = session.fromPartition(browserPartition)
  pages.setPermissionRequestHandler((_page, permission, answer) => answer(permission === 'fullscreen'))
  pages.setPermissionCheckHandler(() => false)
  // Some sites turn unknown browsers away, and none of them needs to know about Cete.
  pages.setUserAgent(pages.getUserAgent().replace(/ (?:Electron|Cete|cete-desktop)\/\S+/g, ''))

  window.webContents.on('will-attach-webview', (event, preferences, params) => {
    if (params.partition !== browserPartition || !webAddress(params.src ?? '')) return event.preventDefault()
    delete preferences.preload
    Object.assign(preferences, { nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
      contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, plugins: false })
  })
  window.webContents.on('did-attach-webview', (_event, page) => {
    const stay = (event: { preventDefault(): void }, url: string) => { if (!webAddress(url)) event.preventDefault() }
    page.on('will-navigate', event => stay(event, event.url))
    page.on('will-redirect', event => stay(event, event.url))
    // One page per tab: what a site opens in a new window takes the place of the current page.
    page.setWindowOpenHandler(({ url }) => {
      if (webAddress(url)) void page.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    page.on('context-menu', (_menu, params) => {
      const items = textMenu(page, params, t)
      if (items.length) Menu.buildFromTemplate(items).popup({ window })
    })
  })
}
