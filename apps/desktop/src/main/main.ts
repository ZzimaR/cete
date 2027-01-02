import { viewDocument } from '../plugins/view.ts'
import { PlanChannel } from '../plugins/channel.ts'
import {
  app, safeStorage, BrowserWindow, nativeTheme, dialog, ipcMain, Menu, Notification, protocol, screen, session, shell, Tray, utilityProcess,
  type IpcMainEvent, type IpcMainInvokeEvent, type UtilityProcess,
} from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exportReport, logFolder, recordFailure, recoveryPage, RestartBudget, type RecoveryNotice } from './recovery.ts'
import { mkdirSync, readFileSync, realpathSync, renameSync } from 'node:fs'
import { BackupManager } from './backup.ts'
import { measureProfile } from '../storage/usage.ts'
import { createReader } from './browser.ts'
import { Questions } from './questions.ts'
import { attachTray } from './tray.ts'
import { commandFrom, hiddenArgument } from './launch.ts'
import { minimum, placeWindow, WindowMemory } from './placement.ts'
import { claimShortcut, openAtLogin, setLaunchTasks, setMenuBar, textMenu, trayMenu } from './system.ts'
import { guardPages } from './pages.ts'
import { Terminals } from './terminals.ts'
import { ExtensionRegistry } from '../extensions/registry.ts'
import { feedbackUrl, checkRelease } from './releases.ts'
import { PlanServices } from '../plugins/services.ts'
import { queryDeepSeekBalance } from '../plugins/deepseek.ts'
import { isPlan, planList, type PlanId } from '@cete/contracts/plans.ts'
import { connectedPlans } from '@cete/contracts/plan-limits.ts'
import { Preferences, encryptKey } from './settings.ts'
import { checkConnection } from '../runtime/providers.ts'
import type { Command, Failure, Reply, TrayAppearance } from '../transport.ts'
import { botNameFor, tFor } from '@cete/workbench/i18n'
import { notice } from '@cete/contracts/notice.ts'
import { defaultTheme, isThemeName, themes } from '@cete/workbench/themes'
import { inspectorPath } from '@cete/contracts/desktop.ts'
import type { DesktopAppearance, SettingsPatch, TerminalOpen, TestConnectionInput, WindowCommand } from '@cete/contracts/desktop.ts'
import { languageOf } from '@cete/contracts/language.ts'
import { CETE_API_PREFIX } from '@cete/contracts/route.ts'
import { official, isBuiltInProvider, isCustomProviderId, isPluginProviderId, normalizeProviderBaseUrl, resolveProviderInfo } from '@cete/contracts/providers.ts'
import { harnessIdOf } from '@cete/contracts/plugins.ts'

const origin = 'cete://app'
const icon = join(__dirname, 'icon.png')
const mac = process.platform === 'darwin'
const environmentKey = process.env.DEEPSEEK_API_KEY
delete process.env.DEEPSEEK_API_KEY
const developmentProfile = process.env.CETE_DESKTOP_PROFILE
// Every file check compares physical paths, so a data folder that was moved behind a link goes by its real name.
const dataFolder = developmentProfile ?? app.getPath('userData')
mkdirSync(dataFolder, { recursive: true })
app.setPath('userData', realpathSync.native(dataFolder))
/** Tests open a window nobody can see, so they do not disturb whoever is using the computer. */
const unseen = !!developmentProfile && process.env.CETE_DESKTOP_UNSEEN === '1'
const unseenOptions = unseen ? { opacity: 0, skipTaskbar: true } : {}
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
  if (!mac && typeof window.setTitleBarOverlay === 'function') {
    window.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: fg[dark ? 1 : 0],
      height: 51,
    })
  }
}
let window: BrowserWindow | undefined
let tray: Tray | undefined
let appearance: TrayAppearance = { language: 'zh', theme: 'system', palette: defaultTheme }
let panels: ReturnType<typeof attachTray> | undefined
let preferences: Preferences
let subscriptions: PlanServices
let channel: PlanChannel
function syncPlans() {
  post({ kind: 'plan-packages', packages: [...subscriptions.entries()].map(([id]) => {
    const { manifest, code } = channel.get(id)!
    return { manifest, code }
  }) })
}
let integrations: ExtensionRegistry
let worker: UtilityProcess | undefined
let reader: ReturnType<typeof createReader> | undefined
let quitting = false
let exitPending = false
let checkTimeout: NodeJS.Timeout | undefined
let serial = 0
const streams = new Map<number, {
  resolve: (response: Response) => void
  controller?: ReadableStreamDefaultController<Uint8Array>
}>()
const post = (message: Command) => worker?.postMessage(message)
const configure = () => post({ kind: 'configure', settings: preferences.publicSettings(), keys: preferences.credentials(),
  language: appearance.language })
