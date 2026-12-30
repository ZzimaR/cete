import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { useWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import {
  buildSandboxSrcDoc, clampAppHeight, parseSandboxMessage, SANDBOX_THEME_VARS,
} from './sandboxHtml.ts'

export interface SandboxAppProps {
  serverId: string
  tool: string
  uri: string
  title?: string
  mode: 'inline' | 'panel'
  toolInput?: Record<string, unknown>
  toolResult?: string
  onOpenInPanel?: () => void
}

interface PendingToolCall {
  id: string | number
  tool: string
  args: Record<string, unknown>
}

function readHostTheme(el: HTMLElement | null, modePref: 'system' | 'light' | 'dark') {
  const dark = modePref === 'dark'
    || (modePref === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
  const scheme: 'light' | 'dark' = dark ? 'dark' : 'light'
  const vars: Record<string, string> = {}
  if (el && typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el)
    for (const key of SANDBOX_THEME_VARS) {
      const value = style.getPropertyValue(key).trim()
      if (value) vars[key] = value
    }
  }
  return { scheme, vars }
}

/**
 * Sandboxed MCP App iframe host (`sandbox="allow-scripts"`, opaque origin, strict CSP, allowlisted JSON-RPC 2.0 bridge).
 * Never executes plugin code in Cete's main/renderer process, and always gates `tools/call` behind explicit user approval.
 */
export function SandboxAppFrame({
  serverId, tool, uri, title, mode, toolInput, toolResult, onOpenInPanel,
}: SandboxAppProps) {
  const { theme, palette } = useWorkbenchPreferences()
  const containerRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [rawHtml, setRawHtml] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [height, setHeight] = useState(260)
  const [collapsed, setCollapsed] = useState(false)
  const [pendingCall, setPendingCall] = useState<PendingToolCall>()
  const [calling, setCalling] = useState(false)
  const [themeSnapshot, setThemeSnapshot] = useState<{ scheme: 'light' | 'dark'; vars: Record<string, string> }>({
    scheme: 'light',
    vars: {},
  })

  const loadHtml = useCallback(async () => {
    if (!window.ceteDesktop?.extensions) {
      setError(t("当前环境不支持加载插件沙箱应用。"))
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await window.ceteDesktop.extensions({ action: 'read-app', serverId, uri })
      if (res.error || !res.appContent?.html) {
        setError(res.error ? t(res.error) : t("无法加载插件应用界面。"))
        setRawHtml('')
      } else {
        setRawHtml(res.appContent.html)
      }
    } catch {
      setError(t("无法加载插件应用界面。"))
      setRawHtml('')
    } finally {
      setLoading(false)
    }
  }, [serverId, uri])

  useEffect(() => { void loadHtml() }, [loadHtml])

  useEffect(() => {
    const sync = () => setThemeSnapshot(readHostTheme(containerRef.current, theme))
    sync()
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined
    media?.addEventListener('change', sync)
    return () => media?.removeEventListener('change', sync)
  }, [theme, palette])

  const postToFrame = useCallback((payload: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage({ jsonrpc: '2.0', ...payload }, '*')
  }, [])

  const pushContextAndData = useCallback(() => {
    postToFrame({
      method: 'ui/notifications/host-context-changed',
      params: {
        theme: themeSnapshot.scheme,
        displayMode: mode,
        styles: { variables: themeSnapshot.vars },
      },
    })
    if (toolInput !== undefined) {
      postToFrame({
        method: 'ui/notifications/tool-input',
        params: { arguments: toolInput },
      })
    }
    if (toolResult !== undefined) {
      postToFrame({
        method: 'ui/notifications/tool-result',
        params: { content: [{ type: 'text', text: toolResult }] },
      })
    }
  }, [mode, postToFrame, themeSnapshot, toolInput, toolResult])

  useEffect(() => {
    if (!rawHtml) return
    postToFrame({
      method: 'ui/notifications/host-context-changed',
      params: {
        theme: themeSnapshot.scheme,
        displayMode: mode,
        styles: { variables: themeSnapshot.vars },
      },
    })
  }, [mode, postToFrame, rawHtml, themeSnapshot])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return
      const req = parseSandboxMessage(event.data)
      if (!req) return
      if (req.kind === 'initialize') {
        postToFrame({
          id: req.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'Cete', version: '1.0.0' },
            hostCapabilities: { openLinks: {}, serverTools: {} },
            hostContext: {
              theme: themeSnapshot.scheme,
              displayMode: mode,
              styles: { variables: themeSnapshot.vars },
            },
          },
        })
        pushContextAndData()
        return
      }
      if (req.kind === 'resize') {
        if (mode === 'inline') setHeight(clampAppHeight(req.height))
        return
      }
      if (req.kind === 'open-link') {
        window.open(req.url, '_blank', 'noopener,noreferrer')
        if (req.id !== undefined) postToFrame({ id: req.id, result: {} })
        return
      }
      if (req.kind === 'call-tool') {
        setPendingCall({ id: req.id, tool: req.tool, args: req.args })
        return
      }
      if (req.kind === 'unsupported' && req.id !== undefined) {
        postToFrame({ id: req.id, error: { code: -32601, message: 'Unsupported method: ' + req.method } })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [mode, postToFrame, pushContextAndData, themeSnapshot])

  const decideToolCall = async (approve: boolean) => {
    if (!pendingCall) return
    const current = pendingCall
    setPendingCall(undefined)
    if (!approve) {
      postToFrame({ id: current.id, error: { code: -32000, message: 'User declined tool call' } })
      return
    }
    setCalling(true)
    try {
      const res = await window.ceteDesktop.extensions({
        action: 'call-app-tool',
        serverId,
        tool: current.tool,
        args: current.args,
      })
      if (res.error || !res.appToolResult) {
        postToFrame({ id: current.id, error: { code: -32001, message: res.error || 'Tool execution failed' } })
      } else {
        postToFrame({
          id: current.id,
          result: { content: [{ type: 'text', text: res.appToolResult.text }], isError: Boolean(res.appToolResult.isError) },
        })
      }
    } catch {
      postToFrame({ id: current.id, error: { code: -32001, message: 'Tool execution failed' } })
    } finally {
      setCalling(false)
    }
  }

  const srcDoc = useMemo(
    () => (rawHtml ? buildSandboxSrcDoc(rawHtml, themeSnapshot.vars, themeSnapshot.scheme) : ''),
    [rawHtml, themeSnapshot],
  )

  const heading = title || tool
  return <section ref={containerRef} className="cete_sandbox_app" data-mode={mode} aria-label={heading}>
    <header className="cete_sandbox_head">
      <Icon name="grid" size={14} />
      <strong className="cete_sandbox_title">{heading}</strong>
      <span className="cete_chip">{serverId}</span>
      <span className="cete_chip">{t("沙箱应用")}</span>
      <span className="cete_panel_space" />
      <button type="button" className="cete_icon_btn" title={t("刷新")} aria-label={t("刷新")} disabled={loading} onClick={() => void loadHtml()}>
        <Icon name="refresh" size={14} />
      </button>
      {mode === 'inline' && onOpenInPanel && <button type="button" className="cete_btn cete_btn_sm" onClick={onOpenInPanel}>
        <Icon name="sidebar" size={13} />{t("在侧栏打开")}
      </button>}
      {mode === 'inline' && <button type="button" className="cete_icon_btn" title={collapsed ? t("展开") : t("收起")}
        aria-label={collapsed ? t("展开") : t("收起")} onClick={() => setCollapsed(v => !v)}>
        <Icon name={collapsed ? 'chevronDown' : 'chevronUp'} size={14} />
      </button>}
    </header>
    {pendingCall && <Notice tone="warning" title={t("应用请求调用工具：{tool}", { tool: pendingCall.tool })} actions={<>
      <button type="button" className="cete_btn cete_btn_sm" disabled={calling} onClick={() => void decideToolCall(false)}>{t("拒绝")}</button>
      <button type="button" className="cete_btn cete_btn_sm cete_btn_primary" disabled={calling} onClick={() => void decideToolCall(true)}>{t("允许执行")}</button>
    </>}>
      <pre className="cete_sandbox_args">{JSON.stringify(pendingCall.args, null, 2)}</pre>
    </Notice>}
    {!collapsed && <div className="cete_sandbox_body">
      {loading && <div className="cete_hint" role="status"><span className="cete_spinner" /> {t("正在加载插件应用…")}</div>}
      {error && <Notice tone="error">{error}</Notice>}
      {!loading && !error && srcDoc && <iframe
        ref={iframeRef}
        className="cete_sandbox_frame"
        title={heading}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        style={mode === 'inline' ? { height: height + 'px' } : undefined}
        onLoad={pushContextAndData}
      />}
    </div>}
  </section>
}
