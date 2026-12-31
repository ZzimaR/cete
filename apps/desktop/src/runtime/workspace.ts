import type { DesktopPolicy } from '@cete/contracts/desktop.ts'
import { folderReference } from '@cete/contracts/sessions/workspace.ts'
import { lstatSync, realpathSync } from 'node:fs'
import { relative, resolve, isAbsolute, sep } from 'node:path'

export interface FolderGrants {
  cwd?: string
  extraCwds: string[]
  writeCwds: string[]
  managed?: boolean
  webPermission?: DesktopPolicy | 'default'
  role?: string
  roleId?: string
  room?: string
  current?: () => boolean
}

const unsafe = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/
/** Names that hold keys or repository data. No tool may open them, whatever the folder grants say. */
export const protectedGlobs = ['.git', '.ssh', '.aws', '.gnupg', '.kube', '.env', '.env.*', '.npmrc', '.netrc', 'credentials', 'credentials.*',
  '.envrc', '.git-credentials', '.pypirc', '.authinfo', '.htpasswd', 'secrets.json', 'secrets.yaml', 'secrets.yml', '*.jks', '*.kdbx',
  'id_rsa', 'id_ed25519', 'id_dsa', 'id_ecdsa', '*.pfx', '*.pem', '*.key', '*.p12']
const protectedPattern = new RegExp(`^(?:${protectedGlobs.map(glob => glob.replaceAll('.', '\\.').replaceAll('*', '.*')).join('|')})$`, 'i')
const protectedName = (name: string) => unsafe.test(name) || protectedPattern.test(name)

function inside(root: string, path: string) {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

function validPath(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !unsafe.test(value) &&
    !(process.platform === 'win32' && (/^[\\/]{2}/.test(value) || /^[a-z]:(?![\\/])/i.test(value)))
}

export function checkedPath(root: string, raw: unknown): string {
  if (!validPath(raw)) throw Error('请提供工作区内的路径。')
  const path = resolve(root, raw)
  if (!inside(root, path)) throw Error('路径不在工作区内。')
  if (realpathSync.native(root) !== root) throw Error('工作区已变动，请重新选择目录。')
  let current = root
  for (const name of relative(root, path).split(sep)) {
    if (protectedName(name) || name.includes(':') || /[. ]$/.test(name)) throw Error('不能访问受保护的路径。')
    current = resolve(current, name)
    const stat = lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) throw Error('不允许访问链接。')
    // Reject an alias (e.g. a Windows short name) for a protected or more restricted path.
    if (stat && relative(current, realpathSync.native(current)) !== '') throw Error('请使用实际文件路径。')
  }
  return path
}

export function guardProfile(path: string, root: string, profile?: string) {
  if (!profile || !inside(profile, path)) return path
  const parts = relative(profile, root).split(sep)
  if (parts[0] === 'data' && parts[1] === 'workspaces' && ['rooms', 'bots'].includes(parts[2]!) &&
      parts.length === 4 && inside(root, path)) return path
  throw Error('禁止访问 Cete 个人数据目录。')
}

/** One immutable set of physical folders per invocation. Never inherit a parent's write grant. */
export function workspaceScope(cwd: string, profile?: string, access?: FolderGrants,
  previous?: ReadonlyMap<string, { dev: number; ino: number }>) {
  const [primary, ...others] = [cwd, ...(access?.extraCwds ?? [])].map((dir, index) => {
    if (!validPath(dir) || !isAbsolute(dir) || dir.split(sep).some(protectedName)) throw Error('工作目录路径无效或受保护。')
    const path = realpathSync.native(dir)
    const stat = lstatSync(dir)
    const prior = previous?.get(path)
    if (prior && (prior.dev !== stat.dev || prior.ino !== stat.ino)) throw Error('工作目录已被替换。')
    if (!stat.isDirectory() || stat.isSymbolicLink() || relative(dir, path) !== '') {
      throw Error('工作目录必须是实际目录，不能包含链接。')
    }
    if (profile && inside(profile, path)) {
      if (index || !access?.managed) throw Error('禁止访问 Cete 个人数据目录。')
      guardProfile(path, path, profile)
    }
    const write = (access?.writeCwds ?? [cwd]).some(grant => relative(path, grant) === '')
    return { path, write, dev: stat.dev, ino: stat.ino }
  })
  const folders = [primary!, ...others].map(r => r.path)
  const named = access?.managed ? folders.slice(1) : folders
  const roots = [primary!, ...others].sort((a, b) => b.path.length - a.path.length)
  const resolveFile = (raw: unknown, write = false) => {
    if (access?.current && !access.current()) throw Error('工作区权限已变动，请重新发起操作。')
    if (!validPath(raw)) throw Error('请提供有效的工作区路径。')
    const absolute = resolve(primary!.path, raw)
    const root = roots.find(r => inside(r.path, absolute))
    if (!root || (!isAbsolute(raw) && !inside(primary!.path, absolute))) throw Error('路径不在工作区内。')
    if (write && !root.write) throw Error('该工作目录仅允许读取。')
    const current = lstatSync(root.path)
    if (current.dev !== root.dev || current.ino !== root.ino) throw Error('工作目录已被替换。')
    const path = guardProfile(checkedPath(root.path, absolute), root.path, profile)
    return { path, root: root.path }
  }
  return {
    identities: new Map(roots.map(root => [root.path, root])),
    resolveFile,
    /** Relative inside the primary folder, absolute elsewhere, as the tools accept it. */
    displayPath: (path: string) => (inside(primary!.path, path) ? relative(primary!.path, path) : path).split(sep).join('/'),
    visibleChild: (parent: string, name: string, link: boolean) =>
      !link && !protectedName(name) && (!profile || !inside(profile, resolve(parent, name)) || !!access?.managed),
    folders,
    canWrite: roots.some(r => r.write),
    description: [primary!, ...others].map((r, index) =>
      (index ? 'Additional' : 'Primary') + (r.write ? ' (writable): ' : ' (read-only): ') + JSON.stringify(r.path) +
      (named.includes(r.path) ? ` ${folderReference(r.path, named)}` : '')
    ).join('\n'),
  }
}

export type WorkspaceScope = ReturnType<typeof workspaceScope>
