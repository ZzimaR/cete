import { createHash } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { languageOf } from '@cete/contracts/language.ts'
import { enAuthorization } from '@cete/workbench/i18n/authorization'
import { defaultTheme, themes } from '@cete/workbench/themes'

const { canvas, surface, fg, 'fg-3': subtle, line } = themes[defaultTheme].colors
const colors = (i: 0 | 1) => `--cete-canvas:${canvas[i]};--cete-surface:${surface[i]};--cete-fg:${fg[i]};--cete-fg-3:${subtle[i]};--cete-line:${line[i]}`
const style = `:root{color-scheme:light dark;${colors(0)}}
@media(prefers-color-scheme:dark){:root{${colors(1)}}}
body{margin:0;display:grid;place-items:center;min-height:100vh;background:var(--cete-canvas);color:var(--cete-fg);font:16px/1.5 system-ui,sans-serif}
main{margin:16px;padding:clamp(16px,6vw,32px);max-width:24rem;background:var(--cete-surface);border:1px solid var(--cete-line);border-radius:16px}
header{font-size:14px;font-weight:600;color:var(--cete-fg-3)}
h1{font-size:24px;line-height:1.3;margin:24px 0 8px}
p{margin:0;text-wrap:balance}`
const hash = createHash('sha256').update(style).digest('base64')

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
  const t = (key: keyof typeof enAuthorization) => locale === 'en' ? enAuthorization[key] : key
  const title = result === 'received' ? t('请返回 Cete') : result === 'cancelled' ? t('已取消登录') : t('登录未完成')
  const note = result === 'received' ? t('可关闭此页，在应用内查看登录结果。') : t('可以关闭此标签页。如需重新登录，请返回 Cete。')
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox`,
  }).end(`<!doctype html><html lang="${locale === 'zh' ? 'zh-CN' : 'en'}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ChatGPT</title><style>${style}</style></head>
<body><main><header>Cete · ChatGPT</header><h1>${title}</h1><p>${note}</p></main></body></html>`)
}
