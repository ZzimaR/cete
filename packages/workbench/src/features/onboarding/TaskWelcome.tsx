import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { ceteApi } from '../../api/index.ts'
import { StarterList, type Starter } from './StarterList.tsx'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { projectName } from '../workspace/projects.ts'

const actions = [
  ['bot-researcher', 'folder', 'Open a project and see how it runs'],
  ['bot-scribe', 'file', 'Turn notes into key points and action items'],
  ['room-acceptance', 'users', 'Watch two agents write a notice together'],
] as const

/** The first three starters open the agent or room that does the work. */
export function TaskWelcome({ sessions, begin, more }: {
  more: readonly Starter[]
  sessions: WorkSessions
  begin: (id: string, text: string, review: boolean, projectSession?: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async (id: typeof actions[number][0]) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      // Cancelling the native dialog should leave the roster untouched.
      const cwd = id === 'bot-researcher' ? await window.ceteDesktop.chooseFolder() : undefined
      if (id === 'bot-researcher' && !cwd) return
      const target = await ceteApi.openStarter(id)
      if (cwd) {
        // Never resume another session's write grant or replace an existing draft.
        const session = await sessions.createProject(id, cwd, projectName(cwd).slice(0, 160), 'read-only')
        await ceteApi.listProjects({ action: 'open', cwd: session.project!.cwd, targetId: id }).catch(() => undefined)
        await begin(id, t("Describe the folder structure, how to start the project and what to watch for. Leave files unchanged."), false, session.id)
      } else if (id === 'bot-scribe') {
        await begin(id, t("Summarize the following material and list action items with owners and deadlines.") + '\n\n', false)
      } else {
        // Earlier desktop versions seeded this room with three people in a different order.
        const writer = target.members.find(m => m.id === 'bot-scribe')?.name
        const reviewer = target.members.find(m => m.id === 'bot-architect')?.name
        const text = writer && reviewer ? '@' + writer + ' @' + reviewer + ' ' +
          t("Draft a short release notice for Friday at 8 pm with ten minutes of downtime. Say clearly what users will notice.") : ''
        await begin(id, text, Boolean(text))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not open this task. Try again."))
    } finally { setBusy(false) }
  }
  return <>
    <StarterList busy={busy} items={[...actions.map(([id, icon, label]) => ({ icon, label, run: () => void start(id) })), ...more]} />
    {error && <Notice tone="error">{error}</Notice>}
  </>
}
