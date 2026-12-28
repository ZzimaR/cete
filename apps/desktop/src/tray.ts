import { BrowserWindow, nativeTheme, ipcMain, screen, type Tray, type Point, type Rectangle } from 'electron'
import { join } from 'node:path'
import { defaultTheme, themes } from '../../../src/shared/themes/index.ts'
import type { DesktopAppearance } from '../../../src/shared/desktop.ts'
import type { TraySummary } from './transport.ts'

const inside = ({ x, y }: Point, box: Rectangle) =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height

/** Only track the pointer while a peek is visible. Windows can move the icon into the overflow flyout. */
export function attachPeek(tray: Tray, refresh: () => void, open: (settings: boolean) => void) {
  let panel: BrowserWindow | undefined
  let timer: NodeJS.Timeout | undefined
  let tracking: NodeJS.Timeout | undefined
  let anchor: Point
  let lastInside = 0
  let pending = false

  function hide() {
    clearTimeout(timer)
    clearInterval(tracking)
    timer = tracking = undefined
    panel?.hide()
    pending = false
  }
  function reveal() {
    if (!pending || !panel) return
    const area = screen.getDisplayNearestPoint(anchor).workArea
    const { width: w, height: h } = panel.getBounds()
    const x = Math.min(area.x + area.width - w - 6, Math.max(area.x + 6, anchor.x - Math.round(w / 2)))
    const y = anchor.y > area.y + area.height / 2
      ? Math.min(area.y + area.height - h - 6, anchor.y - h - 16)
      : Math.max(area.y + 6, anchor.y + 16)
    panel.setPosition(x, y)
    panel.showInactive()
    refresh()
    lastInside = Date.now()
    tracking = setInterval(() => {
      const p = screen.getCursorScreenPoint()
      if (panel && (inside(p, panel.getBounds()) || inside(p, tray.getBounds()) ||
        Math.hypot(p.x - anchor.x, p.y - anchor.y) < 18)) lastInside = Date.now()
      else if (Date.now() - lastInside > 620) hide()
    }, 120)
  }
  tray.on('mouse-move', (_event, position) => {
    anchor = position ?? screen.getCursorScreenPoint()
    if (pending) return
    pending = true
    timer = setTimeout(() => {
      if (!panel) {
        panel = new BrowserWindow({
          width: 324, height: 316, show: false, resizable: false, frame: false, skipTaskbar: true,
          alwaysOnTop: true, fullscreenable: false, backgroundColor: themes[defaultTheme].colors.canvas[nativeTheme.shouldUseDarkColors ? 1 : 0],
          webPreferences: { partition: 'cete-peek', sandbox: true, contextIsolation: true, nodeIntegration: false,
            preload: join(__dirname, 'tray-preload.cjs') },
        })
        panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        panel.webContents.on('will-navigate', e => e.preventDefault())
        panel.on('blur', hide)
        panel.on('closed', () => { panel = undefined; hide() })
        void panel.loadFile(join(__dirname, 'tray.html')).then(reveal).catch(hide)
      } else if (!panel.webContents.isLoading()) reveal()
    }, 280)
  })
  tray.on('mouse-leave', () => { if (!tracking) hide() })
  tray.on('right-click', hide)
  const action = (event: Electron.IpcMainEvent, id: string) => {
    if (!panel || event.sender !== panel.webContents || event.senderFrame !== panel.webContents.mainFrame) return
    if (id === 'refresh') return refresh()
    hide()
    if (id === 'open' || id === 'settings') open(id === 'settings')
  }
  ipcMain.on('tray:action', action)
  return {
    hide,
    update(appearance: DesktopAppearance, summary?: TraySummary) { if (panel?.isVisible()) panel.webContents.send('tray:data', appearance, summary) },
    dispose() {
      hide()
      ipcMain.removeListener('tray:action', action)
      panel?.destroy()
    },
  }
}
