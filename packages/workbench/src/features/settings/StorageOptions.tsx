import { Notice } from '../../components/ui/Notice.tsx'
import { useState } from 'react'
import type { CeteStatusSnapshot } from '@cete/contracts/types.ts'
import { ceteApi } from '../../api/index.ts'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { fileSize } from '../../components/ui/fileSize.ts'
import { t } from '../../i18n/index.ts'
import { modelLabel } from '../models/modelLabels.ts'
import { SettingGroup, SettingRow } from './rows.tsx'

type CleanupTarget = 'history' | 'attachments' | 'workspaces'

export function StorageOptions({ status, statusError, onChanged }: {
  status?: CeteStatusSnapshot; statusError: string; onChanged: () => void
}) {
  const [cleanupConfirm, setCleanupConfirm] = useState<CleanupTarget | null>(null)
  const [folderError, setFolderError] = useState(false)
  const [cleaningUp, setCleaningUp] = useState(false)
  const [cleanupNotice, setCleanupNotice] = useState('')
  const [workspaceUse, setWorkspaceUse] = useState<Awaited<ReturnType<typeof ceteApi.measureWorkspaces>> | 'unknown'>()

  const confirmCleanup = async () => {
    if (!cleanupConfirm) return
    setCleaningUp(true)
    setCleanupNotice('')
    try {
      const res = await ceteApi.cleanupStorage({
        clearHistory: cleanupConfirm === 'history',
        clearAttachments: cleanupConfirm === 'attachments',
        clearWorkspaces: cleanupConfirm === 'workspaces',
      })
      setCleanupConfirm(null)
      onChanged()
      if (cleanupConfirm === 'history') setCleanupNotice(t("已清理 {count} 条对话记录", { count: res.historyCleared }))
      else if (cleanupConfirm === 'attachments') setCleanupNotice(t("已清理 {count} 个附件缓存", { count: res.attachmentsCleared }))
      else setCleanupNotice(t("已清理 {count} 个托管工作目录", { count: res.workspacesCleared }))
      setTimeout(() => setCleanupNotice(''), 3500)
    } catch (err) {
      setCleanupConfirm(null)
      setCleanupNotice(t("清理失败：{error}", { error: err instanceof Error ? err.message : String(err) }))
    } finally {
      setCleaningUp(false)
    }
  }

  const askWorkspaceCleanup = () => {
    setWorkspaceUse(undefined)
    setCleanupConfirm('workspaces')
    void ceteApi.measureWorkspaces().then(setWorkspaceUse, () => setWorkspaceUse('unknown'))
  }
  const workspaceMessage = workspaceUse === undefined ? t("正在统计文件…")
    : workspaceUse === 'unknown' ? t("无法统计文件数量。继续将永久删除智能体在托管目录中创建的全部文件。")
    : !workspaceUse.files ? t("托管目录里没有文件。")
    : t("将永久删除智能体创建的 {count} 个文件（{size}），你自己指定的项目目录不受影响。需要保留的内容请先从这里复制：{path}", {
      count: workspaceUse.files + (workspaceUse.partial ? '+' : ''), size: fileSize(workspaceUse.bytes), path: workspaceUse.path,
    })

  const CLEANUP_META: Record<CleanupTarget, { title: string; message: string; confirmLabel: string }> = {
    history: {
      title: t("清理全部对话历史"),
      message: t("将清空所有智能体与群聊的历史对话记录（不会删除智能体本身）。此操作无法撤销。"),
      confirmLabel: t("确认清理历史"),
    },
    attachments: {
      title: t("清理附件缓存"),
      message: t("将删除所有已上传的图片与文件附件缓存。历史消息中的附件将无法再预览。"),
      confirmLabel: t("确认清理附件"),
    },
    workspaces: {
      title: t("清理全部托管工作目录"),
      message: workspaceMessage,
      confirmLabel: t("确认清理工作区"),
    },
  }

  const reading = statusError || t("正在读取…")
  return <>
    <SettingGroup title={t("清理")} note={t("仅清理 Cete 托管目录，不会影响外部自定义路径")}>
      {cleanupNotice && <div className="cete_set_block"><Notice>{cleanupNotice}</Notice></div>}
      <SettingRow label={t("对话历史")} hint={t("清空全部智能体与群聊的历史消息")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('history')}>{t("清理历史")}</button>
      </SettingRow>
      <SettingRow label={t("附件缓存")} hint={t("删除已上传的图片与文件附件缓存")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={() => setCleanupConfirm('attachments')}>{t("清理附件")}</button>
      </SettingRow>
      <SettingRow label={t("托管工作区")} hint={t("清空智能体在 Cete 托管目录中创建的文件")}>
        <button type="button" className="cete_btn cete_btn_danger" onClick={askWorkspaceCleanup}>{t("清理工作区")}</button>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title={t("运行状态")}>
      <SettingRow label={t("内容")}><span className="cete_set_value">{status
        ? t("{bots} 个智能体 · {rooms} 个群聊 · {skills} 个技能 · {models} 个模型", {
          bots: status.botsCount, rooms: status.roomsCount, skills: status.skillsCount, models: status.models.length,
        }) : reading}</span></SettingRow>
      {status && <>
        <SettingRow label={t("默认模型")}><span className="cete_set_value">{status.defaultSelection ? modelLabel(status.defaultSelection.model) : t("未设置")}</span></SettingRow>
        <SettingRow label={t("工具执行")}><span className="cete_set_value" data-ok={status.hasAgents}>{status.hasAgents ? t("可用") : t("不可用")}</span></SettingRow>
        <SettingRow label={window.ceteDesktop ? t("工具审批") : t("宿主审批")}><span className="cete_set_value" data-ok={status.hasApproval}>{status.hasApproval ? t("已接入") : t("未挂载")}</span></SettingRow>
        <SettingRow label={t("数据目录")} hint={window.ceteDesktop ? <code>{status.dataDir}</code> : t("在宿主配置中修改，重启后生效。")}>
          {!window.ceteDesktop ? <code className="cete_set_value">{status.dataDir}</code> : <button type="button" className="cete_btn" onClick={() => void window.ceteDesktop!.openDataFolder().then(() => setFolderError(false), () => setFolderError(true))}>
            {folderError ? t("打不开，请重试") : t("打开文件夹")}</button>}</SettingRow>
      </>}
    </SettingGroup>
    {cleanupConfirm && <ConfirmDialog
      title={CLEANUP_META[cleanupConfirm].title}
      message={CLEANUP_META[cleanupConfirm].message}
      confirmLabel={CLEANUP_META[cleanupConfirm].confirmLabel}
      busy={cleaningUp || (cleanupConfirm === 'workspaces' && workspaceUse === undefined)}
      onConfirm={() => void confirmCleanup()}
      onCancel={() => setCleanupConfirm(null)}
    />}
  </>
}
