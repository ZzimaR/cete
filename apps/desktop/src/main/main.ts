import {
  app, safeStorage, BrowserWindow, nativeTheme, dialog, ipcMain, Menu, Notification, protocol, session, shell, Tray, utilityProcess,
  type IpcMainInvokeEvent, type UtilityProcess,
} from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { exportReport, logFolder, recordFailure, recoveryPage, RestartBudget, type RecoveryNotice } from './recovery.ts'
import { readFileSync, renameSync } from 'node:fs'
import { BackupManager } from './backup.ts'
import { createReader } from './browser.ts'
import { Questions } from './questions.ts'
import { attachPeek } from './tray.ts'
import { ExtensionRegistry } from '../extensions/registry.ts'
import { feedbackUrl, checkRelease } from './releases.ts'
import { ChatGPTAccounts } from './chatgpt.ts'
import { Preferences, encryptKey } from './settings.ts'
import { checkConnection } from '../runtime/providers.ts'
import type { Command, Failure, Reply, TrayAppearance } from '../transport.ts'
import { defaultTheme, isThemeName, themes } from '@cete/workbench/themes'
import type { DesktopAppearance, SettingsPatch, TestConnectionInput } from '@cete/contracts/desktop.ts'
import { languageOf } from '@cete/contracts/language.ts'
import { CETE_API_PREFIX } from '@cete/contracts/route.ts'
import { official, isBuiltInProvider, isCustomProviderId, normalizeProviderBaseUrl, resolveProviderInfo } from '@cete/contracts/providers.ts'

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
let appearance: TrayAppearance = { language: 'zh', theme: 'system', palette: defaultTheme }
let peek: ReturnType<typeof attachPeek> | undefined
let preferences: Preferences
let accounts: ChatGPTAccounts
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

