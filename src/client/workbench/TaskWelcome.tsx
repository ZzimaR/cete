import { useState } from 'react'
import { Icon } from '../icons.tsx'
import { t } from '../i18n.ts'
import { ceteApi } from '../api.ts'
import type { WorkSessions } from './useWorkSessions.ts'

const actions = [
  ['bot-researcher', 'folder', '打开项目', 'Orca 只读查看文件夹', 'chat'],
  ['bot-scribe', 'file', '整理一份材料', 'Lumi 提炼要点和待办', 'parallel'],
  ['room-acceptance', 'users', '体验多人协作', 'Lumi 起草，Moby 复核', 'review'],
] as const

export function TaskWelcome({ sessions, begin, canRead }: {
  canRead: boolean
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
        const name = cwd.split(/[/\\]/).filter(Boolean).pop() || cwd
        const session = await sessions.createProject(id, cwd, name.slice(0, 160), 'read-only')
        await ceteApi.recentProjects(session.project!.cwd).catch(() => undefined)
        await begin(id, t("请梳理这个项目的目录结构、启动方法和注意事项，先不要修改文件。"), false, session.id)
      } else if (id === 'bot-scribe') {
        await begin(id, t("请把下面的材料整理成要点和待办，标明负责人和截止日期。") + '\n\n', false)
      } else {
        // Earlier desktop versions seeded this room with three people in a different order.
        const writer = target.members.find(m => m.id === 'bot-scribe')?.name
        const reviewer = target.members.find(m => m.id === 'bot-architect')?.name
        const text = writer && reviewer ? '@' + writer + ' @' + reviewer + ' ' +
          t("请起草一封简短的上线通知，说明周五晚 8 点更新、预计停机 10 分钟，并复核时间和影响是否清楚。") : ''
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
    {error && <div role="alert" className="cete_modal_error">{error}</div>}
  </>
  return <>
    <div className="cete_starters cete_welcome_actions" aria-label={t("从任务开始")}>
      {actions.map(([id, icon, title, detail, mode]) =>
        <button type="button" key={id} data-mode={mode} className="cete_starter" disabled={busy} onClick={() => void start(id)}>
          <span className="cete_guide_icon"><Icon name={icon} size={19} /></span>
          <span><b>{t(title)}</b><small>{t(detail)}</small></span>
          <Icon name="arrowRight" size={14} />
        </button>)}
    </div>
    {error && <div role="alert" className="cete_modal_error">{error}</div>}
  </>
}