/** Native surfaces follow the workbench language. */
const t = (key: string, params?: Record<string, string | number>) => tFor(appearance.language, key, params)
function notify(title: string, body?: string) {
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body, icon })
  notification.on('click', show)
  notification.show()
}
let memory: WindowMemory
/** The window was maximized last time but has not been shown yet. Maximizing would show it. */
let maximizeFirst = false
function show() {
  panels?.hide()
  setTrayIcon(false)
  if (window?.isMinimized()) window.restore()
  if (maximizeFirst) { maximizeFirst = false; window?.maximize() }
  window?.show()
  window?.focus()
}
/** Asked for outside the window. The workbench collects it, at once or when it has loaded. */
let pending: WindowCommand | undefined
function run(command: WindowCommand) {
  pending = command
  show()
  window?.webContents.send('window:command')
}
/** Closing keeps agents and schedules running where the user can still reach them. */
function closeWindow() {
  if (!window) return
  if (window.isFullScreen()) {
    // macOS leaves an empty space behind when a full screen window is hidden.
    window.once('leave-full-screen', closeWindow)
    return window.setFullScreen(false)
  }
  window.hide()
  if (mac || memory.value.trayExplained) return
  memory.save({ trayExplained: true })
  notify(t("Cete is still running"), t("Click the tray icon to return. Right-click it to quit."))
}

function fail(id: number) {
  const stream = streams.get(id)
  if (!stream) return
  if (stream.controller) stream.controller.error(new Error('Cete runtime unavailable'))
  else {
    const error = 'Cete stopped working. Reopen the app.'
    stream.resolve(Response.json({ error, notice: notice(error) }, { status: 503 }))
  }
  streams.delete(id)
}

function stop() {
  if (quitting) return
  quitting = true
  setTray(false)
  terminals.dispose()
  if (!worker) return app.quit()
  post({ kind: 'stop' })
  setTimeout(() => worker?.kill(), 3500).unref()
}

const questions = new Questions(question => window!.webContents.send('question:ask', question), async question => {
  if (!window || window.isDestroyed()) return question.kind === 'quit'
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', cancelId: 0, defaultId: 0, noLink: true,
    ...(question.kind === 'quit' ? {
      message: t("Agents are still working. Quitting will interrupt them."),
      buttons: [t("Keep running"), t("Quit Cete")],
    } : {
      message: t("Open this link in your browser?"), detail: question.url,
      buttons: [t("Cancel"), t("Open")],
    }),
  })
  return response === 1
})
let askingLink = false
async function openLink(url: string) {
  // One question at a time, however often a page asks.
  if (askingLink) return
  askingLink = true
  try { if (await questions.ask({ kind: 'link', url })) await shell.openExternal(url) }
  catch { /* The system has no program for it. */ }
  finally { askingLink = false }
}

async function checkActivity(busy: boolean) {
  if (!exitPending || quitting || !checkTimeout) return
  clearTimeout(checkTimeout)
  checkTimeout = undefined
  if (busy && window) {
    show()
    if (!await questions.ask({ kind: 'quit' })) { exitPending = false; return }
  }
  stop()
}

function followPlan(id: PlanId, listed: boolean) {
  const current = preferences.publicSettings()
  const models = current.enabledModels[id] ?? []
  if (models.length && listed) {
    preferences.save({ updateProvider: { id, models, enabled: models } })
  } else if (!models.length && current.provider === id) {
    const next = Object.keys(current.configuredProviders).find(key => current.configuredProviders[key])
    preferences.save({ provider: next as typeof current.provider || official })
  }
  configure()
  window?.webContents.send('settings:changed', preferences.publicSettings())
}

