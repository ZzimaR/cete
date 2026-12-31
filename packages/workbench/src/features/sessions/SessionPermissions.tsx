import { useState } from 'react'
import { desktopPolicies } from '@cete/contracts/desktop.ts'
import type { AgentPermissionPreset, PublicBotRecord } from '@cete/contracts/types.ts'
import { FullAccessWarning } from '../agents/AccessFields.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { defaultPermission, effectiveMemberPermission, memberPermissionChange, permissionOptions, useStandingPolicy } from '../agents/permissionOptions.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { displayRosterName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { PickerMenu, ProjectAccess, usePickerAction } from '../conversation/ComposerControls.tsx'
import type { WorkSessions } from './useWorkSessions.ts'

export function SessionPermissions({ bot, bots, sessions, edit }: {
  bot: PublicBotRecord
  bots: PublicBotRecord[]
  sessions: WorkSessions
  edit: () => void
}) {
  const { id, close, run, busy, error, clearError, settings } = usePickerAction(edit)
  const [warning, setWarning] = useState<{ preset: AgentPermissionPreset; memberId?: string }>()
  const row = sessions.active
  const standing = useStandingPolicy()
  const room = bot.kind === 'room'
  const chat = !room && bot.mode === 'chat'
  const agentMembers = room
    ? bot.memberIds
      .map(memberId => bots.find(item => item.id === memberId))
      .filter((item): item is PublicBotRecord => Boolean(item && item.kind === 'bot' && item.mode === 'agent'))
    : []
  const roomFrozen = room && row?.permission === 'read-only'
  const memberOverrides = row?.memberPermissions ?? {}
  const overrideCount = room ? agentMembers.filter(member => memberOverrides[member.id] !== undefined).length : 0
  const ownDefault = defaultPermission(bot, standing)
  const activePreset = room ? row?.permission : effectiveMemberPermission(bot, row, standing, false)
  const label = chat ? t("Chat only")
    : room ? (roomFrozen ? t("All read-only") : overrideCount > 0 ? t("Member permissions") + ' · ' + overrideCount : t("Member permissions"))
    : permissionOptions[activePreset ?? standing].title
  const apply = (permission?: AgentPermissionPreset, memberPermissions?: Record<string, AgentPermissionPreset>, keepOpen = false) => run(async () => {
    await sessions.configure({ permission, ...(memberPermissions !== undefined ? { memberPermissions } : {}) })
    setWarning(undefined)
    if (!keepOpen) close()
  })
  const setMemberPermission = (member: PublicBotRecord, nextPreset: AgentPermissionPreset) => {
    const next = memberPermissionChange(memberOverrides, member, nextPreset, standing)
    void apply(undefined, next, true)
  }
  const warnedMember = warning?.memberId ? agentMembers.find(item => item.id === warning.memberId) : undefined
  return <>
    <ProjectAccess bot={bot} label={label} menu={id} />
    <PickerMenu id={id} align="start" label={t("Permissions · This session only")} onDismiss={() => { clearError(); setWarning(undefined) }}>
      <div className="cete_project_choices">
        {warning?.preset === 'danger-full-access' ? <FullAccessWarning cancel={() => setWarning(undefined)}
          confirm={() => {
            if (warnedMember) setMemberPermission(warnedMember, 'danger-full-access')
            else void apply(warning.preset === ownDefault ? undefined : warning.preset)
          }} /> : chat ? <small>{t("Chat only. Switch to Agent to edit files.")}</small> : room ? <>
          <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={!roomFrozen}
            onClick={() => void apply(undefined, memberOverrides, true)}>
            <span><span>{t("Each member's own access")}</span>
              <small>{t("Each member uses the permissions below in this session.")}</small></span>
            {!roomFrozen && <Icon name="check" size={15} />}
          </button>
          <button type="button" className="cete_menu_row" disabled={busy} aria-pressed={roomFrozen}
            onClick={() => void apply('read-only', memberOverrides)}>
            <span><span>{t("All read-only")}</span>
              <small>{t("Pause file edits and commands for every member in this session.")}</small></span>
            {roomFrozen && <Icon name="check" size={15} />}
          </button>
          {!roomFrozen && agentMembers.length > 0 && (
            <div className="cete_room_perm_list" role="group" aria-label={t("Session member permissions")}>
              <div className="cete_room_perm_head">
                <span>{t("Session member permissions")}</span>
                {overrideCount > 0 && (
                  <button type="button" className="cete_text_action" disabled={busy}
                    onClick={() => void apply(undefined, {}, true)}>{t("Restore defaults")}</button>
                )}
              </div>
              {agentMembers.map(member => {
                const name = displayRosterName(member)
                const effective = effectiveMemberPermission(member, row, standing, true)
                const overridden = memberOverrides[member.id] !== undefined
                return (
                  <div key={member.id} className="cete_room_perm_row">
                    <BotAvatar
                      preset={member.avatarPreset}
                      seed={member.id}
                      color={member.avatarColor}
                      letter={(member.avatarEmoji ? t(member.avatarEmoji) : '') || name.slice(0, 1)}
                      size={18}
                      animate={false}
                    />
                    <span className="cete_room_perm_who" title={name}>
                      <span>{name}</span>
                      {overridden && <i className="cete_chip">{t("This session")}</i>}
                    </span>
                    <select
                      className="cete_member_perm_select"
                      aria-label={t("Permissions for {name} in this session", { name })}
                      value={effective}
                      disabled={busy}
                      onChange={event => {
                        const chosen = event.target.value as AgentPermissionPreset
                        if (permissionOptions[chosen].danger && effective !== chosen) {
                          setWarning({ preset: chosen, memberId: member.id })
                        } else {
                          setMemberPermission(member, chosen)
                        }
                      }}
                    >
                      {desktopPolicies.map(preset => (
                        <option key={preset} value={preset}>{permissionOptions[preset].title}</option>
                      ))}
                    </select>
                  </div>
                )
              })}
            </div>
          )}
        </> : <>
          {desktopPolicies.map(presetId => {
            const option = permissionOptions[presetId]
            const isCurrent = activePreset === presetId
            return <button type="button" className="cete_menu_row" key={presetId} disabled={busy} aria-pressed={isCurrent} onClick={() => {
              if (option.danger && !isCurrent) setWarning({ preset: presetId })
              else void apply(presetId === ownDefault ? undefined : presetId)
            }}>
              <span><span>{option.title}</span>
                {presetId === ownDefault && <> <i className="cete_chip">{t("Default")}</i></>}
                <small>{option.desc}</small></span>
              {isCurrent && <Icon name="check" size={15} />}</button>
          })}
        </>}
        {error && <Notice tone="error">{error}</Notice>}
        {settings}
      </div>
    </PickerMenu>
  </>
}
