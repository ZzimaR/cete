import { appendFileSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Language } from '@cete/contracts/language.ts'
import { tFor } from '@cete/workbench/i18n'
import type { Failure } from '../transport.ts'

export class RestartBudget {
  private exits: number[] = []
  next(now = Date.now()) {
    this.exits = this.exits.filter(time => now - time < 60_000)
    if (this.exits.length >= 2) return
    this.exits.push(now)
    return this.exits.length * 750
  }
}

export function logFolder(profile: string) {
  const dir = join(profile, 'logs')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!lstatSync(dir).isDirectory()) throw Error('Invalid diagnostic directory')
  return dir
}

const file = 'recovery.jsonl'
export function recordFailure(profile: string, kind: Failure, exitCode?: number) {
  try {
    const path = join(logFolder(profile), file)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1)) return
    if (stat && stat.size >= 64 * 1024) renameSync(path, path + '.1')
    // Never persist stderr, prompts, paths, model responses or arbitrary exceptions.
    appendFileSync(path, JSON.stringify({ time: new Date().toISOString(), kind, exitCode }) + '\n', { mode: 0o600 })
  } catch { /* Recovery must remain available even on a read-only volume. */ }
}

export function exportReport(profile: string, output: string, version: string) {
  const path = join(logFolder(profile), file)
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 70_000) throw Error('Invalid log')
  const entries = readFileSync(path, 'utf8').trim().split('\n').slice(-100).flatMap(line => {
    try {
      const { time, kind, exitCode } = JSON.parse(line)
      if (typeof kind !== 'string' || !Object.hasOwn(causes, kind)) return []
      return [{ time: new Date(time).toISOString(), kind, exitCode: Number.isInteger(exitCode) ? exitCode : undefined }]
    } catch { return [] }
  })
  writeFileSync(output, JSON.stringify({ version, platform: process.platform, entries }, null, 2), { flag: 'wx', mode: 0o600 })
}

const causes: Record<Failure, string> = {
  worker: "Workspace process stopped. Automatic retries have stopped.",
  start: "The workspace process could not start.",
  settings: "Could not read app settings.",
  roster: "Cannot read agent data. Check the files or restore a backup.",
  database: "Cannot open a workspace database. Check the files or restore a backup.",
  permission: "Check folder permissions and free space.",
  view: "The workbench failed to load.",
  backup: "Automatic backup failed.",
  restore: "Backup operation failed. Check the file and try again.",
}

/** With `confirm` the page asks before it goes on. Without it, the text is added to the page. */
export type RecoveryNotice = { text: string; title?: string; confirm?: string }

export function recoveryPage(kind: Failure, language: Language, notice?: RecoveryNotice) {
  const t = (key: string) => tFor(language, key)
  const action = (id: string, label: string, className = '') =>
    `<a class="${className}" href="cete://app/recovery/${id}">${label}</a>`
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="color-scheme" content="light dark">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>Cete</title><style>body{display:grid;place-content:center;min-height:90vh;font:15px system-ui}
    main{max-width:530px;margin:18px}a{color:inherit;display:inline-block;padding:9px 12px;border:1px solid #8888;border-radius:9px;text-decoration:none;margin:6px 6px 0 0}a:hover{background:#8882}
    .main{background:CanvasText;border-color:CanvasText;color:Canvas}.main:hover{background:CanvasText;opacity:.85}</style>
    <main>${notice?.confirm ? `<h2>${notice.title}</h2><p>${notice.text}</p>
    ${action('cancel', t("Cancel"))}${action('confirm', notice.confirm, 'main')}` : `<h2>${t("Workspace unavailable")}</h2>
    <p>${t(causes[kind])} (${kind})</p>${notice ? `<p role="alert">${notice.text}</p>` : ''}
    ${action('restart', t("Restart"))}
    ${kind === 'settings' ? action('settings', t("Reset settings and keep original")) : action('restore', t("recovery::Restore backup"))}
    ${action('logs', t("Open logs"))}
    ${action('report', t("Export diagnostics"))}`}</main></html>`
}
