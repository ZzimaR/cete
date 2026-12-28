import { Notice } from '../../components/ui/Notice.tsx'
import { useEffect, useState } from 'react'
import type { BackupMode, BackupPreview, BackupStatus } from '@cete/contracts/desktop.ts'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow } from './rows.tsx'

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

  const hints = {
    export: t("保存一份可带走的明文副本，聊天内容可能含敏感信息。"),
    restore: t("用备份替换当前数据。仅从信任的来源恢复。"),
    import: t("导入前请退出 DSH，选择含 bots.json 的 Cete 目录。仅导入智能体、群聊、会话和技能。"),
  }
  return <SettingGroup title={t("备份与迁移")}
    note={t("包含智能体、群聊、会话文本、技能、普通记忆和定时任务。不含密钥、工作目录、附件和工具记录。")}>
    {preview ? <div className="cete_set_block"><div className="cete_backup_review" role="status">
      <strong>{choices[preview.mode]}</strong>
      <span dir="auto">{preview.path}</span>
      <div>{t("{targets} 个智能体与群聊 · {sessions} 个会话 · {messages} 条消息", {
        targets: preview.targets, sessions: preview.sessions, messages: preview.messages,
      })}</div>
      <div>{t("{skills} 个技能 · {memories} 条记忆 · {schedules} 个定时任务", {
        skills: preview.skills, memories: preview.memories, schedules: preview.schedules,
      })}</div>
      {preview.mode === 'export' ? <span>{t("数量为当前预览。下次启动时将导出退出前的最新数据。")}</span> : <>
        <strong>{t("下次启动时将替换当前数据。原目录会单独保留，不会合并。")}</strong>
        <span>{t("智能体恢复为只读并使用默认模型，记忆需要复核，定时任务保持停用。")}</span>
      </>}
      <div className="cete_workspace_actions">
        <button className="cete_btn" type="button" disabled={busy} onClick={cancel}>{t("取消")}</button>
        <button className={preview.mode === 'export' ? 'cete_btn cete_btn_primary' : 'cete_btn cete_btn_danger'}
          type="button" disabled={busy} onClick={() => confirm(preview.token)}>
          {preview.mode === 'export' ? t("确认导出") : t("确认替换数据")}
        </button>
      </div>
    </div></div> : <>
      {status && <div className="cete_set_block"><div className="cete_backup_review" role="status">
        <strong>{choices[status.mode]} · {pending ? t("已安排，请完全退出并重启应用。")
          : status.state === 'complete' ? t("已完成") : t("操作未完成，请检查路径与文件。")}</strong>
        <span dir="auto">{status.path}</span>
        {status.previous && <span>{t("原数据目录")} · {status.previous}</span>}
        <div><button type="button" className="cete_btn" disabled={busy} onClick={cancel}>
          {pending ? t("取消安排") : t("关闭")}
        </button></div>
      </div></div>}
      {!pending && (Object.keys(choices) as BackupMode[]).map(mode => <SettingRow key={mode} label={choices[mode]} hint={hints[mode]}>
        <button className="cete_btn" type="button" disabled={busy} aria-label={choices[mode]} onClick={() => review(mode)}>{mode === 'export' ? t("选择位置") : t("选择文件")}</button>
      </SettingRow>)}
    </>}
    {error && <Notice tone="error">{t("操作未完成，请检查路径与文件。")}</Notice>}
  </SettingGroup>
}
