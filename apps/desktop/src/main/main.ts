import {
  app, BrowserWindow, nativeTheme, dialog, ipcMain, Menu, Notification, protocol, session, shell, Tray, utilityProcess,
  type IpcMainInvokeEvent, type UtilityProcess,
} from 'electron'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { BackupManager } from './backup.ts'
import { attachPeek } from './tray.ts'
import { Preferences } from './settings.ts'
import { checkConnection } from './deepseek.ts'
import type { Command, Reply } from './transport.ts'
import { defaultTheme, isThemeName, themes } from '../../../src/shared/themes/index.ts'
import type { DesktopAppearance, SettingsPatch, TestConnectionInput } from '../../../src/shared/desktop.ts'
import { isBuiltInProvider, isCustomProviderId, normalizeProviderBaseUrl, resolveProviderInfo } from '../../../src/shared/providers.ts'

const origin = 'cete://app'
const icon = join(__dirname, 'icon.png')
const environmentKey = process.env.DEEPSEEK_API_KEY
delete process.env.DEEPSEEK_API_KEY
const developmentProfile = process.env.CETE_DESKTOP_PROFILE
if (developmentProfile) app.setPath('userData', developmentProfile)
app.setAppUserModelId('org.cete.desktop')
protocol.registerSchemesAsPrivileged([{
  scheme: 'cete', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
}])

function isDarkTheme() {
  return appearance.theme === 'dark' || (appearance.theme === 'system' && nativeTheme.shouldUseDarkColors)
}
function syncWindowChrome() {
  if (!window || window.isDestroyed()) return
  const dark = isDarkTheme()
  const { canvas, fg } = themes[appearance.palette].colors
  window.setBackgroundColor(canvas[dark ? 1 : 0])
  if (process.platform !== 'darwin' && typeof window.setTitleBarOverlay === 'function') {
    window.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: fg[dark ? 1 : 0],
      height: 51,
    })
  }
}
let window: BrowserWindow | undefined
let tray: Tray | undefined
let appearance: DesktopAppearance = { language: 'zh', theme: 'system', palette: defaultTheme }
let peek: ReturnType<typeof attachPeek> | undefined
let preferences: Preferences
let worker: UtilityProcess | undefined
let quitting = false
let exitPending = false
let checkTimeout: NodeJS.Timeout | undefined
let serial = 0
const streams = new Map<number, {
  resolve: (response: Response) => void
  controller?: ReadableStreamDefaultController<Uint8Array>
}>()
const post = (message: Command) => worker?.postMessage(message)
const configure = () => post({ kind: 'configure', settings: preferences.publicSettings(), keys: preferences.credentials() })
/** Native surfaces follow the workbench language. */
const text = (zh: string, en: string) => appearance.language === 'en' ? en : zh
function notify(title: string, body?: string) {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body, icon })
  notification.on('click', show)
  notification.show()
}
function show() {
  peek?.hide()
  if (window?.isMinimized()) window.restore()
  window?.show()
  window?.focus()
}

function fail(id: number) {
  const stream = streams.get(id)
  if (!stream) return
  if (stream.controller) stream.controller.error(new Error('Cete runtime unavailable'))
  else stream.resolve(Response.json({ error: text('工作进程不可用，请重新打开应用。', 'Cete stopped working. Reopen the app.') }, { status: 503 }))
  streams.delete(id)
}

function stop() {
  if (quitting) return
  quitting = true
  setTray(false)
  if (!worker) return app.quit()
  post({ kind: 'stop' })
  setTimeout(() => worker?.kill(), 3500).unref()
}

async function checkActivity(busy: boolean) {
  if (!exitPending || quitting || !checkTimeout) return
  clearTimeout(checkTimeout)
  checkTimeout = undefined
  if (busy && window) {
    show()
    const choice = await dialog.showMessageBox(window, {
      message: text('仍有任务正在运行，退出会中断它们。', 'Agents are still working. Quitting will interrupt them.'),
      buttons: [text('继续运行', 'Keep running'), text('退出 Cete', 'Quit Cete')],
      type: 'question', cancelId: 0, defaultId: 0, noLink: true,
    }).catch(() => ({ response: 0 }))
    if (choice.response !== 1) { exitPending = false; return }
  }
  stop()
}

