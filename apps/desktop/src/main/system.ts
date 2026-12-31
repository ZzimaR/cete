import { app, clipboard, Menu, shell, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, watch, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import type { WindowCommand } from '@cete/contracts/desktop.ts'
import { autostartEntry, commandArguments, hiddenArgument } from './launch.ts'

/** Picks the words of the current interface language. */
export type Text = (zh: string, en: string) => string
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
export function setLaunchTasks(text: Text, run: Run) {
  const tasks: [WindowCommand, string][] = [['new', text('新会话', 'New session')], ['settings', text('设置', 'Settings')]]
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
export function setMenuBar(text: Text, run: Run) {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Cete', submenu: [
      { role: 'about', label: text('关于 Cete', 'About Cete') },
      { type: 'separator' },
      { label: text('设置…', 'Settings…'), accelerator: 'Cmd+,', click: () => run('settings') },
      { type: 'separator' },
      { role: 'hide', label: text('隐藏 Cete', 'Hide Cete') },
      { role: 'hideOthers', label: text('隐藏其他', 'Hide Others') },
      { role: 'unhide', label: text('全部显示', 'Show All') },
      { type: 'separator' },
      { role: 'quit', label: text('退出 Cete', 'Quit Cete') },
    ] },
    { label: text('文件', 'File'), submenu: [
      { label: text('新会话', 'New Session'), accelerator: 'Cmd+N', click: () => run('new') },
      { role: 'close', label: text('关闭窗口', 'Close Window') },
    ] },
    { label: text('编辑', 'Edit'), role: 'editMenu', submenu: [
      { role: 'undo', label: text('撤销', 'Undo') },
      { role: 'redo', label: text('重做', 'Redo') },
      { type: 'separator' },
      { role: 'cut', label: text('剪切', 'Cut') },
      { role: 'copy', label: text('复制', 'Copy') },
      { role: 'paste', label: text('粘贴', 'Paste') },
      { role: 'selectAll', label: text('全选', 'Select All') },
    ] },
    { label: text('窗口', 'Window'), role: 'windowMenu', submenu: [
      { role: 'minimize', label: text('最小化', 'Minimize') },
      { role: 'zoom', label: text('缩放', 'Zoom') },
      { role: 'togglefullscreen', label: text('进入或退出全屏', 'Toggle Full Screen') },
      { type: 'separator' },
      { role: 'front', label: text('前置全部窗口', 'Bring All to Front') },
    ] },
  ]))
}

/** A right click on text offers what the system offers everywhere else. */
export function textMenu(page: WebContents, params: ContextMenuParams, text: Text): MenuItemConstructorOptions[] {
  const { editFlags: can, isEditable } = params
  const items: MenuItemConstructorOptions[] = []
  if (isEditable) {
    for (const word of params.dictionarySuggestions.slice(0, 3)) {
      items.push({ label: word, click: () => page.replaceMisspelling(word) })
    }
    if (items.length) items.push({ type: 'separator' })
    items.push({ role: 'cut', label: text('剪切', 'Cut'), enabled: can.canCut })
  }
  if (isEditable || params.selectionText.trim()) items.push({ role: 'copy', label: text('复制', 'Copy'), enabled: can.canCopy })
  if (isEditable) {
    items.push({ role: 'paste', label: text('粘贴', 'Paste'), enabled: can.canPaste },
      { role: 'selectAll', label: text('全选', 'Select All'), enabled: can.canSelectAll })
  }
  if (/^https?:/i.test(params.linkURL)) {
    items.push({ label: text('复制链接', 'Copy Link'), click: () => clipboard.writeText(params.linkURL) })
  }
  return items
}

/** Each entry has an id, which picks its icon where Cete draws the menu itself. */
export function trayMenu(text: Text, startAtLogin: boolean, actions: { open(): void; run: Run; login(enabled: boolean): void }): MenuItemConstructorOptions[] {
  return [
    { id: 'open', label: text('打开 Cete', 'Open Cete'), click: actions.open },
    { id: 'new', label: text('新会话', 'New Session'), click: () => actions.run('new') },
    { type: 'separator' },
    { id: 'settings', label: text('设置…', 'Settings…'), click: () => actions.run('settings') },
    { id: 'login', label: text('开机时启动', 'Start at Sign-in'), type: 'checkbox', checked: startAtLogin, click: item => actions.login(item.checked) },
    { type: 'separator' },
    { id: 'quit', label: text('退出 Cete', 'Quit Cete'), click: () => app.quit() },
  ]
}
