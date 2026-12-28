import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { CETE_API_PREFIX } from '@cete/contracts/route.ts'

export function resolveCeteDataDir(configuredDir?: string): string {
  const custom = String(configuredDir || '').trim()
  if (custom) {
    if (custom === '~') return join(homedir(), '.dsh', 'cete')
    if (custom.startsWith('~/') || custom.startsWith('~\\')) return resolve(join(homedir(), custom.slice(2)))
    return resolve(custom)
  }
  const envHome = process.env.DSH_HOME?.trim()
  const dshHome = envHome ? resolve(envHome.startsWith('~/') ? join(homedir(), envHome.slice(2)) : envHome) : join(homedir(), '.dsh')
  return join(dshHome, 'cete')
}

/** Copy the former dsh-auklet profile before the default Cete store is created. */
export function migrateLegacyDataDir(targetDir: string): boolean {
  try {
    const target = resolve(targetDir)
    if (existsSync(join(target, 'bots.json'))) return false
    const legacy = join(resolve(target, '..'), 'auklet')
    if (!existsSync(join(legacy, 'bots.json'))) return false
    mkdirSync(target, { recursive: true })
    cpSync(legacy, target, { recursive: true, force: false, errorOnExist: false })
    const historyDir = join(target, 'history')
    if (existsSync(historyDir)) {
      for (const name of readdirSync(historyDir)) {
        if (!name.endsWith('.json')) continue
        const file = join(historyDir, name)
        const raw = readFileSync(file, 'utf8')
        if (raw.includes('/api/auklet/')) writeFileSync(file, raw.replaceAll('/api/auklet/', CETE_API_PREFIX), 'utf8')
      }
    }
    return true
  } catch {
    return false
  }
}
