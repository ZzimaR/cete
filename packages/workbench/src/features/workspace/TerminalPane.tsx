import { FitAddon } from '@xterm/addon-fit'
import { Terminal, type ITheme } from '@xterm/xterm'
import terminalStyles from '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { rememberPanel } from './panelHistory.ts'

/** The terminal draws on its own, so it needs the colors the theme works out to. */
function themeOf(element: HTMLElement): ITheme {
  const probe = element.appendChild(document.createElement('i'))
  const color = (name: string) => {
    probe.style.color = `var(--cete-${name})`
    const canvas = document.createElement('canvas').getContext('2d')!
    canvas.fillStyle = getComputedStyle(probe).color
    return canvas.fillStyle
  }
  const theme: ITheme = {
    background: color('canvas'), foreground: color('fg'), cursor: color('brand'), cursorAccent: color('canvas'),
    selectionBackground: color('line-strong'),
    black: color('fg'), brightBlack: color('fg-3'),
    red: color('err'), brightRed: color('err'),
    green: color('ok'), brightGreen: color('ok'),
    yellow: color('amber'), brightYellow: color('amber'),
    blue: color('brand'), brightBlue: color('wave'),
    magenta: color('series-4'), brightMagenta: color('series-4'),
    cyan: color('wave-deep'), brightCyan: color('wave'),
    white: color('fg-2'), brightWhite: color('fg'),
  }
  probe.remove()
  return theme
}

/** The user's own shell in the folder of this conversation. Agents cannot read or use it. */
export function TerminalPane({ id, target, sessionId, active, viewport, historyId }: {
  id: string; target: string; sessionId?: string; active: boolean; viewport: { line?: number }; historyId: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const shown = useRef<{ terminal: Terminal; fit: () => void }>(undefined)
  const [failed, setFailed] = useState(false)
  const { theme, palette } = useWorkbenchPreferences()
  useEffect(() => {
    const box = host.current!
    const bridge = window.ceteDesktop.terminal
    const style = getComputedStyle(box)
    const terminal = new Terminal({
      fontFamily: style.fontFamily, fontSize: 13, lineHeight: 1.3, cursorBlink: true, scrollback: 5000, theme: themeOf(box),
      // Programs assume a dark background. Keep their colors readable on a light one.
      minimumContrastRatio: 4.5,
    })
    const fitter = new FitAddon()
    terminal.loadAddon(fitter)
    terminal.open(box)
    // Behind another tab there is no size to go by, and a shell that is told a wrong one redraws over its own text.
    let started = false
    const fit = () => {
      if (!box.offsetWidth || !box.offsetHeight) return
      fitter.fit()
      if (!started) { started = true; void start() }
    }
    shown.current = { terminal, fit }
    // The shell runs from the first answer until it ends. Text shown again must not be answered twice.
    let state: 'starting' | 'running' | 'ended' = 'starting'
    // What the user types before the shell is ready.
    let early = ''
    let gone = false
    const ended = (code: number) => {
      state = 'ended'
      terminal.write('\r\n\x1b[2m' + t("The terminal ended with code {code}. Press Enter to open it again.", { code }) + '\x1b[0m\r\n')
    }
    const start = async () => {
      state = 'starting'
      const result = await bridge.open({ id, target, session: sessionId, cols: terminal.cols, rows: terminal.rows })
        .catch(() => ({ failed: true, text: '', code: undefined }))
      if (gone) return
      setFailed(!!result.failed)
      if (result.failed) return
      rememberPanel(historyId, { selected: 'terminal' })
      terminal.write(result.text ?? '', () => {
        if (gone) return
        if (viewport.line !== undefined) terminal.scrollToLine(viewport.line)
        if (result.code !== undefined) ended(result.code)
        else {
          state = 'running'
          if (early) bridge.write(id, early)
        }
        early = ''
      })
    }
    const stops = [
      bridge.onOutput((from, data) => { if (from === id) terminal.write(data) }),
      bridge.onExit((from, code) => { if (from === id) ended(code) }),
    ]
    terminal.onData(data => {
      if (state === 'running') bridge.write(id, data)
      // Answers to the text shown again start with an escape. Typed text does not.
      else if (state === 'starting') { if (!data.startsWith('\x1b')) early += data }
      else if (data === '\r') { bridge.close(id); terminal.reset(); void start() }
    })
    terminal.onResize(({ cols, rows }) => { if (state === 'running') bridge.resize(id, cols, rows) })
    terminal.attachCustomKeyEventHandler(event => {
      if (event.type !== 'keydown' || !(event.ctrlKey || event.metaKey) || event.altKey) return true
      // Copying and pasting work as they do everywhere else. Without a selection Ctrl+C still interrupts.
      if (event.code === 'KeyC' && terminal.hasSelection()) {
        void navigator.clipboard.writeText(terminal.getSelection())
        terminal.clearSelection()
        event.preventDefault()
        return false
      }
      return event.code !== 'KeyV'
    })
    let frame = 0
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit) })
    observer.observe(box)
    fit()
    return () => {
      gone = true
      const buffer = terminal.buffer.active
      if (state !== 'starting') viewport.line = buffer.viewportY < buffer.baseY ? buffer.viewportY : undefined
      cancelAnimationFrame(frame)
      observer.disconnect()
      stops.forEach(stop => stop())
      shown.current = undefined
      terminal.dispose()
    }
  }, [id])
  useEffect(() => {
    if (!active || !shown.current) return
    shown.current.fit()
    shown.current.terminal.focus()
  }, [active, id])
  useEffect(() => {
    const paint = () => { if (shown.current) shown.current.terminal.options.theme = themeOf(host.current!) }
    // The new colors apply to the page first.
    const frame = requestAnimationFrame(paint)
    const system = matchMedia('(prefers-color-scheme: dark)')
    system.addEventListener('change', paint)
    return () => { cancelAnimationFrame(frame); system.removeEventListener('change', paint) }
  }, [theme, palette])
  return <>
    <style>{terminalStyles}</style>
    {failed && <Notice tone="error">{t("The terminal did not start. Check that the working folder still exists.")}</Notice>}
    <div className="cete_terminal" ref={host} data-own-keys="" />
  </>
}
