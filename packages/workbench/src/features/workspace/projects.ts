import { useEffect, useState } from 'react'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'

const parts = (path: string) => path.split(/[\\/]/).filter(Boolean)

/** Windows spells the same folder in several ways. */
export function folderKey(path = '') {
  if (path === '/') return path
  const key = path.replace(/[\\/]+$/, '')
  return /^([a-z]:|\\\\)/i.test(key) ? key.replaceAll('/', '\\').toLowerCase() : key
}

/** The last folder of a path. Two folders of the same name also show the one above. */
export function projectName(path = '', others: readonly string[] = []) {
  const own = parts(path)
  const name = own.at(-1)
  if (!name) return path || t("Managed workspace")
  const alike = others.some(other => folderKey(other) !== folderKey(path) && parts(other).at(-1)?.toLowerCase() === name.toLowerCase())
  return alike && own.length > 1 ? own.slice(-2).join('/') : name
}

/** For showing names. An empty list only hides them. */
export function useProjects() {
  const [projects, setProjects] = useState<ProjectRecord[]>([])
  useEffect(() => {
    let current = true
    void ceteApi.listProjects().then(list => { if (current) setProjects(list) }).catch(() => {})
    return () => { current = false }
  }, [])
  return projects
}

/** The name behind an id saved with a memory. */
export function projectLabel(projects: readonly ProjectRecord[], id: string) {
  const project = projects.find(item => item.id === id)
  return project ? projectName(project.cwd, projects.map(item => item.cwd)) : t("Unknown project")
}

export function projectAt(projects: readonly ProjectRecord[], cwd?: string) {
  return cwd ? projects.find(project => folderKey(project.cwd) === folderKey(cwd)) : undefined
}
