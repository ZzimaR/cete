import { desktopPolicies } from '@cete/contracts/desktop.ts'
import { useState, type Dispatch, type SetStateAction } from 'react'
import type { AgentPermissionPreset } from '@cete/contracts/types.ts'
import { Notice } from '../../components/ui/Notice.tsx'
import { TagChipsInput } from '../../components/ui/ui.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { localize, t } from '../../i18n/index.ts'
import { permissionOptions, useStandingPolicy } from './permissionOptions.ts'

export function FullAccessWarning({ confirm, cancel }: { confirm(): void; cancel(): void }) {
  return <Notice tone="warning" title={t("Allow full access?")} actions={<>
    <button type="button" className="cete_btn cete_btn_sm" onClick={cancel}>{t("Cancel")}</button>
    <button type="button" className="cete_btn cete_btn_sm" onClick={confirm}>{t("Allow full access")}</button>
  </>}>
    {t("Commands run as you without a sandbox and can read or change files outside the workspace. Subagents inherit this access. Only enable it for trusted tasks.")}
  </Notice>
}

const CAPABILITY_MATRIX: Record<AgentPermissionPreset, readonly [string, string, string, string]> = {
  'read-only': ['Allowed', 'Blocked', 'Blocked', 'Ask first'],
  'workspace-write': ['Allowed', 'Ask first', 'Ask first', 'Ask first'],
  auto: ['Allowed', 'Auto in workspace', 'Ask first', 'Allowed'],
  'danger-full-access': ['Allowed', 'Allowed', 'Unsandboxed auto', 'Allowed'],
}

export function PermissionField({ permission, openPermissions, setPermission }: {
  permission: AgentPermissionPreset | ''
  openPermissions: boolean
  setPermission: (value: AgentPermissionPreset | '') => void
}) {
  const [confirming, setConfirming] = useState(false)
  const standing = useStandingPolicy()
  const current: AgentPermissionPreset = permission || standing
  const choose = (id: AgentPermissionPreset) => {
    setConfirming(false)
    setPermission(id)
  }
  const caps = CAPABILITY_MATRIX[current]
  return (
    <div className="cete_field">
      <span className="cete_label">{t("Permissions")}</span>
      <div className="cete_perm_grid" role="radiogroup" aria-label={t("Permissions")} onKeyDown={event => {
        const idx = desktopPolicies.indexOf(current)
        const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
        if (idx < 0 || !next) return
        event.preventDefault()
        const nextIdx = (idx + next + desktopPolicies.length) % desktopPolicies.length
        const target = desktopPolicies[nextIdx]!
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
        if (permissionOptions[target].danger) {
          setConfirming(true)
          buttons[nextIdx]?.focus()
        } else {
          choose(target)
          buttons[nextIdx]?.focus()
        }
      }}>
        {desktopPolicies.map(id => {
          const card = permissionOptions[id]
          const active = current === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              autoFocus={openPermissions && active}
              className="cete_perm_card"
              data-active={active}
              data-tone={card.tone}
              data-danger={card.danger || undefined}
              onClick={() => card.danger && !active ? setConfirming(true) : choose(id)}
            >
              <span className="cete_perm_card_head">
                <span className="cete_perm_card_title">{card.title}</span>
                {card.danger ? <span className="cete_chip" data-tone="error">{t("Elevated")}</span> : null}
              </span>
              <span className="cete_perm_card_desc">{card.desc}</span>
            </button>
          )
        })}
      </div>
      <div className="cete_perm_matrix" aria-label={t("Capability summary")}>
        {([
          [t("Reading files"), caps[0]],
          [t("Edit files"), caps[1]],
          [t("Running command"), caps[2]],
          [t("Web access"), caps[3]],
        ] as const).map(([label, state]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{t(state)}</strong>
          </div>
        ))}
      </div>
      {confirming && <FullAccessWarning cancel={() => setConfirming(false)} confirm={() => choose('danger-full-access')} />}
      <span className="cete_hint" role="status">
        {current === 'read-only'
          ? t("This agent can only browse and search files; it cannot edit files or run commands.")
          : current === 'danger-full-access'
          ? t("Commands run unsandboxed under your user account without asking; extension and roster changes still ask each time.")
          : t("Extension and roster changes always ask first. Commands are unsandboxed—check target paths carefully.")}
      </span>
      <span className="cete_hint">{t("Changes apply to new sessions for this agent, including rooms and background tasks. Failed operations are not retried automatically.")}</span>
    </div>
  )
}

const COMMON_DENIABLE_TOOLS: readonly { id: string; label: string }[] = localize([
  { id: 'pwsh', label: 'Shell (pwsh)' },
  { id: 'bash', label: 'Shell (bash)' },
  { id: 'write', label: 'Create file (write)' },
  { id: 'edit', label: 'Edit file (edit)' },
  { id: 'web_search', label: 'Search the web (web_search)' },
  { id: 'web_fetch', label: 'Read web pages (web_fetch)' },
  { id: 'subagent', label: 'Subagents (subagent)' },
  { id: 'cete_dm', label: 'Agent DM (cete_dm)' },
  { id: 'cete_delegate_async', label: 'Dispatch a background task' },
  { id: 'cete_memory_write', label: 'Write memory' },
] as const)

const COMMON_TOOL_IDS = new Set(COMMON_DENIABLE_TOOLS.map(item => item.id))

export function DeniedToolsField({ deniedTools, setDeniedTools }: {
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
          {t("Disable tools (optional)")}
          {deniedTools.length > 0 ? ` · ${deniedTools.length}` : ''}
        </span>
        {deniedTools.length > 0 ? (
          <button type="button" className="cete_folder_promote" onClick={() => setDeniedTools([])}>
            {t("Allow all")}
          </button>
        ) : null}
      </div>
      <div className="cete_tool_chips">
        {COMMON_DENIABLE_TOOLS.map(item => {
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
        ariaLabel={t("Custom denied tool names")}
        placeholder={t("Other tool name, press Enter to deny…")}
        onChange={nextCustom => {
          const presetDenied = deniedTools.filter(id => COMMON_TOOL_IDS.has(id))
          setDeniedTools([...presetDenied, ...nextCustom.filter(id => !COMMON_TOOL_IDS.has(id))])
        }}
      />
    </div>
  )
}
