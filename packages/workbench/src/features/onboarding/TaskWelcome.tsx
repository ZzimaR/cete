import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import { t } from '../../i18n/index.ts'
import { ceteApi } from '../../api/index.ts'
import { StarterList, type Starter } from './StarterList.tsx'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { projectName } from '../workspace/projects.ts'

const actions = [
  ['bot-researcher', 'folder', '打开一个项目，先看看它怎么跑起来'],
  ['bot-scribe', 'file', '整理一份材料，提炼要点和待办'],
  ['room-acceptance', 'users', '看两位智能体协作写一封通知'],
] as const

/** The first three starters open the agent or room that does the work. */
export function TaskWelcome({ sessions, begin, canRead, more }: {
  canRead: boolean
  more: readonly Starter[]
  sessions: WorkSessions
  begin: (id: string, text: string, review: boolean, projectSession?: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [path, setPath] = useState<string>()
  const start = async (id: typeof actions[number][0]) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      // Cancelling the native dialog should leave the roster untouched.
      if (id === 'bot-researcher' && !canRead) {
        setError(t("当前宿主未提供只读权限，请在智能体设置中选择工作目录。"))
        return
      }
      if (id === 'bot-researcher' && !window.ceteDesktop && path === undefined) {
        setPath('')
        return
      }
      const cwd = id === 'bot-researcher' ? window.ceteDesktop
        ? await window.ceteDesktop.chooseFolder() : path?.trim() : undefined
      if (id === 'bot-researcher' && !cwd) return
      const target = await ceteApi.openStarter(id)
      if (cwd) {
        // Never resume another session's write grant or replace an existing draft.
        const session = await sessions.createProject(id, cwd, projectName(cwd).slice(0, 160), 'read-only')
        await ceteApi.listProjects({ action: 'open', cwd: session.project!.cwd }).catch(() => undefined)
        await begin(id, t("请梳理这个项目的目录结构、启动方法和注意事项，先不要修改文件。"), false, session.id)
      } else if (id === 'bot-scribe') {
        await begin(id, t("请把下面的材料整理成要点和待办，标明负责人和截止日期。") + '\n\n', false)
      } else {
        // Earlier desktop versions seeded this room with three people in a different order.
        const writer = target.members.find(m => m.id === 'bot-scribe')?.name
        const reviewer = target.members.find(m => m.id === 'bot-architect')?.name
        const text = writer && reviewer ? '@' + writer + ' @' + reviewer + ' ' +
          t("请起草一封简短的上线通知，说明周五晚 8 点更新、预计停机 10 分钟，写清楚对用户的影响。") : ''
        await begin(id, text, Boolean(text))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("暂时无法打开，请重试。"))
    } finally { setBusy(false) }
  }
  if (path !== undefined) return <>
    <form className="cete_start_path" onSubmit={event => { event.preventDefault(); void start('bot-researcher') }}>
      <label>{t("输入 DSH 宿主上的文件夹绝对路径")}
        <input autoFocus className="cete_input" value={path} disabled={busy} onChange={e => setPath(e.target.value)} />
      </label>
      <button className="cete_btn" type="button" disabled={busy} onClick={() => { setPath(undefined); setError('') }}>{t("取消")}</button>
      <button className="cete_btn cete_btn_primary" disabled={busy || !path.trim()}>{t("只读打开")}</button>
    </form>
    {error && <Notice tone="error">{error}</Notice>}
  </>
  return <>
    <StarterList busy={busy} items={[...actions.map(([id, icon, label]) => ({ icon, label, run: () => void start(id) })), ...more]} />
    {error && <Notice tone="error">{error}</Notice>}
  </>
}
