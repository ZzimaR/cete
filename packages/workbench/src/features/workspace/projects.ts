import { folderKey, folderLabel } from '@cete/contracts/sessions/workspace.ts'
import { useEffect, useState } from 'react'
import type { ProjectRecord } from '@cete/contracts/projects.ts'
import { ceteApi } from '../../api/index.ts'
import { t } from '../../i18n/index.ts'

export { folderKey }

export function projectName(path = '', others: readonly string[] = []) {
  return folderLabel(path, others) || t("Managed workspace")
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
