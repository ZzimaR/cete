import { appendFileSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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

const causes: Record<Failure, [string, string]> = {
  worker: ['工作进程意外退出，已停止自动重试。', 'Workspace process stopped. Automatic retries have stopped.'],
  start: ['工作进程启动失败。', 'The workspace process could not start.'],
  settings: ['无法读取应用设置，请检查设置文件。', 'Could not read app settings.'],
  roster: ['无法读取智能体资料，请检查数据或恢复备份。', 'Cannot read agent data. Check the files or restore a backup.'],
  database: ['无法打开工作区数据库，请检查数据或恢复备份。', 'Cannot open a workspace database. Check the files or restore a backup.'],
  permission: ['无法访问数据目录，请检查权限和可用空间。', 'Check folder permissions and free space.'],
  view: ['工作台页面加载失败。', 'The workbench failed to load.'],
  backup: ['未能生成自动备份。', 'Automatic backup failed.'],
  restore: ['备份操作失败，请检查文件并重试。', 'Backup operation failed. Check the file and try again.'],
}

/** With `confirm` the page asks before it goes on. Without it, the text is added to the page. */
export type RecoveryNotice = { text: string; title?: string; confirm?: string }

export function recoveryPage(kind: Failure, english: boolean, notice?: RecoveryNotice) {
  const lang = english ? 1 : 0
  const action = (id: string, zh: string, en: string, className = '') =>
    `<a class="${className}" href="cete://app/recovery/${id}">${english ? en : zh}</a>`
  return `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>Cete</title><style>body{display:grid;place-content:center;min-height:90vh;font:15px system-ui}
    main{max-width:530px;margin:18px}a{color:inherit;display:inline-block;padding:9px 12px;border:1px solid #8888;border-radius:9px;text-decoration:none;margin:6px 6px 0 0}a:hover{background:#8882}
    .main{background:CanvasText;border-color:CanvasText;color:Canvas}.main:hover{background:CanvasText;opacity:.85}</style>
    <main>${notice?.confirm ? `<h2>${notice.title}</h2><p>${notice.text}</p>
    ${action('cancel', '取消', 'Cancel')}${action('confirm', notice.confirm, notice.confirm, 'main')}` : `<h2>${english ? 'Workspace unavailable' : '工作区暂时无法打开'}</h2>
    <p>${causes[kind][lang]} (${kind})</p>${notice ? `<p role="alert">${notice.text}</p>` : ''}
    ${action('restart', '重新启动', 'Restart')}
    ${kind === 'settings' ? action('settings', '重置设置并保留原文件', 'Reset settings and keep original') : action('restore', '从备份恢复', 'Restore backup')}
    ${action('logs', '打开日志目录', 'Open logs')}
    ${action('report', '导出诊断报告', 'Export diagnostics')}`}</main>`
}
