import { desktopPolicies } from '@cete/contracts/desktop.ts'
import { useState, type Dispatch, type SetStateAction } from 'react'
import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { TagChipsInput } from '../../components/ui/ui.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { localize, t } from '../../i18n/index.ts'
import { permissionOptions, permissionOptionOrder, useStandingPolicy } from './permissionOptions.ts'

export function FullAccessWarning({ confirm, cancel }: { confirm(): void; cancel(): void }) {
  return <Notice tone="warning" title={t("确认完全放行？")} actions={<>
    <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("取消")}</button>
    <button type="button" className="cete_btn cete_btn_sm" onClick={confirm}>{t("确认放行")}</button>
  </>}>
    {t("命令没有沙箱，会以你的系统账户运行，可读写工作区外的文件。子智能体也会继承此权限。仅对可信任务开启。")}
  </Notice>
}

export function PermissionField({ desktop, permission, permissionPresets, openPermissions, setPermission }: {
  desktop: boolean
  permission: AgentPermissionPreset | ''
  permissionPresets: readonly AgentPermissionPreset[]
  openPermissions: boolean
  setPermission: (value: AgentPermissionPreset | '') => void
}) {
  const [confirming, setConfirming] = useState(false)
  const options = permissionOptions(desktop)
  const standing = useStandingPolicy()
  const choose = (id: AgentPermissionPreset | '') => {
    setConfirming(false)
    setPermission(id)
  }
  const missingPermission = Boolean(permission && !permissionPresets.includes(permission))
  const choices: readonly AgentPermissionPreset[] = desktop ? desktopPolicies : permissionOptionOrder
  return (
    <div className="cete_field">
      <div className="cete_field_head_row">
        <span className="cete_label">{t("执行权限")}</span>
        {!desktop && <button
          type="button"
          className="cete_filter_pill cete_perm_default_btn"
          data-active={permission === ''}
          disabled={!permissionPresets.length && !permission}
          onClick={() => choose('')}
        >
          {t("跟随 DSH 默认设置")}
        </button>}
      </div>
      <div className="cete_perm_grid" role="radiogroup" aria-label={t("执行权限")}>
        {choices.map((id, idx) => {
          const card = options[id]
          const available = permissionPresets.includes(id)
          const active = (permission || (desktop ? standing : '')) === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              autoFocus={openPermissions && (active || (!desktop && !permission && idx === 0))}
              disabled={!available}
              className="cete_perm_card"
              data-active={active}
              data-danger={card.danger || undefined}
              onClick={() => desktop && card.danger && !active ? setConfirming(true) : choose(id)}
            >
              <span className="cete_perm_card_head">
                <span className="cete_perm_card_title">{card.title}</span>
                {card.danger ? <span className="cete_chip" data-tone="error">{t("高权限")}</span> : null}
                {!available ? <span className="cete_chip">{t("不可用")}</span> : null}
              </span>
              <span className="cete_perm_card_desc">{card.desc}</span>
            </button>
          )
        })}
      </div>
      {confirming && <FullAccessWarning cancel={() => setConfirming(false)} confirm={() => choose('danger-full-access')} />}
      <span className="cete_hint" role="status">
        {desktop ? t("扩展和名单修改始终逐次确认。命令没有沙箱，可访问工作区外的文件。")
          : missingPermission ? t("所选预设已不可用，执行将暂停。请重新选择或恢复对应插件。")
          : permission ? options[permission].hint ?? options[permission].desc
          : permissionPresets.length ? t("沿用 DSH 的会话权限。")
          : t("当前宿主未提供可选权限，将沿用 DSH 的会话设置。")}
      </span>
      <span className="cete_hint">{t("保存后适用于该智能体的新会话，包括群聊和后台任务。不会自动重试失败的操作。")}</span>
    </div>
  )
}

const COMMON_DENIABLE_TOOLS: readonly { id: string; label: string; hostOnly?: boolean }[] = localize([
  { id: 'pwsh', label: '终端 (pwsh)' },
  { id: 'bash', label: '终端 (bash)' },
  { id: 'write', label: '新建文件 (write)' },
  { id: 'edit', label: '编辑文件 (edit)' },
  { id: 'apply_patch', hostOnly: true, label: '补丁修改 (patch)' },
  { id: 'web_search', label: '搜索网页 (web_search)' },
  { id: 'web_fetch', label: '读取网页 (web_fetch)' },
  { id: 'subagent', label: '子智能体 (subagent)' },
  { id: 'cete_dm', label: '私信队友 (cete_dm)' },
  { id: 'cete_delegate_async', label: '派发后台任务' },
  { id: 'cete_memory_write', label: '写入记忆' },
] as const)

const COMMON_TOOL_IDS = new Set(COMMON_DENIABLE_TOOLS.map(item => item.id))

export function DeniedToolsField({ desktop, deniedTools, setDeniedTools }: {
  desktop: boolean
  deniedTools: string[]
  setDeniedTools: Dispatch<SetStateAction<string[]>>
}) {
  const toggleDeniedTool = (toolId: string) => {
    setDeniedTools(prev => (prev.includes(toolId) ? prev.filter(id => id !== toolId) : [...prev, toolId]))
  }
  const customDeniedTools = deniedTools.filter(id => !COMMON_TOOL_IDS.has(id))
  return (
    <div className="cete_field">
      <div className="cete_field_head_row">
        <span className="cete_label">
          {desktop ? t("禁用工具（可选）") : t("禁用宿主工具（可选）")}
          {deniedTools.length > 0 ? ` · ${deniedTools.length}` : ''}
        </span>
        {deniedTools.length > 0 ? (
          <button type="button" className="cete_folder_promote" onClick={() => setDeniedTools([])}>
            {t("全部放行")}
          </button>
        ) : null}
      </div>
      <div className="cete_tool_chips">
        {COMMON_DENIABLE_TOOLS.filter(item => !desktop || !item.hostOnly).map(item => {
          const denied = deniedTools.includes(item.id)
          return (
            <button
              key={item.id}
              type="button"
              className="cete_tool_chip"
              data-denied={denied}
              aria-pressed={denied}
              onClick={() => toggleDeniedTool(item.id)}
            >
              {denied ? <Icon name="x" size={11} /> : null}
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
      <TagChipsInput
        values={customDeniedTools}
        ariaLabel={t("自定义禁用工具名")}
        placeholder={t("其他工具名，输入后按回车禁用…")}
        onChange={nextCustom => {
          const presetDenied = deniedTools.filter(id => COMMON_TOOL_IDS.has(id))
          setDeniedTools([...presetDenied, ...nextCustom.filter(id => !COMMON_TOOL_IDS.has(id))])
        }}
      />
    </div>
  )
}