function receive(message: Reply) {
  if (message.kind === 'overview') return peek?.update(appearance, message.summary)
  if (message.kind === 'activity') return void checkActivity(message.busy)
  if (message.kind === 'ready') {
    if (window && !quitting) void window.loadURL(origin + '/').catch(() => {
      if (!quitting && window && worker) showFailure()
    })
    return
  }
  if (message.kind === 'notify') {
    if (preferences.publicSettings().notifications && !window?.isFocused()) notify('Cete', text('本轮回复已结束', 'The reply is ready'))
    return
  }
  if (message.kind === 'attention') {
    // The workbench shows the request. Only call the user back when they cannot see it.
    if (!window || quitting || window.isFocused()) return
    window.flashFrame(true)
    window.once('focus', () => window?.flashFrame(false))
    const file = message.path?.split(/[\\/]/).pop()
    notify(text(`${message.name} 在等你批准`, `${message.name} needs your approval`), file)
    return
  }
  const id = message.id
  const stream = streams.get(id)
  if (!stream) return
  if (message.kind === 'error') return fail(id)
  if (message.kind === 'response') {
    const headers = new Headers(message.headers)
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
    stream.resolve(new Response(new ReadableStream<Uint8Array>({
      start(controller) { stream.controller = controller },
      cancel() { streams.delete(id); post({ kind: 'cancel', id }) },
    }), { headers, status: message.status }))
  } else if (message.kind === 'chunk') {
    stream.controller?.enqueue(message.value)
  } else {
    stream.controller?.close()
    streams.delete(id)
  }
}

async function handle(request: Request) {
  const url = new URL(request.url)
  if (url.host !== 'app' || (request.headers.get('origin') && request.headers.get('origin') !== origin)) {
    return new Response(null, { status: 403 })
  }
  const assets: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/icon.png': ['icon.png', 'image/png'],
    '/renderer.js': ['renderer.js', 'application/javascript'],
    '/diagram.js': ['diagram.js', 'application/javascript'],
  }
  const asset = assets[url.pathname]
  if (asset) return new Response(readFileSync(join(__dirname, asset[0])), { headers: { 'content-type': asset[1] } })
  if (!url.pathname.startsWith('/api/cete/')) return new Response(null, { status: 404 })
  if (!worker) return new Response(null, { status: 503 })
  const body = request.method === 'POST' ? new Uint8Array(await request.arrayBuffer()) : undefined
  const id = ++serial
  return new Promise<Response>(resolve => {
    streams.set(id, { resolve })
    request.signal.addEventListener('abort', () => {
      if (streams.has(id)) { post({ kind: 'cancel', id }); fail(id) }
    }, { once: true })
    post({ kind: 'request', id, url: request.url, method: request.method,
      contentType: request.headers.get('content-type') || 'application/json', body })
  })
}

function setTray(enabled: boolean) {
  if (!enabled) {
    peek?.dispose()
    peek = undefined
    tray?.destroy()
    tray = undefined
    return
  }
  if (tray) return
  tray = new Tray(icon)
  peek = attachPeek(tray, () => post({ kind: 'overview' }), settings => {
    show()
    if (settings) window?.webContents.send('settings:open')
  })
  if (process.platform !== 'win32') tray.setToolTip('Cete')
  tray.on('click', show)
  refreshTrayMenu()
}

function refreshTrayMenu() {
  const english = appearance.language === 'en'
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: english ? 'Open Cete' : '打开 Cete', click: show },
    { label: english ? 'Quit' : '退出', click: () => app.quit() },
  ]))
}