const questions = new Questions(question => window!.webContents.send('question:ask', question), async question => {
  if (!window || window.isDestroyed()) return question.kind === 'quit'
  const { response } = await dialog.showMessageBox(window, {
    type: 'question', cancelId: 0, defaultId: 0, noLink: true,
    ...(question.kind === 'quit' ? {
      message: text('仍有任务正在运行，退出会中断它们。', 'Agents are still working. Quitting will interrupt them.'),
      buttons: [text('继续运行', 'Keep running'), text('退出 Cete', 'Quit Cete')],
    } : {
      message: text('在浏览器中打开这个链接？', 'Open this link in your browser?'), detail: question.url,
      buttons: [text('取消', 'Cancel'), text('打开', 'Open')],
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

function receive(message: Reply) {
  if (message.kind === 'access') {
    const child = worker
    void accounts.access(message.client, message.model).catch(() => undefined).then(token => {
      if (child !== worker) return
      post({ kind: 'access', id: message.id, token })
      if (!token) {
        configure()
        window?.webContents.send('settings:changed', preferences.publicSettings())
      }
    })
    return
  }
  if (message.kind === 'extensions-invalid') {
    notify('Cete', text('extensions.json 配置无效，已停用扩展。', 'Invalid extensions.json. Extensions disabled.'))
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
  if (message.kind === 'overview') return peek?.update(appearance, message.summary)
  if (message.kind === 'activity') return void checkActivity(message.busy)
  if (message.kind === 'ready' || message.kind === 'startup-failure') return
  if (message.kind === 'snapshot-failed') {
    recordFailure(app.getPath('userData'), 'backup')
    notify('Cete', text('自动备份失败，请检查数据和可用空间。', 'Automatic backup failed. Check data and free space.'))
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
    if (!preferences.publicSettings().notifications) return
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
  })
  ipcMain.handle('extensions:manage', (event, input) => { trusted(event); return integrations.manage(input) })
  ipcMain.handle('settings:chatgpt', async (event, action) => {
    trusted(event)
    try {
      const result = await accounts.manage(action)
      const current = preferences.publicSettings()
      const models = current.enabledModels.chatgpt ?? []
      if (models.length && result === 'ok') {
        preferences.save({ updateProvider: { id: 'chatgpt', models, enabled: models } })
      } else if (!models.length && current.provider === 'chatgpt') {
        const next = Object.keys(current.configuredProviders).find(id => current.configuredProviders[id])
        preferences.save({ provider: next as typeof current.provider || official })
      }
      return result
    } catch { return 'error' }
    finally {
      configure()
      window?.webContents.send('settings:changed', preferences.publicSettings())
    }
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
  ipcMain.handle('settings:test', async (event, input?: TestConnectionInput) => {
    trusted(event)
    try {
      const current = preferences.publicSettings()
      if (input && typeof input === 'object') {
        const isTestingNewCustom = input.provider === undefined && typeof input.baseUrl === 'string'
        const targetId = input.provider ?? current.provider
        if (!isTestingNewCustom && targetId === 'chatgpt') return { status: 'failed' }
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
        title: text('恢复这份备份？', 'Restore this backup?'), confirm: text('恢复并重启', 'Restore and restart'),
        text: text('当前资料会被替换，原目录将保留。', 'Current data will be replaced. The previous folder will be kept.') + ' ' + text(`${preview.sessions} 个会话，${preview.messages} 条消息。不会重放后台任务。智能体将设为只读，模型和工作目录恢复默认，附件不会恢复。`,
          `${preview.sessions} sessions, ${preview.messages} messages. No task replay. Agents will be read-only with the default model and folder. Attachments are not restored.`),
      })
      confirmed = () => backups.queue(preview.token)
      return
    } else if (action === 'settings') {
      showRecovery({
        title: text('重置设置？', 'Reset settings?'), confirm: text('重置并重启', 'Reset and restart'),
        text: text('模型连接和偏好设置会恢复默认，原设置文件将保留。', 'Model connections and preferences return to their defaults. The old settings file will be kept.'),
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
    showRecovery({ text: text('操作未完成，请检查文件和权限。', 'Operation failed. Check the file and permissions.') })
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
    window = new BrowserWindow({ width: 560, height: 360, title: 'Cete', icon, webPreferences: { sandbox: true } })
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
  failureURL = 'data:text/html;charset=utf-8,' + encodeURIComponent(recoveryPage(failureKind, appearance.language === 'en', notice))
  void window?.loadURL(failureURL)
}

function launchWorker() {
  if (quitting || exitPending || !window || worker) return
  const workerRoot = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : __dirname
  let child: UtilityProcess
  try {
    child = utilityProcess.fork(join(workerRoot, 'worker.cjs'), [], { serviceName: 'Cete Workspace', stdio: 'pipe' })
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
  try { configure(); post({ kind: 'extensions', servers: integrations.active() }) } catch { failure = 'start'; child.kill() }
}

async function start() {
  // The window reports a chosen language once it loads. Until then follow the computer.
  appearance.language = languageOf(app.getLocale())
  try { preferences = new Preferences(app.getPath('userData'), environmentKey) }
  catch { showFailure('settings'); return }
  accounts = new ChatGPTAccounts(join(app.getPath('userData'), 'chatgpt.enc'), {
    seal: value => encryptKey(value).encryptedKey,
    decrypt: value => safeStorage.decryptString(Buffer.from(value, 'base64')),
    open: url => shell.openExternal(url),
  })
  preferences.chatGPT = () => accounts.status()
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
  interceptNavigation(window)
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void openLink(url)
    return { action: 'deny' }
  })
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) questions.lost()
  })
  window.webContents.on('render-process-gone', () => questions.lost())
  window.once('ready-to-show', () => window?.show())
  window.on('close', event => {
    if (!worker || quitting) return
    event.preventDefault()
    if (tray) window?.hide()
    else app.quit()
  })
  window.on('closed', () => { window = undefined; app.quit() })
  setTray(preferences.publicSettings().closeToTray)
  launchWorker()
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', show)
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
