/** Pure, zero-DOM security helpers for MCP Apps sandboxed iframes. */

export const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';"

export const SANDBOX_THEME_VARS = [
  '--cete-canvas',
  '--cete-rail',
  '--cete-surface',
  '--cete-surface-2',
  '--cete-overlay',
  '--cete-fg',
  '--cete-fg-2',
  '--cete-fg-3',
  '--cete-accent',
  '--cete-on-accent',
  '--cete-brand',
  '--cete-line',
  '--cete-line-strong',
  '--cete-font',
  '--cete-mono',
] as const

const SAFE_VAR_NAME = /^--cete-[a-z0-9-]+$/
const UNSAFE_CSS_VALUE = /[{};<>\\\r\n]/

export function clampAppHeight(value: unknown, fallback = 260): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(80, Math.min(720, Math.round(n)))
}

export function isSafeExternalLink(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (!text || text.length > 1024) return undefined
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' || url.username || url.password) return undefined
    return url.href
  } catch {
    return undefined
  }
}

/**
 * Wrap untrusted MCP App HTML with a strict Content-Security-Policy and Cete's live theme variables.
 * Strips any author-supplied `<meta http-equiv="content-security-policy">` or `<base>` tags first.
 */
export function buildSandboxSrcDoc(
  rawHtml: string,
  themeVars: Record<string, string>,
  scheme: 'light' | 'dark',
): string {
  const sanitized = rawHtml
    .replace(/<meta\b[^>]*http-equiv\s*=\s*['"]?content-security-policy['"]?[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '')

  const cssLines = [`color-scheme: ${scheme};`]
  for (const [key, value] of Object.entries(themeVars)) {
    if (!SAFE_VAR_NAME.test(key) || typeof value !== 'string') continue
    const clean = value.trim()
    if (!clean || clean.length > 256 || UNSAFE_CSS_VALUE.test(clean)) continue
    cssLines.push(`${key}: ${clean};`)
  }
  const headInject =
    `<meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">` +
    `<style data-cete-host-theme="">:root { ${cssLines.join(' ')} } html, body { margin: 0; background: transparent; color: var(--cete-fg, inherit); font-family: var(--cete-font, system-ui, sans-serif); }</style>`

  if (/<head\b[^>]*>/i.test(sanitized)) {
    return sanitized.replace(/<head\b[^>]*>/i, match => `${match}\n${headInject}`)
  }
  if (/<html\b[^>]*>/i.test(sanitized)) {
    return sanitized.replace(/<html\b[^>]*>/i, match => `${match}\n<head>${headInject}</head>`)
  }
  return `<!doctype html><html><head>${headInject}</head><body>${sanitized}</body></html>`
}

export type SandboxHostRequest =
  | { kind: 'initialize'; id: string | number }
  | { kind: 'resize'; height: number }
  | { kind: 'open-link'; id?: string | number; url: string }
  | { kind: 'call-tool'; id: string | number; tool: string; args: Record<string, unknown> }
  | { kind: 'unsupported'; id?: string | number; method: string }

/** Strictly validate an inbound JSON-RPC 2.0 frame from an MCP App iframe. */
export function parseSandboxMessage(raw: unknown): SandboxHostRequest | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const msg = raw as Record<string, unknown>
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return undefined
  const id = typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : undefined
  const params = msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params)
    ? msg.params as Record<string, unknown>
    : {}

  if (msg.method === 'ui/initialize' && id !== undefined) {
    return { kind: 'initialize', id }
  }
  if (msg.method === 'ui/notifications/size-changed' || msg.method === 'ui/resize') {
    const h = params.height
    if (typeof h === 'number' && Number.isFinite(h)) {
      return { kind: 'resize', height: clampAppHeight(h) }
    }
    return undefined
  }
  if (msg.method === 'ui/open-link') {
    const url = isSafeExternalLink(params.url)
    if (url) return { kind: 'open-link', id, url }
    return { kind: 'unsupported', id, method: msg.method }
  }
  if (msg.method === 'tools/call' && id !== undefined) {
    const tool = typeof params.name === 'string' ? params.name.trim() : ''
    const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? params.arguments as Record<string, unknown>
      : {}
    if (/^[a-zA-Z0-9_.-]{1,128}$/.test(tool)) {
      return { kind: 'call-tool', id, tool, args }
    }
    return { kind: 'unsupported', id, method: msg.method }
  }
  return id !== undefined ? { kind: 'unsupported', id, method: msg.method } : undefined
}
