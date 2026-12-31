import { quotaPlan } from '@cete/contracts/plans.ts'
import { BrowserWindow, nativeTheme, ipcMain, screen, type Menu, type Tray, type Point } from 'electron'
import { join } from 'node:path'
import { defaultTheme, themes } from '@cete/workbench/themes'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import type { TrayAppearance, TrayMenuItem, TraySummary } from '../transport.ts'
import { iconAt, placePeek, trackPeek } from './placement.ts'

type Panel = 'peek' | 'menu'
const pages = {
  peek: { file: 'tray.html', preload: 'tray-preload.cjs', width: 324, height: 288 },
  menu: { file: 'tray-menu.html', preload: 'tray-menu-preload.cjs', width: 208, height: 208 },
}

/**
 * The two panels of the tray icon: an overview while the pointer rests on it, and on Windows the menu of a right click.
 * Only one of them is open at a time. Windows does not report a right click on an icon with a system menu, so the
 * overview could not make room for one.
 */
export function attachTray(tray: Tray, { appearance, plans, refresh, open }: {
  appearance(): TrayAppearance; plans(): QuotaSource[]; refresh(): void; open(settings: boolean): void
}) {
  const panels: Partial<Record<Panel, BrowserWindow>> = {}
  let shown: Panel | undefined
  let menu: Menu | undefined
  let timer: NodeJS.Timeout | undefined
  let tracking: NodeJS.Timeout | undefined
  let anchor: Point

  function hide() {
    clearTimeout(timer)
    clearInterval(tracking)
    timer = tracking = shown = undefined
    for (const panel of Object.values(panels)) if (!panel.isDestroyed()) panel.hide()
  }
  /** Only track the pointer while a panel is open. Windows can move the icon into the overflow flyout. */
  function reveal(name: Panel, height: number) {
    const panel = panels[name]
    if (shown !== name || !panel || tracking) return
    const { width } = pages[name]
    const area = screen.getDisplayNearestPoint(anchor).workArea
    panel.setBounds({ ...placePeek(iconAt(anchor, tray.getBounds()), area, { width, height }), width, height })
    if (name === 'menu') panel.show()
    else panel.showInactive()
    // The hidden icons of Windows stay on top as well. Come in front of them.
    panel.moveTop()
    const keepOpen = trackPeek(anchor, panel.getBounds(), Date.now())
    tracking = setInterval(() => {
      // A menu with the focus stays until it loses it.
      if (name === 'menu' && panel.isFocused()) return
      if (!keepOpen(screen.getCursorScreenPoint(), tray.getBounds(), Date.now())) hide()
    }, 120)
  }
  /** Fills the panel, which is loaded on its first use. The page answers with its height, and then it is shown. */
  function prepare(name: Panel, fill: (panel: BrowserWindow) => void) {
    const { file, preload, width, height } = pages[name]
    let panel = panels[name]
    if (panel) {
      if (!panel.webContents.isLoading()) fill(panel)
      return
    }
    panel = panels[name] = new BrowserWindow({
      width, height, show: false, resizable: false, frame: false, skipTaskbar: true,
      alwaysOnTop: true, fullscreenable: false, backgroundColor: themes[defaultTheme].colors.canvas[nativeTheme.shouldUseDarkColors ? 1 : 0],
      webPreferences: { partition: 'cete-peek', sandbox: true, contextIsolation: true, nodeIntegration: false,
        preload: join(__dirname, preload) },
    })
    panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    panel.webContents.on('will-navigate', e => e.preventDefault())
    panel.on('blur', () => { if (shown === name) hide() })
    panel.on('closed', () => { delete panels[name]; if (shown === name) hide() })
    void panel.loadFile(join(__dirname, file)).then(() => { if (panels[name]) fill(panels[name]) }).catch(hide)
  }

  tray.on('mouse-move', (_event, position) => {
    if (shown === 'menu') return
    anchor = position ?? screen.getCursorScreenPoint()
    if (shown) return
    shown = 'peek'
    timer = setTimeout(() => prepare('peek', panel => panel.webContents.send('tray:plans', appearance(), plans().map(source => ({ source, name: quotaPlan(source)?.name ?? source })))), 280)
  })
  tray.on('mouse-leave', () => { if (shown === 'peek' && !tracking) hide() })
  tray.on('right-click', () => {
    hide()
    if (process.platform !== 'win32' || !menu) return
    anchor = screen.getCursorScreenPoint()
    shown = 'menu'
    const items = menu.items.map(({ id, label, type, checked }): TrayMenuItem => ({ id, label, type, checked }))
    prepare('menu', panel => panel.webContents.send('tray:menu', appearance(), items))
  })
  const from = (event: Electron.IpcMainEvent, name: Panel) => {
    const page = panels[name]?.webContents
    return page !== undefined && event.sender === page && event.senderFrame === page.mainFrame
  }
  const action = (event: Electron.IpcMainEvent, id: string) => {
    if (!from(event, 'peek')) return
    if (id === 'refresh') return refresh()
    hide()
    if (id === 'open' || id === 'settings') open(id === 'settings')
  }
  const measured = (event: Electron.IpcMainEvent, height: unknown) => {
    const name = (['peek', 'menu'] as const).find(name => from(event, name))
    if (!name || typeof height !== 'number' || !(height > 0 && height < 600)) return
    reveal(name, Math.ceil(height))
    if (name === 'peek') refresh()
  }
  const choose = (event: Electron.IpcMainEvent, id: unknown) => {
    if (!from(event, 'menu')) return
    hide()
    menu?.items.find(item => item.id === id && item.type !== 'separator')?.click()
  }
  ipcMain.on('tray:action', action)
  ipcMain.on('tray:size', measured)
  ipcMain.on('tray:menu-choose', choose)
  return {
    hide,
    update(summary?: TraySummary) { if (panels.peek?.isVisible()) panels.peek.webContents.send('tray:data', appearance(), summary) },
    limits(source: QuotaSource, rows?: QuotaWindow[]) { if (panels.peek?.isVisible()) panels.peek.webContents.send('tray:limits', source, rows) },
    /** Other systems draw the menu themselves. */
    setMenu(next: Menu) {
      menu = next
      if (process.platform !== 'win32') tray.setContextMenu(next)
    },
    dispose() {
      hide()
      ipcMain.removeListener('tray:action', action)
      ipcMain.removeListener('tray:size', measured)
      ipcMain.removeListener('tray:menu-choose', choose)
      for (const panel of Object.values(panels)) panel.destroy()
    },
  }
}
