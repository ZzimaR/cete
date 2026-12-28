import { inspectPhysicalDirectory } from '../workspace-paths.ts'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import type { BotRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/

/**
 * Validate and normalize an explicit working directory path syntax.
 * Only validates path syntax (no control characters, must be absolute or ~/...);
 * does NOT claim or enforce a filesystem sandbox.
 */
export function normalizeAndValidateCwd(raw?: string): string | undefined {
  if (raw === undefined || raw === null) return undefined
  const trimmed = String(raw).trim()
  if (!trimmed) return undefined
  if (CONTROL_CHAR_RE.test(trimmed)) {
    throw new CeteError('Working directory contains invalid control characters.', 'CETE_INVALID_ARGS')
  }
  let expanded = trimmed
  if (trimmed === '~') {
    expanded = homedir()
  } else if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    expanded = join(homedir(), trimmed.slice(2))
  }
  if (!isAbsolute(expanded)) {
    throw new CeteError(
      `Working directory "${trimmed}" must be an absolute path (or start with ~/ ).`,
      'CETE_INVALID_ARGS',
    )
  }
  return resolve(expanded)
}

const MAX_EXTRA_CWDS = 10

/**
 * Validate, normalize, and deduplicate optional additional working directories.
 * Excludes any path matching the primary working directory.
 * Rejects non-array values (other than undefined) and non-string items instead of silently clearing.
 */
export function normalizeExtraCwds(raw: unknown, primaryCwd?: string): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    throw new CeteError('Additional working directories (extraCwds) must be an array of path strings.', 'CETE_INVALID_ARGS')
  }
  if (raw.length === 0) return []
  const keyOf = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const seen = new Set<string>()
  if (primaryCwd) {
    const normPrimary = normalizeAndValidateCwd(primaryCwd)
    if (normPrimary) seen.add(keyOf(normPrimary))
  }
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new CeteError('Each entry in extraCwds must be a string path.', 'CETE_INVALID_ARGS')
    }
    const norm = normalizeAndValidateCwd(item)
    if (!norm) continue
    const k = keyOf(norm)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(norm)
    if (out.length > MAX_EXTRA_CWDS) {
      throw new CeteError(`At most ${MAX_EXTRA_CWDS} additional working directories are supported.`, 'CETE_INVALID_ARGS')
    }
  }
  return out
}

/** Keep grants attached to paths across removal, promotion or edits from an older client. */
export function writableDirectories(input: string[] | undefined, existing: BotRecord | undefined,
  cwd: string | undefined, extra: string[]): string[] | undefined {
  if (input === undefined && (!existing || (existing.workspaceWriteCwds === undefined && existing.cwd === cwd))) return
  const roots = [...(cwd ? [cwd] : []), ...extra]
  const key = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
  const requested = input === undefined
    ? existing?.workspaceWriteCwds ?? (existing?.cwd ? [existing.cwd] : [])
    : input
  if (!Array.isArray(requested) || requested.length > MAX_EXTRA_CWDS + 1) {
    throw new CeteError('Invalid workspace write grants.', 'CETE_INVALID_ARGS')
  }
  const granted = new Set<string>()
  for (const raw of requested) {
    const path = typeof raw === 'string' && normalizeAndValidateCwd(raw)
    if (!path || !roots.some(root => key(root) === key(path))) {
      if (input !== undefined) throw new CeteError('Write access requires a configured working directory.', 'CETE_INVALID_ARGS')
      continue
    }
    granted.add(key(path))
  }
  return roots.filter(root => granted.has(key(root)))
}

/** Validate new grants only. A stale saved path must not prevent unrelated edits. */
export function normalizeAndValidateExtraCwds(raw: unknown, primaryCwd?: string, previous: readonly string[] = []): string[] {
  const dirs = normalizeExtraCwds(raw, primaryCwd)
  for (const dir of dirs) {
    if (previous.includes(dir)) continue
    const check = inspectPhysicalDirectory(dir)
    if (!check.ok && check.reason === 'symlink') {
      const hint = check.physical ? ` (${check.physical})` : ''
      throw new CeteError(
        `Additional working directory "${dir}" contains a symlink; please specify the physical directory path${hint}.`,
        'CETE_INVALID_ARGS',
      )
    }
  }
  return dirs
}
