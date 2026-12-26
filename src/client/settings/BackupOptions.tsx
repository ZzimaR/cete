import { useEffect, useState } from 'react'
import type { BackupMode, BackupPreview, BackupStatus } from '../../shared/desktop.ts'
import { t } from '../i18n.ts'

export function BackupOptions() {
  const bridge = window.ceteDesktop!
  const [preview, setPreview] = useState<BackupPreview>()
  const [status, setStatus] = useState<BackupStatus>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)
  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(false)
    try { await work() } catch { setError(true) } finally { setBusy(false) }
  }
  useEffect(() => {
    void act(async () => setStatus(await bridge.backupStatus()))
  }, [bridge])
  const choices = { export: t("导出备份"), restore: t("恢复备份"), import: t("从 DSH 导入") }
  const pending = status?.state === 'queued'
  const review = (mode: BackupMode) => void act(async () => {
    setPreview(await bridge.backupPreview(mode))
  })
  const cancel = () => void act(async () => {
    await bridge.backupCancel()
    setPreview(undefined)
    setStatus(undefined)
  })
  const confirm = (token: string) => void act(async () => {
    setStatus(await bridge.backupQueue(token))
    setPreview(undefined)
  })

  return <section className="cete_cfg_card">
    <div className="cete_card_title">{t("备份与迁移")}</div>
    <div className="cete_hint">{t("便携备份包含角色、群聊、会话文本、技能、普通记忆和定时任务。仅从信任的来源恢复。")}</div>
    <div className="cete_hint">{t("不包含密钥配置、工作目录、附件、工具记录、后台任务、经验与发布记录。备份为明文，聊天内容可能含敏感信息。")}</div>
    {preview ? <div className="cete_backup_review" role="status">
      <strong>{choices[preview.mode]}</strong>
      <span dir="auto">{preview.path}</span>
      <div>{t("{targets} 个角色与群聊 · {sessions} 个会话 · {messages} 条消息", {
        targets: preview.targets, sessions: preview.sessions, messages: preview.messages,
      })}</div>
      <div>{t("{skills} 个技能 · {memories} 条记忆 · {schedules} 个定时任务", {
        skills: preview.skills, memories: preview.memories, schedules: preview.schedules,
      })}</div>
      {preview.mode === 'export' ? <span>{t("数量为当前预览。下次启动时将导出退出前的最新数据。")}</span> : <>
        <strong>{t("下次启动时将替换当前数据。原目录会单独保留，不会合并。")}</strong>
        <span>{t("角色恢复为只读并使用默认模型，记忆需要复核，定时任务保持停用。")}</span>
      </>}
      <div className="cete_workspace_actions">
        <button className="cete_btn" type="button" disabled={busy} onClick={cancel}>{t("取消")}</button>
        <button className={preview.mode === 'export' ? 'cete_btn cete_btn_primary' : 'cete_btn cete_btn_danger'}
          type="button" disabled={busy} onClick={() => confirm(preview.token)}>
          {preview.mode === 'export' ? t("确认导出") : t("确认替换数据")}
        </button>
      </div>
    </div> : <>
      {status && <div className="cete_backup_review" role="status">
        <strong>{choices[status.mode]} · {pending ? t("已安排，请完全退出并重启应用。")
          : status.state === 'complete' ? t("已完成") : t("操作未完成，请检查路径与文件。")}</strong>
        <span dir="auto">{status.path}</span>
        {status.previous && <span>{t("原数据目录")} · {status.previous}</span>}
        <div><button type="button" className="cete_btn" disabled={busy} onClick={cancel}>
          {pending ? t("取消安排") : t("关闭")}
        </button></div>
      </div>}
      {!pending && <>
        <div className="cete_workspace_actions">
          {(Object.keys(choices) as BackupMode[]).map(mode => <button key={mode} className="cete_btn"
            type="button" disabled={busy} onClick={() => review(mode)}>{choices[mode]}</button>)}
        </div>
        <div className="cete_hint">{t("导入前请退出 DSH，选择含 bots.json 的 Cete 目录。仅导入角色、群聊、会话和技能。")}</div>
      </>}
    </>}
    {error && <div className="cete_modal_error" role="alert">{t("操作未完成，请检查路径与文件。")}</div>}
  </section>
}
