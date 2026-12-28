import { atomicWriteJson, readJsonFile, withStoreLock } from '../persistence.ts'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { AttachmentRecord, PublicAttachment } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import { cetePaths } from '@cete/contracts/route.ts'

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8',
  yaml: 'text/yaml; charset=utf-8',
  yml: 'text/yaml; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  ts: 'text/plain; charset=utf-8',
  tsx: 'text/plain; charset=utf-8',
  py: 'text/plain; charset=utf-8',
  go: 'text/plain; charset=utf-8',
  rs: 'text/plain; charset=utf-8',
  sh: 'text/plain; charset=utf-8',
  zip: 'application/zip',
  gz: 'application/gzip',
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'csv', 'xml', 'html', 'htm',
  'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'go', 'rs', 'sh', 'sql',
  'toml', 'ini', 'env', 'log', 'java', 'c', 'cpp', 'h', 'hpp', 'rb', 'php',
])

export function guessMime(fileName: string): string {
  const clean = String(fileName || '').split('?')[0]?.split('#')[0] ?? ''
  const ext = extname(clean).replace(/^\./, '').toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

export function isRasterImageMime(mime: string): boolean {
  return mime.startsWith('image/') && !mime.startsWith('image/svg')
}

export function isTextAttachment(fileName: string, mime: string): boolean {
  if (mime.startsWith('text/') || mime.includes('json') || mime.includes('xml') || mime.includes('yaml')) return true
  const ext = extname(fileName).replace(/^\./, '').toLowerCase()
  return TEXT_EXTENSIONS.has(ext)
}

export function sanitizeFileName(raw: string): string {
  const base = basename(String(raw || '').replace(/\\/g, '/').trim())
  const cleaned = base.replace(/[\0-\x1f<>:"/\\|?*]+/g, '_').replace(/^\.+/, '').slice(0, 120)
  return cleaned || 'attachment.bin'
}

export function toPublicAttachment(record: AttachmentRecord): PublicAttachment {
  return {
    id: record.id,
    fileName: record.fileName,
    mime: record.mime,
    size: record.size,
    isImage: record.isImage,
    isText: record.isText,
    createdAtMs: record.createdAtMs,
    url: `${cetePaths.attachmentFile}?id=${encodeURIComponent(record.id)}`,
  }
}


export class AttachmentStore {
  private readonly dir: string
  private readonly attachmentsDir: string
  private readonly attachmentsIndexFile: string

  constructor(dir: string) {
    this.dir = dir
    this.attachmentsDir = join(this.dir, 'attachments')
    this.attachmentsIndexFile = join(this.attachmentsDir, 'index.json')
    mkdirSync(this.attachmentsDir, { recursive: true })
  }

  clear(): number {
    return withStoreLock(this.dir, () => {
      const index = this.readAttachmentIndex()
      const count = Object.keys(index).length
      if (existsSync(this.attachmentsDir)) {
        for (const entry of readdirSync(this.attachmentsDir)) {
          if (entry === 'index.json') continue
          try { rmSync(join(this.attachmentsDir, entry), { recursive: true, force: true }) } catch {}
        }
      }
      atomicWriteJson(this.attachmentsIndexFile, {})
      return count
    })
  }

  private readAttachmentIndex(): Record<string, AttachmentRecord> {
    const raw = readJsonFile<Record<string, AttachmentRecord>>(this.attachmentsIndexFile, {})
    return raw && typeof raw === 'object' ? raw : {}
  }

  saveAttachmentBuffer(fileName: string, buffer: Buffer, maxBytes: number): AttachmentRecord {
    return withStoreLock(this.dir, () => {
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new CeteError('Attachment content is empty.', 'CETE_ATTACHMENT_ERROR')
      }
      if (buffer.length > maxBytes) {
        throw new CeteError(
          `Attachment too large (${(buffer.length / (1024 * 1024)).toFixed(1)} MiB); limit is ${(maxBytes / (1024 * 1024)).toFixed(0)} MiB.`,
          'CETE_ATTACHMENT_ERROR',
        )
      }
      const cleanName = sanitizeFileName(fileName)
      const id = `att-${randomUUID().slice(0, 12)}`
      const storedName = `${id}-${cleanName}`
      const fullPath = join(this.attachmentsDir, storedName)
      writeFileSync(fullPath, buffer)

      const mime = guessMime(cleanName)
      const record: AttachmentRecord = {
        id,
        fileName: cleanName,
        mime,
        size: buffer.length,
        isImage: isRasterImageMime(mime),
        isText: isTextAttachment(cleanName, mime),
        storedName,
        createdAtMs: Date.now(),
      }
      const index = this.readAttachmentIndex()
      index[id] = record
      atomicWriteJson(this.attachmentsIndexFile, index)
      return record
    })
  }

  saveAttachmentFromLocalFile(filePath: string, maxBytes: number): AttachmentRecord {
    const abs = resolve(String(filePath || '').trim())
    if (!filePath || !existsSync(abs)) {
      throw new CeteError(`Local file does not exist: ${filePath}`, 'CETE_ATTACHMENT_ERROR')
    }
    const st = statSync(abs)
    if (!st.isFile()) {
      throw new CeteError(`Path is not a regular file: ${filePath}`, 'CETE_ATTACHMENT_ERROR')
    }
    if (st.size > maxBytes) {
      throw new CeteError(
        `File too large (${(st.size / (1024 * 1024)).toFixed(1)} MiB); limit is ${(maxBytes / (1024 * 1024)).toFixed(0)} MiB.`,
        'CETE_ATTACHMENT_ERROR',
      )
    }
    const buf = readFileSync(abs)
    return this.saveAttachmentBuffer(basename(abs), buf, maxBytes)
  }

  getAttachment(id: string): { record: AttachmentRecord; filePath: string } | undefined {
    const cleanId = String(id || '').trim()
    if (!cleanId) return undefined
    const index = this.readAttachmentIndex()
    const record = index[cleanId]
    if (!record) return undefined
    const filePath = resolve(this.attachmentsDir, record.storedName)
    const rel = relative(this.attachmentsDir, filePath)
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(filePath)) return undefined
    return { record, filePath }
  }

  readAttachmentBytes(id: string): { record: AttachmentRecord; buffer: Buffer } {
    const found = this.getAttachment(id)
    if (!found) {
      throw new CeteError(`Attachment "${id}" not found.`, 'CETE_ATTACHMENT_ERROR')
    }
    return { record: found.record, buffer: readFileSync(found.filePath) }
  }

}
