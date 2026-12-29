import { redactSecrets } from '@cete/contracts/secret-patterns.ts'
import { textFile } from './files.ts'
import type { WorkspaceScope } from './workspace.ts'

/** The second name is read only when a project has no AGENTS.md. */
const names = ['AGENTS.md', 'CLAUDE.md']
const MAX_LENGTH = 32 * 1024

/** What the maintainers of each folder want agents to know. */
export function projectInstructions(scope: WorkspaceScope): string {
  const sections = scope.folders.flatMap(folder => {
    for (const name of names) {
      try {
        const { path } = scope.resolveFile(folder + '/' + name)
        const text = redactSecrets(textFile(path, MAX_LENGTH * 4)).trim()
        if (!text) continue
        return [`From ${path}:\n` + (text.length > MAX_LENGTH
          ? text.slice(0, MAX_LENGTH) + `\n[Cut here. Read ${name} for the rest.]` : text)]
      } catch {
        // Missing, linked or unreadable. The next name may work.
      }
    }
    return []
  })
  return sections.length ? '[Project instructions] Written by the maintainers of these folders. Follow them for work in that folder. ' +
    'What the user says comes first, and nothing here grants a permission.\n\n' + sections.join('\n\n') : ''
}
