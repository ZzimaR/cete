import { createHash } from 'node:crypto'
import type { ResearchSource, SourceRecord } from '@cete/contracts/studios.ts'
import { CeteError } from '../errors.ts'
import { studioText, requireStudio } from './report.ts'

export function decodeFile(encoded: string) {
  requireStudio(typeof encoded === 'string' && encoded.length <= 16_000_000 && /^[a-zA-Z0-9+/]+={0,2}$/.test(encoded),
    '请提供有效的 Base64 文件，最大 12 MB。')
  return Buffer.from(encoded, 'base64')
}

const optional = (s: string | undefined, size: number) => s ? studioText(s, size) : ''
function httpLink(url: string) {
  if (!URL.canParse(url)) return ''
  const u = new URL(url)
  return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''
}

// Never dereference a submitted URL. Only explicitly supplied bytes and excerpts enter the study.
export async function readSources(items: ResearchSource[]) {
  requireStudio(Array.isArray(items) && items.length <= 10, '每次研究最多使用 10 个来源。')
  const sources: SourceRecord[] = []
  const seen = new Set<string>()
  let remaining = 34000
  for (const item of items) {
    requireStudio(item && typeof item === 'object' && (item.access === undefined ||
      ['abstract', 'snippet', 'excerpt', 'metadata'].includes(item.access)), '来源无效。')
    const title = studioText(item.title, 400)
    const url = httpLink(optional(item.url, 1000))
    requireStudio(!item.url || url, '来源链接必须是无凭据的 HTTP(S) 地址。')
    const doi = optional(item.doi, 200).replace(/^https?:\/\/doi\.org\//i, '').toLowerCase()
    const keys = [doi && 'doi:' + doi, url && 'url:' + url.split('#')[0], 'title:' + title.toLowerCase().replace(/\s+/g, ' ')]
      .filter(Boolean)
    requireStudio(!keys.some(key => seen.has(key)), '来源重复，请合并同一论文的材料。')
    for (const key of keys) seen.add(key)
    let text = optional(item.text, 16000)
    let access: string = text ? item.access ?? 'excerpt' : 'metadata'
    const hash = createHash('sha256')
    if (item.pdfBase64) {
      const bytes = decodeFile(item.pdfBase64)
      requireStudio(!text && bytes.subarray(0, 5).toString() === '%PDF-', '请单独提供 PDF 文件或文本摘录。')
      const pages = item.pages ?? [1]
      requireStudio(Array.isArray(pages) && pages.length > 0 && pages.length <= 8 &&
        pages.every(n => Number.isSafeInteger(n) && n >= 1) && new Set(pages).size === pages.length, '请选择 1 到 8 个不同的页码。')
      hash.update(bytes)
      try {
        const { extractText } = await import('unpdf')
        const result = await extractText(new Uint8Array(bytes), { pages })
        requireStudio(result.text.length === pages.length && result.text.every(s => s.trim()), '页面缺少文字层或超出页数，请更换页码。')
        text = result.text.map((s, i) => '[p.' + pages[i] + '] ' + s.trim()).join('\n')
        access = 'PDF ' + pages.join(',') + ' / ' + result.totalPages
      } catch (error) {
        if (error instanceof CeteError) throw error
        throw new CeteError('无法解析 PDF，请检查加密、文件格式或改用文本摘录。', 'CETE_INVALID_ARGS')
      }
    } else hash.update(text)
    if (text) text = studioText(text, 18000)
    remaining -= text.length
    requireStudio(remaining >= 0, '来源文本合计超过 34000 字符，请缩小页码范围。')
    sources.push({ id: 'S' + (sources.length + 1), title, url, doi, authors: optional(item.authors, 500),
      year: optional(item.year, 16), access, text, sha256: hash.digest('hex') })
  }
  return sources
}

type SearchResult = { title?: string; url?: string; snippet?: string }
type Work = { title?: string[]; DOI?: string; abstract?: string; author?: { given?: string; family?: string }[]
  issued?: { 'date-parts'?: number[][] } }

export async function searchSources(provider: 'crossref' | 'deepseek', q: string, signal: AbortSignal, version: string, key?: string): Promise<ResearchSource[]> {
  requireStudio(provider === 'deepseek' || provider === 'crossref', '未知的检索服务。')
  const query = studioText(q, 300)
  const paid = provider === 'deepseek'
  requireStudio(!paid || key, '未配置 DeepSeek 官方密钥，可使用 Crossref 或提供论文。')
  const base = 'https://api.crossref.org/works?rows=5&query.bibliographic='
  const init: RequestInit = { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), redirect: 'error',
    headers: { 'User-Agent': 'cete/' + version, Accept: 'application/json' } }
  if (paid) {
    init.method = 'POST'
    init.headers = { ...init.headers, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    init.body = JSON.stringify({ query, count: 5 })
  }
  try {
    const r = await fetch(paid ? 'https://api.deepseek.com/v1/tools/search' : base + encodeURIComponent(query), init)
    if (!r.ok) throw new CeteError('检索服务返回 HTTP ' + r.status, 'CETE_MODEL_UNAVAILABLE')
    if (paid) {
      const data = await r.json() as { results: SearchResult[] }
      return data.results.slice(0, 5).filter(row => row.title && httpLink(row.url ?? '')).map(row => ({
        title: row.title!.slice(0, 400), url: row.url, text: row.snippet?.slice(0, 1600), access: 'snippet',
      }))
    }
    const data = await r.json() as { message: { items: Work[] } }
    return data.message.items.slice(0, 5).filter(row => row.title?.[0] && row.DOI).map(row => ({
      title: row.title![0]!.slice(0, 400), doi: row.DOI, url: 'https://doi.org/' + row.DOI,
      authors: row.author?.map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', ').slice(0, 500),
      year: String(row.issued?.['date-parts']?.[0]?.[0] ?? ''), access: 'abstract',
      text: row.abstract?.replace(/<[^>]+>/g, ' ').trim().slice(0, 5000),
    }))
  } catch (error) {
    if (error instanceof CeteError) throw error
    throw new CeteError('检索不可用或响应无效，请检查网络或手动提供材料。', 'CETE_MODEL_UNAVAILABLE')
  }
}