function receive(message: Reply) {
  if (message.kind === 'context-window') {
    let updated = false
    if (isPlan(message.provider)) {
      const service = subscriptions.service(message.provider)
      void Promise.resolve(service?.recordContextWindow?.(message.model, message.size)).then(changed => {
        if (changed && service === subscriptions.service(message.provider)) {
          configure()
          window?.webContents.send('settings:changed', preferences.publicSettings())
        }
      }).catch(() => {})
      return
    } else if (isPluginProviderId(message.provider)) {
      const harnessId = harnessIdOf(message.provider)
      if (harnessId) updated = integrations.recordHarnessContextWindow(harnessId, message.model, message.size)
    }
    if (updated) {
      configure()
      window?.webContents.send('settings:changed', preferences.publicSettings())
    }
    return
  }
  if (message.kind === 'access') {
    const child = worker
    const service = subscriptions.service(message.provider)
    void (service?.access?.(message.client, message.model) ?? Promise.resolve(undefined)).catch(() => undefined).then(token => {
      if (child !== worker) return
      post({ kind: 'access', id: message.id, token: service === subscriptions.service(message.provider) ? token : undefined })
      if (!token) {
        configure()
        window?.webContents.send('settings:changed', preferences.publicSettings())
      }
    })
    return
  }
  if (message.kind === 'extensions-invalid') {
    notify('Cete', t("Invalid extensions.json. Extensions disabled."))
    return
  }
  if (message.kind === 'browse-cancel') return reader?.cancel(message.id)
  if (message.kind === 'browse') {
    if (quitting) return
    const source = worker
    reader ??= createReader()
    void reader.read(message.id, message.url).then(
      text => source === worker && post({ kind: 'page', id: message.id, text }),
      () => source === worker && post({ kind: 'page', id: message.id }),
    )
    return
  }
  if (message.kind === 'overview') return panels?.update(message.summary)
  if (message.kind === 'activity') return void checkActivity(message.busy)
  if (message.kind === 'ready' || message.kind === 'startup-failure') return
  if (message.kind === 'snapshot-failed') {
    recordFailure(app.getPath('userData'), 'backup')
    notify('Cete', t("Automatic backup failed. Check data and free space."))
    return
  }
  if (message.kind === 'notify') {
    if (preferences.publicSettings().notifications && !window?.isFocused()) notify('Cete', t("The reply is ready"))
    return
  }
  if (message.kind === 'attention') {
    // The workbench shows the request. Only call the user back when they cannot see it.
    if (!window || quitting || window.isFocused()) return
    if (!window.isVisible()) setTrayIcon(true)
    window.flashFrame(true)
    window.once('focus', () => window?.flashFrame(false))
    if (!preferences.publicSettings().notifications) return
    const file = message.path?.split(/[\\/]/).pop()
    const { botId: id, name, canManageBots } = message
    notify(t("{name} needs your approval", { name: botNameFor(appearance.language, id, name, { id, canManageBots }) }), file)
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
  if (url.host === 'views') {
    const id = /^\/([a-z][a-z0-9_]{0,31})$/.exec(url.pathname)?.[1]
    const pkg = id && channel.view(id)
    return pkg && (pkg.manifest.mode === 'view' || subscriptions.service(pkg.manifest.id)) && pkg.manifest.views?.length && request.method === 'GET' && !url.search
      ? viewDocument(pkg.view) : new Response(null, { status: 404 })
  }
  if (url.host !== 'app' || (request.headers.get('origin') && request.headers.get('origin') !== origin)) {
    return new Response(null, { status: 403 })
  }
  const assets: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/licenses.txt': ['licenses.txt', 'text/plain; charset=utf-8'],
    '/guide.md': ['guide.md', 'text/plain; charset=utf-8'],
    '/guide.en.md': ['guide.en.md', 'text/plain; charset=utf-8'],
    '/icon.png': ['icon.png', 'image/png'],
    '/renderer.js': ['renderer.js', 'application/javascript'],
    '/diagram.js': ['diagram.js', 'application/javascript'],
  }
  const asset = assets[url.pathname]
  if (asset) return new Response(readFileSync(join(__dirname, asset[0])), { headers: { 'content-type': asset[1] } })
  if (!url.pathname.startsWith(CETE_API_PREFIX)) return new Response(null, { status: 404 })
  if (!worker) return new Response(null, { status: 503 })
  const source = worker
  const body = request.method === 'POST' ? new Uint8Array(await request.arrayBuffer()) : undefined
  if (source !== worker) return new Response(null, { status: 503 })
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

/** Helper processes start from files outside the archive. */
const helper = (name: string) => join(app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : __dirname, name)
// On macOS the terminal library looks for its own helper next to the archive, so it has to start inside it.
const terminals = new Terminals(process.platform === 'darwin' ? join(__dirname, 'terminal.cjs') : helper('terminal.cjs'), async (target, session) => {
  const query = new URLSearchParams({ target, tab: 'folder', ...(session && { session }) })
  const response = await handle(new Request(origin + inspectorPath + '?' + query))
  return response.ok ? (await response.json() as { folder?: string }).folder : undefined
}, (channel, id, value) => { if (window && !window.isDestroyed()) window.webContents.send(channel, id, value) })

const plans = () => connectedPlans(subscriptions.states(), process.platform === 'win32')

function setTray(enabled: boolean) {
  if (!enabled) {
    panels?.dispose()
    panels = undefined
    tray?.destroy()
    tray = undefined
    return
  }
  if (tray) return
  tray = new Tray(trayIcon(false))
  panels = attachTray(tray, {
    appearance: () => appearance,
    plans,
    refresh() {
      post({ kind: 'overview' })
      for (const source of plans()) void subscriptions.limits(source)?.then(rows => panels?.limits(source, rows))
    },
    open: settings => settings ? run('settings') : show(),
  })
  if (process.platform !== 'win32') tray.setToolTip('Cete')
  tray.on('click', show)
  refreshTrayMenu()
}

/** Windows picks a sharp size from the icon file. macOS recolors a black template for its menu bar. */
const trayIcon = (waiting: boolean) => join(__dirname, mac ? 'trayTemplate.png'
  : (waiting ? 'icon-waiting' : 'icon') + (process.platform === 'win32' ? '.ico' : '.png'))
/** Marks the icon while an agent waits for approval and there is no window to say so. */
function setTrayIcon(waiting: boolean) {
  if (mac) tray?.setTitle(waiting ? '•' : '')
  else tray?.setImage(trayIcon(waiting))
}

function refreshTrayMenu() {
  panels?.setMenu(Menu.buildFromTemplate(trayMenu(t, preferences.publicSettings().startAtLogin, {
    open: show, run, login: startAtLogin => { saveSettings({ startAtLogin }) },
  })))
}

/** Menus outside the window. Test profiles leave the taskbar of the computer alone. */
function refreshSystemMenus() {
  refreshTrayMenu()
  setMenuBar(t, run)
  if (!developmentProfile) setLaunchTasks(t, run)
}

function saveSettings(patch: SettingsPatch) {
  const result = preferences.save(patch)
  configure()
  // Tests only show an icon while they look at it.
  if (unseen && typeof patch.closeToTray === 'boolean') setTray(patch.closeToTray)
  if (typeof patch.startAtLogin === 'boolean' && !unseen) openAtLogin(result.startAtLogin, true)
  refreshTrayMenu()
  window?.webContents.send('settings:changed', result)
  return result
}

function registerSettings(backups: BackupManager) {
  const trusted = (event: IpcMainInvokeEvent) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== origin + '/') throw Error('Invalid source')
  }
  ipcMain.handle('question:shown', (event, id: number) => { trusted(event); return questions.shown(id) })
  ipcMain.handle('question:answer', (event, id: number, yes: boolean) => { trusted(event); questions.answer(id, yes) })
  ipcMain.handle('desktop:version', event => { trusted(event); return app.getVersion() })
  ipcMain.handle('desktop:feedback', event => { trusted(event); return shell.openExternal(feedbackUrl(app.getVersion())) })
  ipcMain.handle('desktop:check', async event => {
    trusted(event)
    const version = app.getVersion()
    try { return { version, ...await checkRelease(version) } }
    catch { return { version, failed: true } }
  })
  ipcMain.handle('desktop:capture', async event => {
    trusted(event)
    if (!event.sender.isFocused()) throw Error('Inactive window')
    return (await event.sender.capturePage()).toDataURL()
  })
  ipcMain.handle('appearance:set', (event, value: DesktopAppearance) => {
    trusted(event)
    const { language, theme } = value
    if ((language !== 'zh' && language !== 'en') || !['light', 'dark', 'system'].includes(theme)) return
    const switched = language !== appearance.language
    appearance = { language, theme, palette: isThemeName(value.palette) ? value.palette : defaultTheme }
    if (switched) configure()
    const { languageOverride } = value
    if ((languageOverride === null || languageOverride === 'zh' || languageOverride === 'en') &&
        (languageOverride ?? undefined) !== (memory.value.languageOverride ?? undefined)) memory.save({ languageOverride })
    nativeTheme.themeSource = theme
    syncWindowChrome()
    if (switched) refreshSystemMenus()
    panels?.hide()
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
  integrations = new ExtensionRegistry(app.getPath('userData'), {
    choose: async program => {
      const choice = await dialog.showOpenDialog(window!, { properties: [program ? 'openFile' : 'openDirectory'] })
      return choice.canceled ? undefined : choice.filePaths[0]
    },
    share: async plugin => {
      const choice = await dialog.showSaveDialog(window!, { defaultPath: 'manifest.json' })
      if (!choice.canceled && choice.filePath) await writeFile(choice.filePath, JSON.stringify(plugin, null, 2), { mode: 0o600 })
    },
    seal: value => encryptKey(value).encryptedKey,
    open: value => safeStorage.decryptString(Buffer.from(value, 'base64')),
    update: servers => post({ kind: 'extensions', servers }),
    updateHarnesses: harnesses => {
      post({ kind: 'harnesses', harnesses })
      const current = preferences.publicSettings()
      if (isPluginProviderId(current.provider) && !current.configuredProviders[current.provider]) {
        const next = Object.keys(current.configuredProviders).find(id => current.configuredProviders[id])
        preferences.save({ provider: next as typeof current.provider || official })
      }
      configure()
      window?.webContents.send('settings:changed', preferences.publicSettings())
    },
  })
  preferences.pluginHarnesses = () => integrations.harnessStates()
  ipcMain.handle('extensions:manage', (event, input) => { trusted(event); return integrations.manage(input) })
  ipcMain.handle('settings:views', async (event, change) => {
    trusted(event)
    if (change !== undefined) {
      if (typeof change?.install !== 'boolean' || !channel.views().some(item => item.manifest.id === change.id)) throw Error('Unavailable view')
      if (change.install) await channel.install(change.id)
      else if (channel.view(change.id)?.manifest.mode === 'view') channel.uninstall(change.id)
    }
    return channel.views()
  })
  ipcMain.handle('settings:catalog', async event => {
    trusted(event)
    await channel.refresh()
    preferences.discoverProfiles()
    window?.webContents.send('settings:changed', { ...preferences.publicSettings(), planCatalog: planList() })
    return planList()
  })
  ipcMain.handle('settings:plan', async (event, id, action) => {
    trusted(event)
    if (!isPlan(id) || !action) return 'failed'
    const { kind, client } = action
    if (kind === 'install' || kind === 'uninstall') {
      try {
        await subscriptions.setInstalled(id, kind === 'install')
        syncPlans()
        followPlan(id, false)
        return 'ok'
      } catch { return 'failed' }
    }
    const refresh = kind === 'select' && client === subscriptions.service(id)?.status().active
    if (kind === 'logout' && typeof client === 'string') post({ kind: 'plan-session', provider: id, client, action: 'logout' })
    const result = await subscriptions.manage(id, action)
    if (refresh && result === 'ok') post({ kind: 'plan-session', provider: id, client, action: 'refresh' })
    followPlan(id, result === 'ok')
    return result
  })
  ipcMain.handle('settings:get', event => { trusted(event); return { ...preferences.publicSettings(), planCatalog: planList() } })
  ipcMain.handle('settings:save', (event, patch: SettingsPatch) => {
    trusted(event)
    return saveSettings(patch)
  })
  const only = <T extends unknown[]>(run: (...input: T) => void) => (event: IpcMainEvent, ...input: T) => {
    if (window && event.senderFrame === window.webContents.mainFrame) run(...input)
  }
  ipcMain.handle('terminal:open', (event, input: TerminalOpen) => { trusted(event); return terminals.attach(input) })
  ipcMain.on('terminal:write', only((id: string, data: string) => terminals.write(id, data)))
  ipcMain.on('terminal:resize', only((id: string, cols: number, rows: number) => terminals.resize(id, cols, rows)))
  ipcMain.on('terminal:close', only((id: string) => terminals.close(id)))
  ipcMain.handle('window:pending', event => {
    trusted(event)
    const command = pending
    pending = undefined
    return command
  })
  ipcMain.handle('data:usage', event => { trusted(event); return measureProfile(app.getPath('userData')) })
  ipcMain.handle('data:open', async event => {
    trusted(event)
    const problem = await shell.openPath(join(app.getPath('userData'), 'data'))
    if (problem) throw Error('Folder unavailable')
  })
  ipcMain.handle('session:export', async (event, format: string, content: string) => {
    trusted(event)
    if (!['md', 'json'].includes(format) || typeof content !== 'string') throw Error('Invalid export')
    const selected = await dialog.showSaveDialog(window!, {
      defaultPath: 'Cete-' + new Date().toISOString().slice(0, 10) + '.' + format,
      filters: [{ name: format === 'md' ? 'Markdown' : 'JSON', extensions: [format] }],
    })
    if (selected.canceled || !selected.filePath) return false
    await writeFile(selected.filePath, content, { mode: 0o600 })
    return true
  })
  ipcMain.handle('workspace:choose', async event => {
    trusted(event)
    const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? undefined : result.filePaths[0]
  })
  ipcMain.handle('settings:plan-usage', (event, source: unknown) => {
    trusted(event)
    return subscriptions.limits(source)
  })
  ipcMain.handle('settings:deepseek-balance', event => {
    trusted(event)
    return queryDeepSeekBalance(preferences)
  })
  ipcMain.handle('settings:test', async (event, input?: TestConnectionInput) => {
    trusted(event)
    try {
      const current = preferences.publicSettings()
      if (input && typeof input === 'object') {
        const isTestingNewCustom = input.provider === undefined && typeof input.baseUrl === 'string'
        const targetId = input.provider ?? current.provider
        if (!isTestingNewCustom && (isPlan(targetId) || isPluginProviderId(targetId))) return { status: 'failed' }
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
        return await checkConnection(key, model, testId, customUrl, protocol)
      }
      const info = resolveProviderInfo(current.provider, current.customProviders)
      return await checkConnection(preferences.credential(), current.model, current.provider, info?.isCustom ? info.url : undefined, info?.protocol)
    } catch (error) {
      return { status: error instanceof Error && error.cause === 'rejected' ? 'rejected' as const : 'failed' as const }
    }
  })
}

const budget = new RestartBudget()
let recovering = false
let failureURL = ''
let failureKind: Failure
/** What the user is being asked to confirm on the recovery page. */
let confirmed: (() => void) | undefined

async function recover(action: string) {
  if (!window || recovering || worker || window.webContents.getURL() !== failureURL) return
  recovering = true
  const profile = app.getPath('userData')
  try {
    if (action === 'logs') {
      await shell.openPath(logFolder(profile))
      return
    }
    if (action === 'report') {
      const selected = await dialog.showSaveDialog(window, { defaultPath: 'cete-diagnostics-' + Date.now() + '.json' })
      if (selected.filePath) exportReport(profile, selected.filePath, app.getVersion())
      return
    }
    if (action === 'restore') {
      const selected = await dialog.showOpenDialog(window, {
        defaultPath: join(profile, 'recovery'), properties: ['openFile'], filters: [{ name: 'Cete', extensions: ['json'] }],
      })
      if (!selected.filePaths[0]) return
      const backups = new BackupManager(profile)
      const preview = backups.preview('restore', selected.filePaths[0])
      showRecovery({
        title: t("Restore this backup?"), confirm: t("Restore and restart"),
        text: t("Current data will be replaced. The previous folder will be kept. Sessions: {sessions}. Messages: {messages}. Background tasks will not run again. Agents will be read-only and use the default model and workspace. Attachments will not be restored.", {
          sessions: preview.sessions.toLocaleString(appearance.language),
          messages: preview.messages.toLocaleString(appearance.language),
        }),
      })
      confirmed = () => backups.queue(preview.token)
      return
    } else if (action === 'settings') {
      showRecovery({
        title: t("Reset settings?"), confirm: t("Reset and restart"),
        text: t("Model connections and preferences return to their defaults. The old settings file will be kept."),
      })
      confirmed = () => renameSync(join(profile, 'settings.json'), join(profile, 'settings-' + Date.now() + '.bak'))
      return
    } else if (action === 'cancel') return showRecovery()
    else if (action === 'confirm' && confirmed) confirmed()
    else if (action !== 'restart') return
    app.relaunch()
    app.quit()
  } catch {
    recordFailure(profile, 'restore')
    showRecovery({ text: t("Operation failed. Check the file and permissions.") })
  } finally { recovering = false }
}

function interceptNavigation(target: BrowserWindow) {
  target.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    if (failureURL && target === window && url.startsWith(origin + '/recovery/')) {
      void recover(url.slice((origin + '/recovery/').length))
    }
  })
}