function registerSettings(backups: BackupManager) {
  const trusted = (event: IpcMainInvokeEvent) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== origin + '/') throw Error('Invalid source')
  }
  ipcMain.handle('appearance:set', (event, value: DesktopAppearance) => {
    trusted(event)
    const { language, theme } = value
    if ((language !== 'zh' && language !== 'en') || !['light', 'dark', 'system'].includes(theme)) return
    appearance = { language, theme, palette: isThemeName(value.palette) ? value.palette : defaultTheme }
    nativeTheme.themeSource = theme
    syncWindowChrome()
    refreshTrayMenu()
    peek?.hide()
  })
  ipcMain.handle('backup:status', event => { trusted(event); return backups.status() })
  ipcMain.handle('backup:cancel', event => { trusted(event); backups.cancel() })
  ipcMain.handle('backup:queue', (event, token: string) => { trusted(event); return backups.queue(token) })
  ipcMain.handle('backup:preview', async (event, mode: 'export' | 'restore' | 'import') => {
    trusted(event)
    const result = await dialog.showOpenDialog(window!, mode === 'restore'
      ? { properties: ['openFile'], filters: [{ name: 'Cete', extensions: ['json'] }] }
      : { properties: mode === 'export' ? ['openDirectory', 'createDirectory'] : ['openDirectory'] })
    if (result.canceled || !result.filePaths[0]) return
    return backups.preview(mode, result.filePaths[0])
  })
  ipcMain.handle('settings:get', event => { trusted(event); return preferences.publicSettings() })
  ipcMain.handle('settings:save', (event, patch: SettingsPatch) => {
    trusted(event)
    const result = preferences.save(patch)
    configure()
    setTray(result.closeToTray)
    if (typeof patch.startAtLogin === 'boolean') {
      app.setLoginItemSettings({ openAtLogin: result.startAtLogin, args: app.isPackaged ? [] : [app.getAppPath()] })
    }
    window?.webContents.send('settings:changed', result)
    return result
  })
  ipcMain.handle('data:open', async event => {
    trusted(event)
    const problem = await shell.openPath(join(app.getPath('userData'), 'data'))
    if (problem) throw Error('Folder unavailable')
  })
  ipcMain.handle('workspace:choose', async event => {
    trusted(event)
    const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? undefined : result.filePaths[0]
  })
  ipcMain.handle('settings:test', async (event, input?: TestConnectionInput) => {
    trusted(event)
    try {
      const current = preferences.publicSettings()
      if (input && typeof input === 'object') {
        const isTestingNewCustom = input.provider === undefined && typeof input.baseUrl === 'string'
        const targetId = input.provider ?? current.provider
        if (!isTestingNewCustom && isBuiltInProvider(targetId)) {
          // Built-in providers always use fixed origins; never accept a caller-supplied baseUrl.
          const key = typeof input.apiKey === 'string' && input.apiKey.trim()
            ? input.apiKey.trim()
            : preferences.credential(targetId)
          const model = typeof input.model === 'string' && input.model.trim()
            ? input.model.trim()
            : preferences.modelFor(targetId)
          return await checkConnection(key, model, targetId)
        }
        const customUrl = normalizeProviderBaseUrl(input.baseUrl)
          ?? (isCustomProviderId(targetId) ? resolveProviderInfo(targetId, current.customProviders)?.url : undefined)
        if (!customUrl) return { status: 'failed' as const }
        const existing = isCustomProviderId(targetId)
          ? current.customProviders.find(item => item.id === targetId)
          : undefined
        // Only fall back to a saved key when the URL matches that custom provider's saved baseUrl.
        const key = typeof input.apiKey === 'string' && input.apiKey.trim()
          ? input.apiKey.trim()
          : existing && normalizeProviderBaseUrl(existing.baseUrl) === customUrl
            ? preferences.credential(existing.id)
            : ''
        const model = typeof input.model === 'string' && input.model.trim()
          ? input.model.trim()
          : (existing ? preferences.modelFor(existing.id) : '')
        const testId = existing?.id ?? ('custom:preview' as const)
        const protocol = input.protocol ?? existing?.protocol
        return await checkConnection(key, model, testId, customUrl, protocol === 'anthropic' ? 'anthropic' : 'openai')
      }
      const info = resolveProviderInfo(current.provider, current.customProviders)
      return await checkConnection(preferences.credential(), current.model, current.provider, info?.isCustom ? info.url : undefined, info?.protocol)
    } catch (error) {
      return { status: error instanceof Error && error.cause === 'rejected' ? 'rejected' as const : 'failed' as const }
    }
  })
}

