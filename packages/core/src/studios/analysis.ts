import { parse } from 'csv-parse/sync'
import { Unzip, UnzipInflate } from 'fflate'
import { DOMParser } from '@xmldom/xmldom'
import type { StudioTable } from '@cete/contracts/studios.ts'
import type { Language } from '@cete/contracts/language.ts'
import { CeteError } from '../errors.ts'
import { studioText, requireStudio } from './report.ts'
import { decodeFile } from './sources.ts'

export function csv(rows: (string | number)[][]) {
  return rows.map(row => row.map(v => {
    const safe = typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" + v : String(v)
    return '"' + safe.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n') + '\r\n'
}

export function escapeHtml(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

// Stream only cell values and shared strings. Never execute formulas, macros or external links.
function workbook(bytes: Buffer) {
  const files = new Map<string, string>()
  let size = 0
  const unzip = new Unzip(file => {
    if (!['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].includes(file.name)) return
    const chunks: Uint8Array[] = []
    file.ondata = (error, chunk, final) => {
      if (error) throw error
      size += chunk.length
      requireStudio(size < 4000000, '表格解压后过大。')
      chunks.push(chunk)
      if (final) files.set(file.name, Buffer.concat(chunks).toString())
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  for (let i = 0; i < bytes.length; i += 4096) unzip.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length)
  function xml(name: string) {
    const value = files.get(name)
    requireStudio(value && !/<!DOCTYPE|<!ENTITY/i.test(value), '缺少工作表或 XML 含有不支持的声明。')
    return new DOMParser().parseFromString(value, 'application/xml')
  }
  const strings = files.has('xl/sharedStrings.xml')
    ? Array.from(xml('xl/sharedStrings.xml').getElementsByTagName('si'), x => x.textContent ?? '') : []
  return Array.from(xml('xl/worksheets/sheet1.xml').getElementsByTagName('row'), row => {
    const values: string[] = []
    for (const cell of Array.from(row.getElementsByTagName('c'))) {
      const ref = /^([A-Z]{1,2})\d+$/.exec(cell.getAttribute('r') ?? '')
      requireStudio(ref && !cell.getElementsByTagName('f').length, '请先将公式转为值，保留标准单元格地址。')
      const index = [...ref[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
      requireStudio(index < 128, '表格最多支持 128 列。')
      const value = cell.textContent?.trim() ?? ''
      values[index] = cell.getAttribute('t') === 's' ? strings[Number(value)] ?? '' : value
    }
    return values
  })
}

const round = (v: number) => Number(v.toPrecision(10))
function stats(data: number[]) {
  const sorted = [...data].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return { n: data.length, mean: round(data.reduce((a, b) => a + b, 0) / data.length),
    median: round((sorted[mid]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2),
    min: sorted[0], max: sorted.at(-1) }
}

function chart(rows: [string, number][], title: string) {
  const max = Math.max(1e-15, ...rows.map(r => Math.abs(r[1])))
  const height = rows.length * 30 + 64
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 ${height}" width="760" height="${height}" font-family="sans-serif" fill="#18303e" font-size="13">
  <rect width="100%" height="100%" fill="#f4f8fb"/><text x="20" y="25" font-weight="bold">${escapeHtml(title.slice(0, 76))}</text>
  <path d="M445 38v${height - 50}" stroke="#9babbd"/>
  ${rows.map(([label, value], i) => {
    const width = Math.abs(value) / max * 205
    return `<g transform="translate(0 ${i * 30 + 55})"><text x="20">${escapeHtml(label.slice(0, 24))}</text>
    <rect x="${value < 0 ? 445 - width : 445}" y="-12" height="15" width="${width}" fill="${value < 0 ? '#c35432' : '#197970'}"/>
    <text x="740" text-anchor="end">${value}</text></g>`
  }).join('')}</svg>`
}

export function analyze(table: StudioTable, language: Language) {
  requireStudio(table && Boolean(table.csv) !== Boolean(table.xlsxBase64), '请提供 CSV 或 XLSX 其中一种。')
  const labels = [studioText(table.label, 60), studioText(table.value, 60)]
  if (table.compare) labels.push(studioText(table.compare, 60))
  requireStudio(new Set(labels).size === labels.length, '分析列不能重复。')
  let rows: string[][]
  try {
    rows = table.xlsxBase64 ? workbook(decodeFile(table.xlsxBase64)) :
      parse(studioText(table.csv, 1000000), { bom: true, skip_empty_lines: true, trim: true, to: 10002 }) as string[][]
  } catch (error) {
    if (error instanceof CeteError) throw error
    throw new CeteError('表格解析失败，请检查行列和编码。', 'CETE_INVALID_ARGS')
  }
  const header = rows.shift()
  requireStudio(header && header.length <= 128 && rows.length && rows.length <= 10000, '请提供含表头、1 至 10000 行数据的表格。')
  const indexes = labels.map(s => {
    requireStudio(header.filter(v => v === s).length === 1, '找不到唯一列 ' + s)
    return header.indexOf(s)
  })
  const values: [string, number, number?, number?][] = []
  for (const row of rows) {
    const label = row[indexes[0]!]?.trim()
    const cells = indexes.slice(1).map(i => row[i]?.trim())
    if (!label || cells.some(s => !s || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || Math.abs(Number(s)) > 1e100)) continue
    const a = Number(cells[0])
    const b = Number(cells[1])
    values.push(table.compare ? [studioText(label, 160), a, b, round(b - a)] : [studioText(label, 160), a])
  }
  requireStudio(values.length, '没有可分析的完整数值行。')
  const description = table.description ? studioText(table.description, 500) : ''
  const metric = table.compare ? labels[2] + ' − ' + labels[1] : labels[1]!
  const columns = table.compare ? [...labels, metric] : labels
  const summary = JSON.stringify({ description, inputRows: rows.length, omitted: rows.length - values.length,
    method: language === 'en'
      ? 'Weight complete rows equally. Require a label and valid selected numbers.' + (table.compare ? ' Subtract the first value from the second for each row before aggregation.' : '')
      : '保留标签和所选数值均有效的完整行，逐行等权。' + (table.compare ? '对每行用后一列减前一列，再统计差值。' : ''),
    stats: columns.slice(1).map((column, i) => ({ column, ...stats(values.map(v => Number(v[i + 1]))) })),
    columns, firstRows: values.slice(0, 30) })
  return { description, summary, csv: csv([columns, ...values.map(v => v.map(x => x!))]),
    figure: chart(values.slice(0, 30).map(v => [v[0], v[3] ?? v[1]]), metric + (values.length > 30 ? language === 'en' ? ' · First 30 rows' : ' · 前 30 行' : '')) }
}
