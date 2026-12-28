import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { damagedFiles } from '@cete/core/storage/damaged.ts'
import { readProfile, readSnapshot, saveSnapshot } from './portable.ts'

const day = 86_400_000
const maxBytes = 512 * 1024 * 1024
const name = /^snapshot-(\d{13})-[a-f0-9-]{36}$/

function entries(root: string) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const match = name.exec(entry.name)
    if (!match || !entry.isDirectory()) return []
    const dir = join(root, entry.name)
    const files = readdirSync(dir)
    if (files.some(file => file !== 'profile.json' && file !== 'tasks.sqlite')) return []
    const bytes = files.reduce((sum, file) => sum + lstatSync(join(dir, file)).size, 0)
    return [{ dir, at: Number(match[1]), bytes }]
  }).sort((a, b) => b.at - a.at)
}

// Keep a consistent local copy for inspection. Never put live tool jobs back on the queue.
function snapshotTasks(data: string, dest: string) {
  const file = join(data, 'tasks.sqlite')
  if (!existsSync(file)) return
  for (const suffix of ['', '-shm', '-wal', '-journal']) {
    const stat = lstatSync(file + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.size > maxBytes)) throw Error('Unsafe task database')
  }
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite')
  const db = new sqlite.DatabaseSync(file, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    db.prepare('VACUUM INTO ?').run(dest)
  } finally { db.close() }
  const copy = new sqlite.DatabaseSync(dest, { readOnly: true })
  try {
    if (copy.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Invalid task snapshot')
  } finally { copy.close() }
}

/** Called between worker turns or with the worker stopped. Publish only validated snapshots. */
export function snapshotProfile(profile: string, now = Date.now(), force = false) {
  const data = join(profile, 'data')
  if (!existsSync(join(data, 'bots.json'))) return
  const root = join(profile, 'recovery')
  mkdirSync(root, { mode: 0o700, recursive: true })
  if (!lstatSync(root).isDirectory()) throw Error('Invalid recovery folder')
  const snapshots = entries(root)
  if (!force && snapshots.some(row => now >= row.at && now - row.at < day && existsSync(join(row.dir, 'profile.json')))) return
  const id = randomUUID()
  const temp = join(root, '.writing-' + id)
  const dest = join(root, 'snapshot-' + now + '-' + id)
  mkdirSync(temp, { mode: 0o700 })
  try {
    const file = join(temp, 'profile.json')
    const value = readProfile(data, false)
    saveSnapshot(file, value)
    readSnapshot(file)
    snapshotTasks(data, join(temp, 'tasks.sqlite'))
    const bytes = readdirSync(temp).reduce((sum, item) => sum + lstatSync(join(temp, item)).size, 0)
    if (bytes > maxBytes) throw Error('Snapshot too large')
    renameSync(temp, dest)
    // After a file was damaged and replaced, only an older snapshot still has its content.
    const needed = new Set(damagedFiles(data).map(({ atMs }) => snapshots.find(row => row.at < atMs)))
    let total = bytes
    for (const [index, row] of snapshots.entries()) {
      total += row.bytes
      if (needed.has(row)) continue
      if (index >= 2 || total > maxBytes) rmSync(row.dir, { recursive: true })
    }
    return join(dest, 'profile.json')
  } finally { rmSync(temp, { recursive: true, force: true }) }
}