function showFailure(kind: Failure) {
  recordFailure(app.getPath('userData'), kind)
  setTray(false)
  if (!window || window.isDestroyed()) {
    window = new BrowserWindow({ width: 560, height: 360, title: 'Cete', icon, ...unseenOptions, webPreferences: { sandbox: true } })
    interceptNavigation(window)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.on('closed', () => app.quit())
  }
  failureKind = kind
  showRecovery()
  window.show()
}

function showRecovery(notice?: RecoveryNotice) {
  confirmed = undefined
  failureURL = 'data:text/html;charset=utf-8,' + encodeURIComponent(recoveryPage(failureKind, appearance.language, notice))
  void window?.loadURL(failureURL)
}

function launchWorker() {
  if (quitting || exitPending || !window || worker) return
  let child: UtilityProcess
  try {
    child = utilityProcess.fork(helper('worker.cjs'), [], { serviceName: 'Cete Workspace', stdio: 'pipe' })
  } catch { showFailure('start'); return }
  worker = child
  let failure: Failure | undefined
  let ready = false
  const timeout = setTimeout(() => { failure = 'start'; child.kill() }, 30_000)
  child.stdout?.resume()
  child.stderr?.resume()
  child.on('message', (message: Reply) => {
    if (worker !== child || failure) return
    if (message.kind === 'startup-failure') { failure = message.reason; return }
    if (message.kind === 'ready') {
      clearTimeout(timeout)
      ready = true
      if (window && !quitting) void window.loadURL(origin + '/').catch(() => {
        if (worker === child && !quitting) { failure = 'view'; child.kill() }
      })
      return
    }
    receive(message)
  })
  child.once('exit', code => {
    clearTimeout(timeout)
    if (child !== worker) return
    worker = undefined
    reader?.dispose()
    reader = undefined
    for (const id of streams.keys()) fail(id)
    if (quitting || exitPending || !window) { app.quit(); return }
    if (failure) { showFailure(failure); return }
    recordFailure(app.getPath('userData'), 'worker', code)
    const delay = budget.next()
    if (delay === undefined) showFailure(ready ? 'worker' : 'start')
    else setTimeout(launchWorker, delay)
  })
  try {
    syncPlans()
    configure()
    post({ kind: 'extensions', servers: integrations.active() })
    post({ kind: 'harnesses', harnesses: integrations.activeHarnesses() })
  } catch { failure = 'start'; child.kill() }
}

