import { desktopPolicies } from '@cete/contracts/desktop.ts'
import type { Dispatch, SetStateAction } from 'react'
import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { TagChipsInput } from '../../components/ui/ui.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { localize, t } from '../../i18n/index.ts'
import { permissionOptions, permissionOptionOrder } from './permissionOptions.ts'

export function PermissionField({ desktop, permission, permissionPresets, openPermissions, setPermission }: {
  desktop: boolean
  permission: AgentPermissionPreset | ''
  permissionPresets: readonly AgentPermissionPreset[]
  openPermissions: boolean
  setPermission: (value: AgentPermissionPreset | '') => void
}) {
  const missingPermission = Boolean(permission && !permissionPresets.includes(permission))
  const choices: readonly AgentPermissionPreset[] = desktop ? desktopPolicies : permissionOptionOrder
  return (
    <div className="cete_field">
      <div className="cete_field_head_row">
        <span className="cete_label">{t("执行权限")}</span>
        <button
          type="button"
          className="cete_filter_pill cete_perm_default_btn"
          data-active={permission === ''}
          disabled={!permissionPresets.length && !permission}
          onClick={() => setPermission('')}
        >
          {desktop ? t("跟随桌面默认设置") : t("跟随 DSH 默认设置")}
        </button>
      </div>
      <div className="cete_perm_grid" role="radiogroup" aria-label={t("执行权限")}>
        {choices.map((id, idx) => {
          const card = permissionOptions[id]
          const available = permissionPresets.includes(id)
          const active = permission === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              autoFocus={openPermissions && (active || (!permission && idx === 0))}
              disabled={!available}
              className="cete_perm_card"
              data-active={active}
              data-danger={card.danger || undefined}
              onClick={() => setPermission(id)}
            >
              <span className="cete_perm_card_head">
                <span className="cete_perm_card_title">{card.title}</span>
                {card.danger ? <span className="cete_chip" data-tone="error">{t("高权限")}</span> : null}
                {!available ? <span className="cete_chip">{t("不可用")}</span> : null}
              </span>
              <span className="cete_perm_card_desc">{desktop && id === 'workspace-write'
                ? t("可以修改工作区内的文件并运行命令，每次都会先问你。命令不受工作区限制，批准前请看清内容。") : card.desc}</span>
            </button>
          )
        })}
      </div>
      <span className="cete_hint" role="status" style={missingPermission || permission === 'danger-full-access' ? { color: 'var(--cete-err)' } : undefined}>
        {desktop ? permission === 'read-only' ? t("只能查看和搜索工作区文件，不能运行命令。联网前会先问你。") : t("可以修改工作区内的文件并运行命令，每次都会先问你。命令不受工作区限制，批准前请看清内容。")
          : missingPermission ? t("所选预设已不可用，执行将暂停。请重新选择或恢复对应插件。")
          : permission ? permissionOptions[permission].hint ?? permissionOptions[permission].desc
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