function showFailure() {
  setTray(false)
  if (!window || window.isDestroyed()) {
    window = new BrowserWindow({ width: 560, height: 360, title: 'Cete', icon, webPreferences: { sandbox: true } })
    window.on('closed', () => app.quit())
  }
  const page = '<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Cete</title>' +
    '<body style="display:grid;place-content:center;height:92vh;font:15px system-ui"><main>' +
    '<h2>工作区暂时无法打开</h2><p>请检查数据目录的读写权限，然后重新打开 Cete。</p>' +
    '<p>Workspace unavailable. Check folder permissions and reopen Cete.</p></main></body>'
  void window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page))
  window.show()
}

async function start() {
  preferences = new Preferences(app.getPath('userData'), environmentKey)
  protocol.handle('cete', handle)
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  const backups = new BackupManager(app.getPath('userData'))
  const applied = backups.applyPending()
  if (applied === 'restore' || applied === 'import') {
    // Drafts reference stable bot IDs that may be reused in the new profile.
    await session.defaultSession.clearStorageData({ storages: ['localstorage', 'indexdb'] })
  }
  registerSettings(backups)
  Menu.setApplicationMenu(null)
  window = new BrowserWindow({
    width: 1290, height: 860, minWidth: 420, minHeight: 530, backgroundColor: themes[defaultTheme].colors.canvas[nativeTheme.shouldUseDarkColors ? 1 : 0],
    title: 'Cete', icon, show: false,
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 18 } }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: nativeTheme.shouldUseDarkColors ? '#eeede9' : '#242423',
            height: 51,
          },
        }),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true,
      nodeIntegration: false, webSecurity: true, webviewTag: false },
  })
  nativeTheme.on('updated', syncWindowChrome)
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && window) {
      void dialog.showMessageBox(window, { message: text('在浏览器中打开外部链接？', 'Open this link in your browser?'), detail: url,
        buttons: [text('取消', 'Cancel'), text('打开', 'Open')], defaultId: 0, cancelId: 0 }).then(({ response }) => {
          if (response === 1) void shell.openExternal(url)
        })
    }
    return { action: 'deny' }
  })
  window.once('ready-to-show', () => window?.show())
  window.on('close', event => {
    if (!worker || quitting) return
    event.preventDefault()
    if (tray) window?.hide()
    else app.quit()
  })
  window.on('closed', () => { window = undefined; app.quit() })
  setTray(preferences.publicSettings().closeToTray)
  const workerRoot = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : __dirname
  worker = utilityProcess.fork(join(workerRoot, 'worker.cjs'), [], { serviceName: 'Cete Workspace', stdio: 'pipe' })
  worker.stdout?.resume()
  worker.stderr?.resume()
  worker.on('message', receive)
  worker.on('exit', () => {
    worker = undefined
    for (const id of streams.keys()) fail(id)
    if (quitting || exitPending || !window) app.quit()
    else showFailure()
  })
  configure()
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', show)
  app.on('before-quit', event => {
    if (!worker) return
    event.preventDefault()
    if (quitting || exitPending) return
    exitPending = true
    checkTimeout = setTimeout(() => { void checkActivity(true) }, 2500)
    post({ kind: 'check-exit' })
  })
  void app.whenReady().then(start).catch(() => {
    showFailure()
  })
} else app.quit()
