import { execFile, spawn } from 'node:child_process'
import { basename, isAbsolute, join, relative } from 'node:path'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import type { QuotaSource, QuotaWindow } from '@cete/contracts/desktop.ts'
import { codexUsage } from './codex-usage.ts'
import { quotaLabel } from './quota-label.ts'

const run = promisify(execFile)

// Never resolve programs through PATH or from the open project. The renderer selects only a source.
const locations = {
  antigravity: String.raw`$file = Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'
$publisher = 'Google LLC'`,
  codex: String.raw`$file = Join-Path (Get-AppxPackage -Name OpenAI.Codex).InstallLocation 'app\resources\codex.exe'
$publisher = 'OpenAI OpCo, LLC'`,
}
async function readQuota(source: QuotaSource) {
  const { SystemRoot, LOCALAPPDATA, APPDATA, USERPROFILE, ProgramData, ProgramFiles, TEMP, TMP } = process.env
  if (process.platform !== 'win32' || !SystemRoot || !isAbsolute(SystemRoot)) return
  const home = process.env.CODEX_HOME
  if (source === 'codex' && home && (!USERPROFILE || !isAbsolute(home) || relative(join(USERPROFILE, '.codex'), home))) return
  const cwd = join(SystemRoot, 'System32')
  const env = { SystemRoot, LOCALAPPDATA, APPDATA, USERPROFILE, ProgramData, ProgramFiles, TEMP, TMP }
  const options = { env, cwd, timeout: 12000, maxBuffer: 256 * 1024, windowsHide: true }
  const script = `$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\\Modules"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
` + locations[source] + `
if ($file -notmatch '^[A-Za-z]:\\\\') { exit 1 }
for ($path = $file; $path; $path = Split-Path -Parent $path) {
  if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { exit 1 }
}
$lock = [IO.File]::Open($file, 'Open', 'Read', 'Read')
$sig = Get-AuthenticodeSignature -LiteralPath $file
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.GetNameInfo('SimpleName', $false) -ne $publisher) { exit 1 }
[Console]::WriteLine($file)
[Console]::ReadLine() | Out-Null
$lock.Dispose()`
  // Keep the signed file locked while the CLI runs. Only the fixed client receives the usage command.
  const check = spawn(join(cwd, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { env, cwd, timeout: 25000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: check.stdout })
  check.stdin.on('error', () => {})
  try {
    const file = await Promise.race([
      once(lines, 'line').then(([value]) => String(value).trim()),
      once(check, 'close').then(() => ''),
    ])
    if (!isAbsolute(file) || basename(file).toLowerCase() !== (source === 'codex' ? 'codex.exe' : 'agy.exe')) return
    if (source === 'codex') return await codexUsage(file)
    const { stdout } = await run(file, ['usage', '--json'], options)
    return antigravityWindows(JSON.parse(stdout.trim()))
  } finally {
    lines.close()
    check.stdin.end()
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function antigravityWindows(response: unknown) {
  if (!record(response) || !record(response.command) || response.command.name !== 'usage' || !record(response.command.data)) return
  const groups = response.command.data.groups
  if (!Array.isArray(groups)) return
  const windows: QuotaWindow[] = []
  for (const group of groups) {
    if (!record(group) || !Array.isArray(group.buckets)) continue
    const label = quotaLabel(group.name)
    if (!label) continue
    for (const bucket of group.buckets) {
      if (!record(bucket)) continue
      const { remaining_fraction: fraction, reset_time: reset } = bucket
      const name = quotaLabel(bucket.name)
      if (!name || typeof fraction !== 'number' || !(fraction >= 0 && fraction <= 1)) continue
      const resetAt = typeof reset === 'string' ? Date.parse(reset) : NaN
      windows.push({ group: label, name, remaining: fraction * 100,
        ...(Number.isFinite(resetAt) && { resetAt }) })
    }
  }
  return windows.length ? windows : undefined
}

/** Coalesce concurrent views, including failures, without saving account data to disk. */
export function quotaReader(read: (source: QuotaSource) => Promise<QuotaWindow[] | undefined>) {
  const cache = new Map<QuotaSource, { until: number; value: Promise<QuotaWindow[] | undefined> }>()
  return (source: unknown) => {
    if (source !== 'antigravity' && source !== 'codex') return
    const previous = cache.get(source)
    if (previous && previous.until > Date.now()) return previous.value
    const value = read(source).catch(() => undefined)
    cache.set(source, { until: Date.now() + 60_000, value })
    return value
  }
}

export const planUsage = quotaReader(readQuota)
