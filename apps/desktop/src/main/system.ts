import { app, clipboard, Menu, shell, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, watch, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { WindowCommand } from '@cete/contracts/desktop.ts'
import { autostartEntry, commandArguments, hiddenArgument } from './launch.ts'

export type Translate = (key: string) => string
type Run = (command: WindowCommand) => void

/** The program and arguments that open this copy of Cete again. */
const program = () => process.env.APPIMAGE || process.execPath
const own = () => app.isPackaged ? [] : [app.getAppPath()]
const quoted = (values: string[]) => values.map(value => /\s/.test(value) ? `"${value}"` : value).join(' ')

/**
 * Registers or removes the launch at sign-in. Repeated at every start, because a portable copy may have moved.
 * An entry the user switched off in Task Manager stays off until they use Cete's own switch.
 */
export function openAtLogin(enabled: boolean, asked: boolean) {
  const args = [...own(), hiddenArgument]
  if (process.platform === 'linux') {
    const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart', 'cete.desktop')
    if (!enabled) return rmSync(file, { force: true })
    mkdirSync(dirname(file), { recursive: true })
    return writeFileSync(file, autostartEntry([program(), ...args]))
  }
  if (process.platform === 'darwin') return app.setLoginItemSettings({ openAtLogin: enabled })
  const off = !asked && app.getLoginItemSettings({ args }).launchItems?.some(item => item.name === 'org.cete.desktop' && !item.enabled)
  // Earlier versions registered without the argument that keeps the window closed.
  app.setLoginItemSettings({ openAtLogin: enabled, args, enabled: !off })
}

/** The per-user installer owns the Start menu entry, even when a portable copy is running. */
function installedShortcutTarget() {
  const registry = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
  try {
    const entry = execFileSync(registry, ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\org.cete.desktop_is1',
      '/v', 'InstallLocation'], { encoding: 'utf8', windowsHide: true, timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] })
    const folder = /^[\t ]*InstallLocation[\t ]+REG_SZ[\t ]+([^\r\n]+)$/im.exec(entry)?.[1]?.trim()
    if (!folder || !isAbsolute(folder)) return
    const target = join(folder, 'Cete.exe')
    if (existsSync(target)) return target
  } catch { /* A portable copy may have no installer registration. */ }
}

