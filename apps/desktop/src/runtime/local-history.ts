import { notice } from '@cete/contracts/notice.ts'
import { createHash } from 'node:crypto'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { normalizeAndValidateCwd, type CeteStore } from '@cete/core/host'
import type { HistorySource, ImportCandidate } from '@cete/contracts/desktop.ts'
import { redactSecrets } from '@cete/contracts/secret-patterns.ts'

type Entry = { role: 'user' | 'bot'; text: string; timestampMs: number }
type File = { path: string; key: string; time: number; size: number }
const limit = 32 * 1024 * 1024
const names = {
  codex: /^rollout-.*?([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i,
  claude: /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$/i,
}

export function readTranscript(source: HistorySource, raw: string, time: number) {
  const result: Entry[] = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let data
    try { data = JSON.parse(line) } catch { continue }
    if (source === 'codex' ? data?.type !== 'response_item' || data.payload?.type !== 'message'
      : !['user','assistant'].includes(data?.type) || data.isMeta || data.isSidechain) continue
    const message = source === 'codex' ? data.payload : data.message
    if (!['user','assistant'].includes(message?.role)) continue
    const user = message.role === 'user'
    const kind = source === 'claude' ? 'text' : user ? 'input_text' : 'output_text'
    const text = typeof message.content === 'string' ? message.content : Array.isArray(message.content)
      ? message.content.filter((part: { type: string; text?: string }) => part?.type === kind && typeof part.text === 'string')
        .map((part: { text: string }) => part.text).join('\n') : ''
    const visible = text.trim()
    if (!visible || (user && /^(?:# AGENTS\.md instructions for |<(?:environment_context|permissions instructions|local-command-|command-name|system-reminder))/.test(visible))) continue
    const timestamp = typeof data.timestamp === 'string' ? Date.parse(data.timestamp) : NaN
    result.push({ role: user ? 'user' : 'bot', text: redactSecrets(visible), timestampMs: Number.isFinite(timestamp) ? timestamp : time })
  }
  return result
}

// Only descend into the two known history layouts. No paths come from the renderer.
async function candidates(source: HistorySource, home: string, signal: AbortSignal) {
  const root = source === 'codex' ? join(home, '.codex', 'sessions') : join(home, '.claude', 'projects')
  const levels = source === 'codex' ? 3 : 1
  const files: File[] = []
  async function walk(path: string, depth: number) {
    signal.throwIfAborted()
    if ((await lstat(path)).isSymbolicLink() || await realpath(path) !== resolve(path) || !normalizeAndValidateCwd(path)) return
    for (const item of await readdir(path, { withFileTypes: true })) {
      signal.throwIfAborted()
      if (item.isSymbolicLink()) continue
      const child = join(path, item.name)
      if (depth < levels) {
        if (item.isDirectory() && (source === 'claude' || /^\d{2,4}$/.test(item.name))) await walk(child, depth + 1)
        continue
      }
      const id = names[source].exec(item.name)?.[1]
      if (!item.isFile() || !id) continue
      const info = await lstat(child)
      if (info.isFile() && info.nlink === 1) files.push({ path: child, time: info.mtimeMs, size: info.size,
        key: createHash('sha256').update(source + ':' + id.toLowerCase()).digest('hex') })
    }
  }
  try { await walk(root, 0) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return files.sort((a,b) => b.time - a.time)
}

async function load(file: File, source: HistorySource, signal: AbortSignal) {
  if (file.size > limit || await realpath(file.path) !== file.path) throw Error()
  const fd = await open(file.path, 'r')
  try {
    const info = await fd.stat()
    if (!info.isFile() || info.nlink !== 1 || info.size !== file.size || info.mtimeMs !== file.time) throw Error()
    const buffer = Buffer.alloc(info.size)
    let offset = 0
    while (offset < buffer.length) {
      signal.throwIfAborted()
      const { bytesRead } = await fd.read(buffer, offset, buffer.length-offset, offset)
      if (!bytesRead) throw Error()
      offset += bytesRead
    }
    signal.throwIfAborted()
    const messages = readTranscript(source, buffer.toString(), Math.floor(file.time))
    const title = messages.find(m => m.role === 'user')?.text.replace(/[\x00-\x1f\x7f\s]+/g, ' ').slice(0, 96).trim()
    if (!title) throw Error()
    return { title, messages }
  } finally { await fd.close() }
}

export async function localHistory(store: CeteStore, input: { source: HistorySource; offset?: number; key?: string; targetId?: string; time?: number },
  signal: AbortSignal, home = homedir()) {
  try {
    if (input.source !== 'codex' && input.source !== 'claude') throw Error()
    const files = await candidates(input.source, home, signal)
    if (input.key !== undefined) {
      const file = files.find(f => f.key === input.key && f.time === input.time)
      if (!file || typeof input.targetId !== 'string') throw Error()
      const { title, messages } = await load(file, input.source, signal)
      signal.throwIfAborted()
      return Response.json(store.importConversation(input.targetId, file.key, title, messages))
    }
    const items: ImportCandidate[] = []
    const offset = input.offset ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0) throw Error()
    let next = offset
    let bytes = 0
    for (const file of files.slice(offset, offset + 100)) {
      signal.throwIfAborted()
      if (file.size <= limit && bytes + file.size > 128 * 1024 * 1024) break
      next++
      if (file.size > limit) continue
      bytes += file.size
      try {
        const { title, messages } = await load(file, input.source, signal)
        items.push({ key: file.key, title, count: messages.length, time: file.time })
      } catch { /* Skip an unreadable or changing transcript without exposing a local path. */ }
    }
    signal.throwIfAborted()
    return Response.json({ items, skipped: next - offset - items.length, next: next < files.length ? next : undefined })
  } catch {
    const error = 'Could not read or import this chat. Scan again.'
    return Response.json({ error, notice: notice(error) }, { status: 400 })
  }
}
