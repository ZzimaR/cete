import { createHash } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { languageOf } from '@cete/contracts/language.ts'
import { zhAuthorization } from '@cete/workbench/i18n/authorization'
import { defaultTheme, themes } from '@cete/workbench/themes'

const { canvas, surface, fg, 'fg-2': secondary, 'fg-3': subtle, line, accent, ok, err } = themes[defaultTheme].colors
const colors = (i: 0 | 1) =>
  `--cete-canvas:${canvas[i]};--cete-surface:${surface[i]};--cete-fg:${fg[i]};--cete-fg-2:${secondary[i]};--cete-fg-3:${subtle[i]};--cete-line:${line[i]};--cete-accent:${accent[i]};--cete-ok:${ok?.[i] ?? (i ? '#4bce97' : '#1f845a')};--cete-err:${err?.[i] ?? (i ? '#f87168' : '#c9372c')}`
const style = `:root{color-scheme:light dark;${colors(0)}}
@media(prefers-color-scheme:dark){:root{${colors(1)}}}
*{box-sizing:border-box}
body{margin:0;display:grid;place-items:center;min-height:100vh;padding:24px;background:var(--cete-canvas);color:var(--cete-fg);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(400px,100%);padding:32px 28px 28px;background:var(--cete-surface);border:1px solid var(--cete-line);border-radius:16px;text-align:center;box-shadow:0 8px 28px rgba(9,30,66,.08),0 1px 3px rgba(9,30,66,.06)}
@media(prefers-color-scheme:dark){main{box-shadow:0 12px 32px rgba(0,0,0,.42),0 1px 3px rgba(0,0,0,.28)}}
.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;border:1px solid var(--cete-line);font-size:12px;font-weight:600;color:var(--cete-fg-3);letter-spacing:.01em}
.icon{width:52px;height:52px;margin:20px auto 16px;border-radius:50%;display:grid;place-items:center}
.icon[data-tone=ok]{background:color-mix(in srgb,var(--cete-ok) 14%,transparent);color:var(--cete-ok)}
.icon[data-tone=muted]{background:color-mix(in srgb,var(--cete-fg) 8%,transparent);color:var(--cete-fg-2)}
.icon[data-tone=err]{background:color-mix(in srgb,var(--cete-err) 14%,transparent);color:var(--cete-err)}
h1{font-size:21px;font-weight:650;line-height:1.3;letter-spacing:-.015em;margin:0 0 8px}
p{margin:0;color:var(--cete-fg-2);font-size:14px;text-wrap:balance}`
const hash = createHash('sha256').update(style).digest('base64')

const icons = {
  received: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
  cancelled: `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  failed: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".75" fill="currentColor" stroke="none"/></svg>`,
} as const

function preferredLanguage(header = '') {
  const tags = header.split(',').map(item => {
    const [tag, weight] = item.trim().split(/\s*;\s*q=/i)
    return { tag, weight: weight === undefined ? 1 : Number(weight) }
  }).filter(item => item.tag && item.tag !== '*' && item.weight > 0 && item.weight <= 1)
  return languageOf(tags.sort((a, b) => b.weight - a.weight)[0]?.tag)
}

// Identity and plan access have not been verified yet. Never echo callback details.
export function authorizationPage(res: ServerResponse, language: string | undefined, result: 'received' | 'cancelled' | 'failed') {
  const locale = preferredLanguage(language)
  const t = (key: keyof typeof zhAuthorization) => locale === 'zh' ? zhAuthorization[key] : key
  const title = result === 'received' ? t('Return to Cete') : result === 'cancelled' ? t('Sign-in canceled') : t('Sign-in incomplete')
  const note = result === 'received' ? t('Check the sign-in result in Cete. You can close this tab.') : t('You can close this tab. To sign in again, return to Cete.')
  const tone = result === 'received' ? 'ok' : result === 'cancelled' ? 'muted' : 'err'
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox`,
  }).end(`<!doctype html><html lang="${locale === 'zh' ? 'zh-CN' : 'en'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Cete</title><style>${style}</style></head>
<body><main><div class="badge">Cete · ChatGPT</div><div class="icon" data-tone="${tone}">${icons[result]}</div><h1>${title}</h1><p>${note}</p></main></body></html>`)
}