/** Repair a relocated portable shortcut or point it back to the registered installation. */
export function claimShortcut(temporaryProfile: boolean) {
  if (process.platform !== 'win32' || !app.isPackaged) return
  // A temporary profile can start without a Windows roaming profile or Start menu.
  let link: string
  try { link = join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs/Cete.lnk') }
  catch { return }
  const target = installedShortcutTarget() ?? process.execPath
  const portable = target.toLowerCase() !== process.execPath.toLowerCase()
  const repair = (onlyThisCopy: boolean) => {
    try {
      const current = shell.readShortcutLink(link)
      if (current.appUserModelId !== 'org.cete.desktop' || current.target.toLowerCase() === target.toLowerCase()) return
      if (onlyThisCopy && current.target.toLowerCase() !== process.execPath.toLowerCase()) return
      if (existsSync(target)) shell.writeShortcutLink(link, 'update', { target, cwd: dirname(target), icon: target, iconIndex: 0 })
    } catch { /* Missing or being replaced. */ }
  }
  if (!temporaryProfile) repair(false)
  if (!portable) return
  // Even Notification.isSupported() can asynchronously replace the link on Windows.
  // Only undo a change to this executable. Leave other targets and deleted links alone.
  try {
    const watcher = watch(dirname(link), { persistent: false }, (_, name) => {
      if (name?.toLowerCase() === 'cete.lnk') repair(true)
    })
    watcher.on('error', () => watcher.close())
    app.once('will-quit', () => { watcher.close(); repair(true) })
  } catch { /* Start menu unavailable. */ }
}

/** The tasks on a right click of the taskbar or Dock icon. */
export function setLaunchTasks(t: Translate, run: Run) {
  const tasks: [WindowCommand, string][] = [['new', t("New session")], ['settings', t("Settings")]]
  if (process.platform === 'win32') {
    app.setUserTasks(tasks.map(([command, title]) => ({
      title, description: title, program: process.execPath, arguments: quoted([...own(), commandArguments[command]]),
      iconPath: process.execPath, iconIndex: 0,
    })))
  } else if (process.platform === 'darwin') {
    app.dock?.setMenu(Menu.buildFromTemplate(tasks.map(([command, label]) => ({ label, click: () => run(command) }))))
  }
}

/** Only macOS shows a menu bar. Without these entries its editing and window shortcuts would do nothing. */
export function setMenuBar(t: Translate, run: Run) {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Cete', submenu: [
      { role: 'about', label: t("About Cete") },
      { type: 'separator' },
      { label: t("Settings…"), accelerator: 'Cmd+,', click: () => run('settings') },
      { type: 'separator' },
      { role: 'hide', label: t("Hide Cete") },
      { role: 'hideOthers', label: t("Hide Others") },
      { role: 'unhide', label: t("Show All") },
      { type: 'separator' },
      { role: 'quit', label: t("Quit Cete") },
    ] },
    { label: t("File"), submenu: [
      { label: t("New session"), accelerator: 'Cmd+N', click: () => run('new') },
      { role: 'close', label: t("Close Window") },
    ] },
    { label: t("Edit"), role: 'editMenu', submenu: [
      { role: 'undo', label: t("Undo") },
      { role: 'redo', label: t("Redo") },
      { type: 'separator' },
      { role: 'cut', label: t("Cut") },
      { role: 'copy', label: t("Copy") },
      { role: 'paste', label: t("Paste") },
      { role: 'selectAll', label: t("Select All") },
    ] },
    { label: t("Window"), role: 'windowMenu', submenu: [
      { role: 'minimize', label: t("Minimize") },
      { role: 'zoom', label: t("Zoom") },
      { role: 'togglefullscreen', label: t("Toggle Full Screen") },
      { type: 'separator' },
      { role: 'front', label: t("Bring All to Front") },
    ] },
  ]))
}

/** A right click on text offers what the system offers everywhere else. */
export function textMenu(page: WebContents, params: ContextMenuParams, t: Translate): MenuItemConstructorOptions[] {
  const { editFlags: can, isEditable } = params
  const items: MenuItemConstructorOptions[] = []
  if (isEditable) {
    for (const word of params.dictionarySuggestions.slice(0, 3)) {
      items.push({ label: word, click: () => page.replaceMisspelling(word) })
    }
    if (items.length) items.push({ type: 'separator' })
    items.push({ role: 'cut', label: t("Cut"), enabled: can.canCut })
  }
  if (isEditable || params.selectionText.trim()) items.push({ role: 'copy', label: t("Copy"), enabled: can.canCopy })
  if (isEditable) {
    items.push({ role: 'paste', label: t("Paste"), enabled: can.canPaste },
      { role: 'selectAll', label: t("Select All"), enabled: can.canSelectAll })
  }
  if (/^https?:/i.test(params.linkURL)) {
    items.push({ label: t("Copy Link"), click: () => clipboard.writeText(params.linkURL) })
  }
  return items
}

/** Each entry has an id, which picks its icon where Cete draws the menu itself. */
export function trayMenu(t: Translate, startAtLogin: boolean, actions: { open(): void; run: Run; login(enabled: boolean): void }): MenuItemConstructorOptions[] {
  return [
    { id: 'open', label: t("Open Cete"), click: actions.open },
    { id: 'new', label: t("New session"), click: () => actions.run('new') },
    { type: 'separator' },
    { id: 'settings', label: t("Settings…"), click: () => actions.run('settings') },
    { id: 'login', label: t("Start at Sign-in"), type: 'checkbox', checked: startAtLogin, click: item => actions.login(item.checked) },
    { type: 'separator' },
    { id: 'quit', label: t("Quit Cete"), click: () => app.quit() },
  ]
}