async function start() {
  // Read the explicit choice before starting the workbench. Recovery may be the only page that opens.
  memory = new WindowMemory(app.getPath('userData'))
  const { languageOverride } = memory.value
  appearance.language = languageOverride === 'en' || languageOverride === 'zh' ? languageOverride : languageOf(app.getLocale())
  channel = new PlanChannel(app.getPath('userData'), readFileSync(join(__dirname, 'publisher.pem'), 'utf8'))
  try { preferences = new Preferences(app.getPath('userData'), environmentKey, id => !!channel.get(id)) }
  catch { showFailure('settings'); return }
  subscriptions = new PlanServices(app.getPath('userData'), {
    seal: value => encryptKey(value).encryptedKey,
    decrypt: value => safeStorage.decryptString(Buffer.from(value, 'base64')),
    open: url => shell.openExternal(url),
    development: !!developmentProfile,
    name: developmentProfile ? 'Cete Dev' : 'Cete',
  }, channel, helper('plugin.cjs'))
  await subscriptions.restore()
  app.once('will-quit', () => subscriptions.close())
  preferences.planStates = () => subscriptions.states()
  protocol.handle('cete', handle)
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  const backups = new BackupManager(app.getPath('userData'))
  const applied = backups.applyPending()
  if (applied === 'restore' || applied === 'import') {
    // Drafts reference stable bot IDs that may be reused in the new profile.
    await session.defaultSession.clearStorageData({ storages: ['localstorage', 'indexdb'] })
  }
  registerSettings(backups)
  refreshSystemMenus()
  const settings = preferences.publicSettings()
  if (settings.startAtLogin && !unseen) openAtLogin(true, false)
  claimShortcut(!!developmentProfile)
  const main = screen.getPrimaryDisplay()
  const { maximized, ...bounds } = placeWindow(memory.value,
    [main, ...screen.getAllDisplays().filter(display => display.id !== main.id)].map(display => display.workArea))
  maximizeFirst = maximized
  window = new BrowserWindow({
    ...bounds, minWidth: minimum.width, minHeight: minimum.height, backgroundColor: themes[defaultTheme].colors.canvas[nativeTheme.shouldUseDarkColors ? 1 : 0],
    title: 'Cete', icon, show: false,
    ...unseenOptions,
    ...(mac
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
      nodeIntegration: false, webSecurity: true,
      // Pages in the side panel. guardPages decides what may be shown there.
      webviewTag: true },
  })
  guardPages(window, t)
  window.webContents.on('will-frame-navigate', event => {
    if (event.initiator?.url.startsWith('cete://views/') ||
        event.url.startsWith('cete://views/') && (event.isMainFrame || event.initiator !== window?.webContents.mainFrame)) {
      event.preventDefault()
    }
  })
  nativeTheme.on('updated', syncWindowChrome)
  interceptNavigation(window)
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void openLink(url)
    return { action: 'deny' }
  })
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) questions.lost()
  })
  window.webContents.on('render-process-gone', () => questions.lost())
  window.webContents.on('context-menu', (_event, params) => {
    const items = window ? textMenu(window.webContents, params, t) : []
    if (items.length) Menu.buildFromTemplate(items).popup({ window })
  })
  const remember = () => {
    if (!window || window.isDestroyed() || window.isMinimized() || window.isFullScreen() || !window.isVisible()) return
    memory.save({ ...window.getNormalBounds(), maximized: window.isMaximized() })
  }
  let settle: NodeJS.Timeout | undefined
  const moved = () => { clearTimeout(settle); settle = setTimeout(remember, 400) }
  window.on('resize', moved)
  window.on('move', moved)
  window.on('maximize', remember)
  window.on('unmaximize', moved)
  // Quitting from the tray or menu can bypass the normal close handler before the resize timer fires.
  app.on('before-quit', remember)
  pending = commandFrom(process.argv)
  const quiet = !pending && (process.argv.includes(hiddenArgument) || (mac && app.getLoginItemSettings().wasOpenedAtLogin))
  window.once('ready-to-show', () => {
    if (unseen) window?.showInactive()
    // Some Linux desktops have no tray, so the window stays on the taskbar there.
    else if (quiet) { if (process.platform === 'linux') window?.minimize() }
    else show()
  })
  window.on('focus', () => {
    if (quitting || unseen) return
    for (const [id, service] of subscriptions.entries()) {
      void service.verifyActive?.().then(result => {
        if (result === 'revoked' && !quitting && service === subscriptions.service(id)) followPlan(id, false)
      }).catch(() => undefined)
    }
  })
  window.on('close', event => {
    if (!worker || quitting) return
    event.preventDefault()
    remember()
    if (mac || (tray && preferences.publicSettings().closeToTray)) closeWindow()
    else app.quit()
  })
  window.on('closed', () => { window = undefined; app.quit() })
  if (!unseen) setTray(true)
  launchWorker()
  for (const [id, service] of subscriptions.entries()) {
    void service.refreshModels().then(changed => {
      if (changed && !quitting && service === subscriptions.service(id)) followPlan(id, true)
    }).catch(() => undefined)
  }
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', (_event, argv) => {
    const command = commandFrom(argv)
    if (command) run(command)
    else if (!argv.includes(hiddenArgument)) show()
  })
  app.on('activate', show)
  app.on('before-quit', event => {
    if (!worker) return
    event.preventDefault()
    if (quitting) return
    // The question may be waiting in a window that has since been hidden.
    if (exitPending) return show()
    exitPending = true
    checkTimeout = setTimeout(() => { void checkActivity(true) }, 2500)
    post({ kind: 'check-exit' })
  })
  void app.whenReady().then(start).catch(() => {
    showFailure('start')
  })
} else app.quit()
