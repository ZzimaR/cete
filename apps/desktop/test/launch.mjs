// Starts the app for a test. Its windows are transparent to the eye and the mouse and never take the keyboard,
// so the computer stays usable and the real mouse cannot disturb a test. They keep their place on the screen,
// because Windows sizes a window beyond the edge differently. Notifications stay silent too.
// CETE_TEST_VISIBLE=1 shows everything. No test plays a sound on the speakers.
import { _electron as electron } from 'playwright'

export async function launch({ args = [], env, ...options }) {
  args = [...args, '--mute-audio']
  if (process.env.CETE_TEST_VISIBLE === '1') return electron.launch({ args, env, ...options })
  // Chromium stops drawing windows it believes nobody can see.
  const app = await electron.launch({ ...options, env: { ...env, CETE_DESKTOP_UNSEEN: '1' }, args: [...args, '--disable-features=CalculateNativeWinOcclusion'] })
  await app.evaluate(({ app, BrowserWindow, Notification }) => {
    Notification.prototype.show = () => {}
    const { showInactive } = BrowserWindow.prototype
    const hide = window => { window.setOpacity(0); window.setSkipTaskbar(true); window.setIgnoreMouseEvents(true) }
    BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = BrowserWindow.prototype.restore = function () { hide(this); showInactive.call(this) }
    BrowserWindow.prototype.focus = () => {}
    // The app treats its window as the one in use, as it is when a person works in it.
    BrowserWindow.prototype.isFocused = () => true
    const adopt = window => { hide(window); window.webContents.isFocused = () => true }
    BrowserWindow.getAllWindows().forEach(adopt)
    app.on('browser-window-created', (_event, window) => adopt(window))
  })
  return app
}
