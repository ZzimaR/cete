import { release } from 'node:os'

const repo = 'https://github.com/ZzimaR/cete'
type Release = { tag_name: string; draft?: boolean; prerelease?: boolean; assets: { name: string }[] }

export function feedbackUrl(version: string) {
  const url = new URL(repo + '/issues/new')
  url.searchParams.set('body', '\n\n---\nCete Desktop ' + version + '\n' + process.platform + ' ' + release() + ' ' + process.arch)
  return url.href
}

/** Plugin releases share the repository and have their own numbering. */
export function newerDesktop(releases: Release[], version: string, platform = process.platform) {
  const packageName = platform === 'win32' ? /\.(exe|msi|zip)$/i : platform === 'darwin' ? /\.(dmg|pkg|zip)$/i : /\.(AppImage|deb|rpm)$/i
  const parse = (name: string) => /^(?:desktop-)?v?(\d+)\.(\d+)\.(\d+)$/.exec(name)?.slice(1).map(Number)
  let best = parse(version.split('-')[0]!)
  if (!best) return
  let tag: string | undefined
  for (const item of releases) {
    const parts = parse(item.tag_name)
    if (!parts || item.draft || item.prerelease || !item.assets.some(a =>
      /^cete[-_.]/i.test(a.name) && packageName.test(a.name) &&
      (!/\.zip$/i.test(a.name) || (platform === 'win32' ? /win(?:dows|32)?[-_.]/i : /(?:mac|darwin)[-_.]/i).test(a.name)))) continue
    const diff = parts.findIndex((n, i) => n !== best![i])
    if (diff >= 0 ? parts[diff]! > best[diff]! : !tag && version.includes('-')) {
      tag = item.tag_name
      best = parts
    }
  }
  return tag
}

export async function checkRelease(version: string) {
  const response = await fetch('https://api.github.com/repos/ZzimaR/cete/releases?per_page=100', {
    redirect: 'error', signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) throw Error()
  const tag = newerDesktop(await response.json() as Release[], version)
  return tag ? { tag, url: repo + '/releases/tag/' + tag } : {}
}
