import { Notice } from '../../components/ui/Notice.tsx'
import { nearestEffort } from '@cete/contracts/reasoning.ts'
import { ModelLevel } from '../models/ModelBrowser.tsx'
import { LONG_MODEL_LIST, matchesModel } from '../models/modelLabels.ts'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { ROOM_MODE_META, ROOM_MODE_ORDER } from '../teams/roomModes.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { roomTurns, settings, withinLimits } from '@cete/contracts/settings.ts'
import { displayBotDescription, displayRosterName, t } from '../../i18n/index.ts'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DEFAULT_ROOM_MODE, type AgentPermissionPreset, type AvailableModelInfo, type ModelSelection, type PublicBotRecord,
  type RoomMode, type SkillBinding, type SkillLoadMode, type SkillRecord } from '@cete/contracts/types.ts'
import type { BotSavePayload } from '../../api/index.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { AvatarFields, useAvatarDraft } from './AvatarFields.tsx'
import { useDiscardGuard, usePageGuard } from '../../components/ui/useDiscardGuard.tsx'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx'
import { Dialog } from '../../components/ui/Dialog.tsx'
import { closePopover, Popover } from '../../components/ui/Popover.tsx'
import { ModelFields, useModelDraft } from './ModelFields.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { DeniedToolsField, PermissionField } from './AccessFields.tsx'
import { EditorMemory } from '../memory/EditorMemory.tsx'
import { AgentPageFrame, Card, type AgentPage } from './AgentPage.tsx'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { CeteSelect, Empty } from '../../components/ui/ui.tsx'
import { initialWriteCwds } from './permissionOptions.ts'
import type { WorkSessions } from '../sessions/useWorkSessions.ts'
import { projectName } from '../workspace/projects.ts'
import { SessionFolders } from '../workspace/ProjectPicker.tsx'
import { WorkspaceFoldersField, readWorkspaceFolders } from '../workspace/WorkspaceFoldersField.tsx'

interface ModelSelectProps {
  value: string
  member?: PublicBotRecord
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
  onChange: (next: string) => void
}

/** The model list can be long, so it has a search field and a heading for each provider. */
function ModelSelect({ value, models, defaultSelection, onChange, member }: ModelSelectProps) {
  const id = useId()
  const [query, setQuery] = useState('')
  const needle = query.trim()
  const shown = needle ? models.filter(model => matchesModel(model, needle)) : models
  // Keep each provider together, in the order the host lists them.
  const providers = [...new Set(shown.map(model => model.provider))]
  const keyOf = (model: AvailableModelInfo) => `${model.provider}::${model.id}`
  const selected = models.find(model => keyOf(model) === value)
  const inherited = member?.modelConfig.model || defaultSelection?.model || t("Default desktop model")
  const inheritLabel = member ? t("Use agent model") : t("Use the default model")
  const label = member ? t("Model for {name}", { name: displayRosterName(member) }) : t("Model")
  const missing = member && value && !selected
  const pick = (key: string) => {
    if (member && key && !models.some(model => keyOf(model) === key && model.available)) return
    onChange(key)
    closePopover(id)
  }
  const row = (key: string, name: string, note?: string, disabled = false) =>
    <button type="button" key={key} role="option" disabled={disabled} aria-selected={key === value} className="cete_menu_row" onClick={() => pick(key)}>
      <span>{name}{note && <em>{note}</em>}</span>{key === value && <Icon name="check" size={14} />}
    </button>
  return <>
    <button type="button" className="cete_input cete_model_select" popoverTarget={id} aria-haspopup="listbox" aria-label={label}>
      <span>{missing ? value.slice(value.indexOf('::') + 2) : selected?.name ?? (member ? inherited : inheritLabel)}</span>
      <small>{missing ? t("Model unavailable") : !selected ? (member ? t("Inherited") : defaultSelection?.model) : selected.available ? t(selected.providerName) : t("No credentials")}</small>
      <Icon name="chevronDown" size={14} />
    </button>
    <Popover id={id} label={label} role="listbox" className="cete_model_options" fit onChange={open => { if (!open) setQuery('') }}>{() => <>
      {models.length > LONG_MODEL_LIST && <label className="cete_model_search">
        <Icon name="search" size={15} />
        <input type="search" value={query} aria-label={t("Search models")} placeholder={t("Search models")} spellCheck={false}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (needle && shown[0]) pick(keyOf(shown[0]))
          }} />
      </label>}
      {!needle && row('', inheritLabel, inherited)}
      {providers.map(provider => {
        const group = shown.filter(model => model.provider === provider)
        return <div key={provider} role="group" aria-label={t(group[0]!.providerName)}>
          <div className="cete_menu_title"><ProviderMark id={provider} name={t(group[0]!.providerName)} />{t(group[0]!.providerName)}</div>
          {group.map(model => row(keyOf(model), model.name, model.available ? model.description : t("No credentials"), !!member && !model.available))}
        </div>
      })}
      {!shown.length && <Empty>{t("No matching models")}</Empty>}
    </>}</Popover>
  </>
}

type MemberRoute = NonNullable<PublicBotRecord['memberModels']>[string]

function MemberModel({ member, models, defaultSelection, route, onChange }: {
  member: PublicBotRecord
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
  route?: MemberRoute
  onChange: (value?: MemberRoute) => void
}) {
  const config = member.modelConfig
  const pinned = route?.provider ? { provider: route.provider, model: route.model } : undefined
  const provider = pinned?.provider || config.provider || defaultSelection?.provider
  const model = pinned?.model || config.model || defaultSelection?.model
  const active = models.find(item => item.id === model && item.provider === provider && item.available)
  const levels = active?.reasoning?.efforts ?? []
  const ids = levels.map(level => level.id)
  const standard = nearestEffort(ids, config.reasoningEffort) ?? active?.reasoning?.defaultEffort
  const selected = nearestEffort(ids, route?.reasoningEffort)
  const defaultName = levels.find(level => level.id === standard)?.name
  const resetLabel = [t("Use the default"), defaultName].filter(Boolean).join(' · ')
  const value = pinned ? pinned.provider + '::' + pinned.model : ''
  return <>
    <ModelSelect member={member} models={models} defaultSelection={defaultSelection} value={value}
      onChange={key => {
        if (key === value) return
        const choice = models.find(item => item.provider + '::' + item.id === key)
        onChange(choice ? { provider: choice.provider, model: choice.id } : undefined)
      }} />
    {active && levels.length > 0 && <div className="cete_member_effort">
      <ModelLevel key={provider + '::' + model} item={active} name={displayRosterName(member)} used={!!selected}
        choice={{ busy: false, levelOf: () => selected ?? standard ?? ids[0],
          choose: async (_, reasoningEffort) => {
            if (reasoningEffort) onChange(pinned ? { ...pinned, reasoningEffort } : { reasoningEffort })
          } }} />
      {route?.reasoningEffort && <button type="button" className="cete_icon_btn" title={resetLabel} aria-label={resetLabel}
        onClick={() => onChange(pinned)}><Icon name="refresh" size={13} /></button>}
    </div>}
  </>
}

interface BotEditorModalProps {
  /** Show an existing agent as a full page instead of a dialog. */
  page?: AgentPage
  openModel?: boolean
  roomSessions?: WorkSessions
  openWorkspace?: boolean
  openPermissions?: boolean
  openMemory?: boolean
  onMemoryResolved?: () => void
  initial?: PublicBotRecord | null
  defaultKind?: 'bot' | 'room'
  allBots: PublicBotRecord[]
  skills: SkillRecord[]
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
  onSave: (payload: BotSavePayload) => Promise<void>
  onDelete?: (id: string, deleteWorkspace?: boolean) => Promise<void>
  onClose: () => void
}

function tabLabel(full: string, short: string) {
  return <><span className="cete_tab_full">{full}</span><span className="cete_tab_short" aria-hidden="true">{short}</span></>
}

export function BotEditorModal({
  page,
  openModel = false,
  roomSessions,
  openWorkspace = false,
  openPermissions = false,
  openMemory = false,
  onMemoryResolved,
  initial,
  defaultKind = 'bot',
  allBots,
  skills,
  models,
  defaultSelection,
  onSave,
  onDelete,
  onClose,
}: BotEditorModalProps) {
  const isEdit = Boolean(initial)
  const [kind, setKind] = useState<'bot' | 'room'>(initial?.kind ?? defaultKind)
  const [activeTab, setActiveTab] = useState<'basic' | 'prompt' | 'model' | 'memory' | 'advanced'>(openMemory ? 'memory' : (openPermissions || openWorkspace || openModel) ? 'model' : 'basic')
  const initialName = displayRosterName(initial)
  const initialDescription = displayBotDescription(initial ?? undefined)
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [mode, setMode] = useState<'chat' | 'agent'>(initial?.mode ?? 'chat')
  const [permission, setPermission] = useState<AgentPermissionPreset | ''>(initial?.permissionPreset ?? '')

  const avatarDraft = useAvatarDraft(kind, name, allBots, initial)
  const { avatarPreset, avatarColor, avatarSeed, avatarEmoji, letter } = avatarDraft
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt ?? '')
  const [templateId, setTemplateId] = useState('')
  const [previousPrompt, setPreviousPrompt] = useState<string | null>(null)
  const template = ROLE_TEMPLATES.find(item => item.id === templateId)
  const [previewPrompt, setPreviewPrompt] = useState(false)
  const [channelMemory, setChannelMemory] = useState(initial?.channelMemory ?? '')
  const [cwd, setCwd] = useState(initial?.cwd ?? '')
  const [extraCwds, setExtraCwds] = useState<string[]>(initial?.extraCwds ?? [])
  const [writeCwds, setWriteCwds] = useState(() => initialWriteCwds(initial))
  const changeFolders = (primary: string, extras: string[], grants: string[]) => {
    setCwd(primary)
    setExtraCwds(extras)
    setWriteCwds(grants)
  }
  const [timeoutSecText, setTimeoutSecText] = useState(initial?.timeoutSec ? String(initial.timeoutSec) : '')

  const modelDraft = useModelDraft({ initial, models, defaultSelection })
  const { temperature, setTemperature, maxTokens, setMaxTokens } = modelDraft
  const [memberModels, setMemberModels] = useState<NonNullable<PublicBotRecord['memberModels']>>(initial?.memberModels ?? {})
  const [memberIds, setMemberIds] = useState<string[]>(initial?.memberIds ?? [])
  const [skillBindings, setSkillBindings] = useState<SkillBinding[]>(() =>
    initial?.skillBindings && initial.skillBindings.length > 0
      ? initial.skillBindings
      : (initial?.skillIds ?? []).map(skillId => ({ skillId, mode: 'always' as const })),
  )
  const [deniedTools, setDeniedTools] = useState<string[]>(() => initial?.deniedTools ?? [])
  const [roleMemoryEnabled, setRoleMemoryEnabled] = useState<boolean>(Boolean(initial?.roleMemory?.enabled))
  const [roleMemoryContent, setRoleMemoryContent] = useState<string>(initial?.roleMemory?.content ?? '')
  const [useRoleMemory, setUseRoleMemory] = useState<boolean>(initial?.useRoleMemory !== false)
  const [roomMode, setRoomMode] = useState<RoomMode>(initial?.roomMode ?? DEFAULT_ROOM_MODE)
  const [maxTurns, setMaxTurns] = useState<number>(initial?.maxTurns ?? roomTurns.default)
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState<boolean | 'saving'>()
  const fadeTimer = useRef<number | undefined>(undefined)
  const pageBodyRef = useRef<HTMLDivElement | null>(null)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  // Compare values instead of tracking edits, so undoing a change leaves nothing to confirm.
  const fingerprint = JSON.stringify([
    name, description, mode, permission, avatarDraft.editedPreset, avatarEmoji, systemPrompt,
    channelMemory, cwd, extraCwds, writeCwds, timeoutSecText, modelDraft.editedValues, memberIds, memberModels, skillBindings, deniedTools, roleMemoryEnabled,
    roleMemoryContent, useRoleMemory, roomMode, maxTurns,
  ])
  const opened = useRef(fingerprint)
  const changed = fingerprint !== opened.current
  const guard = useDiscardGuard(!page && changed && !saving)
  usePageGuard(page?.closeGuard, false, false, guard.leave)
  const requestClose = () => { if (!saving) guard.leave(onClose) }
  useEffect(() => () => window.clearTimeout(fadeTimer.current), [])
  const soloBots = allBots.filter(b => b.kind === 'bot' && b.id !== initial?.id)
  const joinedRooms = useMemo(
    () => (kind === 'bot' && initial?.id ? allBots.filter(b => b.kind === 'room' && b.memberIds.includes(initial.id)) : []),
    [allBots, kind, initial?.id],
  )
  useEffect(() => { if (!page) nameRef.current?.focus() }, [])

  const switchKind = (next: 'bot' | 'room') => {
    if (next === kind) return
    setKind(next)
    avatarDraft.switchKindPreset(next)
  }

  const toggleMember = (id: string) => {
    setMemberIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const submit = async (root: ParentNode, targetFingerprint = fingerprint) => {
    if (saving) return
    if (!name.trim()) {
      setError(t("Enter a name."))
      if (!page) nameRef.current?.focus()
      return
    }
    setSaving(true)
    if (page) {
      window.clearTimeout(fadeTimer.current)
      setSaveState('saving')
    }
    setError('')
    try {
      const mergedFolders = readWorkspaceFolders(root, cwd, extraCwds)
      // A model-only edit should not revalidate a disconnected room folder or change its grants.
      const changeDefaults = !initial || mergedFolders.cwd !== (initial.cwd ?? '') ||
        JSON.stringify(mergedFolders.extraCwds) !== JSON.stringify(initial.extraCwds ?? []) ||
        JSON.stringify(writeCwds) !== JSON.stringify(initialWriteCwds(initial))
      await onSave({
        ...(initial ? { id: initial.id } : {}),
        ...((kind === 'room' ? changeDefaults : mode === 'agent') ? { workspaceWriteCwds: writeCwds } : {}),
        // Keep the stored labels when saving unrelated edits, so they still follow language changes.
        name: initial && name.trim() === initialName ? initial.name : name.trim(),
        kind,
        mode: kind === 'room' ? 'chat' : mode,
        description: initial && description.trim() === initialDescription ? initial.description : description.trim(),
        systemPrompt: kind === 'room' ? '' : systemPrompt.trim(),
        avatarColor,
        avatarEmoji: letter,
        ...(avatarPreset.startsWith('data:') ? { avatarPhoto: avatarPreset.slice(avatarPreset.indexOf(',') + 1) } : { avatarPreset }),
        ...(kind === 'bot' ? {
          modelConfig: modelDraft.toModelConfig(),
          skillIds: skillBindings.map(b => b.skillId),
          skillBindings,
          permissionPreset: mode === 'agent' && permission ? permission : null,
          deniedTools: mode === 'agent' ? deniedTools : [],
          roleMemory: {
            enabled: roleMemoryEnabled,
            content: roleMemoryContent.trim(),
          },
          cwd: mode === 'agent' ? mergedFolders.cwd : '',
          extraCwds: mode === 'agent' ? mergedFolders.extraCwds : [],
        } : {
          memberIds,
          memberModels: Object.fromEntries(Object.entries(memberModels).filter(([id]) => memberIds.includes(id))),
          roomMode,
          maxTurns: withinLimits(maxTurns, roomTurns),
          ...(changeDefaults ? mergedFolders : {}),
          channelMemory: channelMemory.trim(),
          useRoleMemory,
        }),
        timeoutSec: timeoutSecText.trim() ? withinLimits(timeoutSecText, settings.defaultTimeoutSec) : null,
      })
      if (page) {
        opened.current = targetFingerprint
        setSaveState(true)
        fadeTimer.current = window.setTimeout(() => setSaveState(undefined), 2200)
      } else {
        onClose()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      if (page) {
        setSaveState(false)
        fadeTimer.current = window.setTimeout(() => setSaveState(undefined), 6000)
      }
    } finally {
      setSaving(false)
    }
  }

  // On the Agent page, changes save automatically after a brief debounce without needing a Save button.
  useEffect(() => {
    if (!page || !changed || saving) return
    if (!name.trim()) { setError(t("Enter a name.")); return }
    const snapshot = fingerprint
    const timer = window.setTimeout(() => {
      void submit(pageBodyRef.current ?? document, snapshot)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [page, changed, saving, fingerprint])

  const handleDelete = async () => {
    if (!initial || !onDelete) return
    setSaving(true)
    setError('')
    try {
      await onDelete(initial.id, false)
      setDeleteDialogOpen(false)
      onClose()
    } catch (err) {
      setDeleteDialogOpen(false)
      setError(t(err instanceof Error ? err.message : String(err)))
    } finally {
      setSaving(false)
    }
  }

  const room = kind === 'room'
  const title = isEdit ? t(room ? "Edit room" : "Edit agent") : t(room ? "New room" : "New agent")
  const previewSub = description.trim()
    || (room ? t("Members · {count}", { count: memberIds.length }) : mode === 'agent'
      ? t("Agent · Workspace tools enabled") : t("Chat · Lightweight streaming"))
  const advancedCount = [
    mode === 'agent' && deniedTools.length > 0,
    timeoutSecText.trim(),
    temperature.trim() || maxTokens.trim(),
  ].filter(Boolean).length

  // Field groups. The dialog and the full page lay out the same controls.
  const identityFields = (
    <>
              <label className="cete_field">
                <span className="cete_label">{t("Name")}</span>
                <input
                  ref={nameRef}
                  className="cete_input"
                  value={name}
                  onChange={e => {
                    const nextName = e.target.value
                    setName(nextName)
                    avatarDraft.suggestForName(nextName)
                  }}
                  placeholder={kind === 'room' ? t("For example: Architecture review") : t("For example: Moby")}
                  maxLength={80}
                />
              </label>
              <label className="cete_field">
                <span className="cete_label">{t("Description")}</span>
                <textarea
                  className="cete_textarea"
                  rows={2}
                  style={{ minHeight: 56 }}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder={t("Describe what this agent or room is for")}
                  maxLength={200}
                />
              </label>
    </>
  )
  const avatarFields = <AvatarFields kind={kind} draft={avatarDraft} />
  const promptFields = (
    <>
            <section className="cete_prompt_panel">
              <div className="cete_template_picker">
                <select className="cete_input" aria-label={t("Job template")} value={templateId} onChange={e => setTemplateId(e.target.value)}>
                  <option value="">{t("Job template")}</option>
                  {ROLE_TEMPLATES.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}
                </select>
                {template && <button type="button" className="cete_btn" onClick={() => {
                  setPreviousPrompt(systemPrompt)
                  setSystemPrompt(t(template.prompt))
                  setTemplateId('')
                  setPreviewPrompt(false)
                }}>{t("Replace prompt")}</button>}
                {previousPrompt !== null && <button type="button" className="cete_btn" onClick={() => {
                  setSystemPrompt(previousPrompt)
                  setPreviousPrompt(null)
                }}>{t("Undo replacement")}</button>}
              </div>
              {template && <div className="cete_hint">{t(template.prompt)}</div>}
              <Tabs label={t("Prompt view")} value={previewPrompt ? 'preview' : 'edit'} onChange={view => setPreviewPrompt(view === 'preview')}
                items={[{ id: 'edit', label: t("Edit source") }, { id: 'preview', label: t("Markdown preview") }]} />
              {previewPrompt ? (
                <div className="cete_prompt_preview" role="region" aria-label={t("Markdown preview")} tabIndex={0}>
                  {systemPrompt.trim()
                    ? <SafeMarkdown text={systemPrompt} botMentions={false} />
                    : <p className="cete_hint">{t("No system prompt yet.")}</p>}
                </div>
              ) : (
                <textarea
                  className="cete_textarea cete_prompt_input"
                  aria-label={t("System prompt")}
                  value={systemPrompt}
                  onChange={event => setSystemPrompt(event.target.value)}
                  placeholder={t("Define what it does, its tone, and how it works…")}
                  spellCheck={false}
                />
              )}
            </section>
    </>
  )
  const modeField = (
    <>
                <div className="cete_field">
                  <span className="cete_label">{t("Run mode")}</span>
                  <Tabs kind="choice" label={t("Run mode")} value={mode} items={[{ id: 'chat', label: 'Chat' }, { id: 'agent', label: 'Agent' }]}
                    onChange={setMode} />
                  <span className="cete_hint">{mode === 'agent' ? t("Reads and writes files, runs commands and goes online. The permission below decides what asks you first.") : t("Lightweight streaming chat, with no tool calls.")}</span>
                </div>
    </>
  )
  const modelFields = <ModelFields draft={modelDraft} picker={
    <ModelSelect value={modelDraft.routeKey} models={models} defaultSelection={defaultSelection}
      onChange={modelDraft.handleSelectRoute} />
  } />
  const project = roomSessions?.active?.project
  const sessionFolder = Boolean(project || roomSessions?.missingFolder)
  const folder = sessionFolder ? project?.cwd : cwd
  const sharedFolders = <WorkspaceFoldersField
    hint={t("These defaults apply only to sessions without a working folder of their own.")}
    cwd={cwd} extraCwds={extraCwds} writeCwds={writeCwds} onChange={changeFolders}
  />
  const permissionField = mode === 'agent'
    ? <PermissionField permission={permission} openPermissions={openPermissions} setPermission={setPermission} />
    : null
  const folderFields = mode === 'agent' ? (
                  <WorkspaceFoldersField
                    label={t("Folders")}
                    hint={t("DMs use this folder. Rooms use their own workspace.")}
                    cwd={cwd}
                    extraCwds={extraCwds}
                    writeCwds={writeCwds}
                    onChange={changeFolders}
                    inheritedRooms={joinedRooms}
                    permission={permission}
                  />
  ) : (
                <div className="cete_field">
                  <span className="cete_label">{t("Project folders and permissions")}</span>
                  <span className="cete_hint">{t("Chat cannot access files. Switch to Agent to add multiple projects and set permissions for each.")}</span>
                  <button type="button" className="cete_btn" onClick={() => setMode('agent')}>
                    {t("Switch to Agent and set up folders")}
                  </button>
                </div>
  )
  const skillFields = <SkillBindings skills={skills} skillBindings={skillBindings} setSkillBindings={setSkillBindings} />
  const toolFields = mode === 'agent'
    ? <DeniedToolsField deniedTools={deniedTools} setDeniedTools={setDeniedTools} />
    : null
  const limitFields = (
    <>
              <label className="cete_field">
                <span className="cete_label">{t("Stop after no progress (seconds, optional, 10–1800)")}</span>
                <input
                  className="cete_input"
                  type="number"
                  min={settings.defaultTimeoutSec.min}
                  max={settings.defaultTimeoutSec.max}
                  value={timeoutSecText}
                  onChange={e => setTimeoutSecText(e.target.value)}
                  placeholder={t("Leave blank to use the room or global default (300 seconds)")}
                />
              </label>

              <div className="cete_field_grid">
                <label className="cete_field">
                  <span className="cete_label">Temperature (0 – 2)</span>
                  <input className="cete_input" type="number" step="0.1" min="0" max="2" value={temperature} onChange={e => setTemperature(e.target.value)} placeholder={t("Model default")} />
                </label>
                <label className="cete_field">
                  <span className="cete_label">Max Tokens</span>
                  <input className="cete_input" type="number" min="64" step="64" value={maxTokens} onChange={e => setMaxTokens(e.target.value)} placeholder={t("Model default")} />
                </label>
              </div>
    </>
  )
  const deleteDialog = deleteDialogOpen && initial ? (
        <ConfirmDialog
          title={t(room ? "Delete room" : "Delete agent")}
          message={room
            ? t("Delete “{name}” and all its sessions? Room memories will be archived. Members, their own memories and local folders will be kept. This cannot be undone.", { name: initialName })
            : initial.canManageBots
              ? t("Delete “{name}”, its chat history, and its agent memory? Your local project folders will not be touched. You can create a new Butler from the sidebar later, but this configuration and history cannot be restored.", { name: initialName })
              : t("Delete “{name}”, its chat history, and its agent memory? Your local project folders will not be touched. This cannot be undone.", { name: initialName })}
          confirmLabel={t("confirm::Delete")}
          busy={saving}
          onConfirm={() => void handleDelete()}
          onCancel={() => setDeleteDialogOpen(false)}
        />
      ) : null
  const memoryFields = <EditorMemory key={initial?.id ?? kind} kind={kind} targetId={initial?.id} bots={allBots}
    enabled={kind === 'room' ? useRoleMemory : roleMemoryEnabled}
    setEnabled={kind === 'room' ? setUseRoleMemory : setRoleMemoryEnabled}
    note={kind === 'room' ? channelMemory : roleMemoryContent}
    setNote={kind === 'room' ? setChannelMemory : setRoleMemoryContent}
    onResolved={onMemoryResolved} />

  if (page) return (
    <AgentPageFrame page={page} title={name.trim() || title} sub={previewSub} saveState={saveState} error={error} bodyRef={pageBodyRef}
      avatar={<BotAvatar preset={avatarPreset} seed={avatarSeed} color={avatarColor} letter={letter} size={30} state={saving ? 'thinking' : 'idle'} animate />}
      sections={{
        overview: <>
          <Card title={t("Model and skills")}>{modelFields}{skillFields}</Card>
          <Card title={t("Avatar")}>{avatarFields}</Card>
          {page.overview}
          {onDelete && <Card title={t("Delete")}>
            <div className="cete_agent_delete">
              <span className="cete_hint">{t("Delete this agent and its chat history. This cannot be undone.")}</span>
              <button type="button" className="cete_btn cete_btn_danger" disabled={saving}
                onClick={() => setDeleteDialogOpen(true)}>
                <Icon name="trash" size={14} /> {t("Delete agent")}
              </button>
            </div>
          </Card>}
        </>,
        memory: <Card title={t("Notes and lessons")}>{memoryFields}</Card>,
        files: <>
          <Card title={t("Tools and access")}>{modeField}{permissionField}</Card>
          <Card title={t("nav::Folders")}>{folderFields}</Card>
          {mode === 'agent' && <Card title={t("Blocked tools")}>{toolFields}</Card>}
        </>,
        schedule: page.schedule,
        instructions: <>
          <Card title={t("Name and summary")}>{identityFields}</Card>
          <Card title={t("System prompt")}>{promptFields}</Card>
          <Card title={t("Reply limits")}>{limitFields}</Card>
        </>,
      }}>
      {guard.prompt}
      {deleteDialog}
    </AgentPageFrame>
  )

  return (
    <>
    <Dialog className="cete_editor_modal" labelledBy="cete-editor-title" busy={saving} onClose={requestClose}>
      <form onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }}>
        <div className="cete_modal_head">
          <BotAvatar
            preset={avatarPreset}
            seed={avatarSeed}
            color={avatarColor}
            letter={letter}
            size={48}
            state={saving ? 'thinking' : 'idle'}
            animate
          />
          <div className="cete_modal_title_wrap">
            <div id="cete-editor-title" className="cete_modal_title">
              {name.trim() || title}
            </div>
            <div className="cete_modal_sub">{previewSub}</div>
          </div>
          <button type="button" className="cete_icon_btn" onClick={requestClose} aria-label={t("Close")}>
            <Icon name="close" size={16} />
          </button>
        </div>

        <Tabs look="line" label={t("Editor sections")} panel="cete-editor" value={activeTab} onChange={setActiveTab} items={[
          { id: 'basic', label: kind === 'room' ? t("Basics") : tabLabel(t("Basics and persona"), t("Profile")) },
          ...(kind === 'bot' ? [{ id: 'prompt' as const, label: tabLabel(t("System prompt"), t("Prompt")) }] : []),
          { id: 'model', label: kind === 'room' ? t("Members and collaboration ({count})", { count: memberIds.length }) : tabLabel(t("Model & access"), t("Model")) },
          { id: 'memory', icon: 'brain', label: kind === 'room' ? t("Room memory") : tabLabel(t("Agent memory"), t("Memory")) },
          ...(kind === 'bot' ? [{ id: 'advanced' as const, label: tabLabel(t("Advanced"), t("More")), count: advancedCount }] : []),
        ]} />

        <div key={activeTab} className="cete_modal_body" role="tabpanel" id="cete-editor" aria-labelledby={'cete-editor-tab-' + activeTab}>
          {activeTab === 'memory' ? (
            memoryFields
          ) : null}
          {activeTab === 'basic' ? (
            <>
              {!isEdit ? (
                <Tabs kind="choice" label={t("Type")} value={kind} onChange={next => { switchKind(next); setActiveTab('basic') }}
                  items={[{ id: 'bot', icon: 'sparkle', label: t("Agent") }, { id: 'room', icon: 'users', label: t("Room") }]} />
              ) : null}

              {identityFields}

              {avatarFields}

            </>
          ) : null}

          {activeTab === 'prompt' && kind === 'bot' ? (
            promptFields
          ) : null}

          {activeTab === 'model' && kind === 'room' ? (
            <>
              <details className="cete_agreement cete_room_folders" open={openWorkspace}>
                <summary>
                  <Icon name="folder" size={16} /><strong>{t("Shared folders")}</strong>
                  <span className="cete_room_path" title={folder || undefined}>
                    {roomSessions?.missingFolder ? t("Folder unavailable. Choose another folder.") : projectName(folder)}
                  </span>
                  <Icon name="chevronRight" size={14} />
                </summary>
                {initial && roomSessions && sessionFolder ? <>
                  <span className="cete_label">{t("This session")}</span>
                  {folder && <div className="cete_room_directory"><bdi dir="ltr">{folder}</bdi></div>}
                  {project?.extraCwds?.map(path =>
                    <div className="cete_room_directory" key={path}>
                      <bdi dir="ltr">{path}</bdi><span className="cete_hint">{t("Read-only")}</span>
                    </div>)}
                  <SessionFolders bot={initial} sessions={roomSessions} />
                  <div className="cete_hint">{t("Changes apply immediately. Switching from a saved session starts a new session.")}</div>
                  <details className="cete_agreement">
                    <summary><Icon name="settings" size={15} />{t("Room defaults")}<span>{cwd || t("Managed workspace")}</span><Icon name="chevronRight" size={14} /></summary>
                    {sharedFolders}
                  </details>
                </> : sharedFolders}
              </details>
              <div className="cete_field">
                <span className="cete_label">{t("Member models")}</span>
                <div className="cete_hint">{t("Model and reasoning effort apply only in this room. Members speak in the order you add them.")}</div>
                {memberIds.map((id, order) => {
                  const bot = soloBots.find(item => item.id === id)
                  if (!bot) return null
                  const route = memberModels[id]
                  const label = displayRosterName(bot)
                  return <div key={id} className="cete_room_member">
                    <span className="cete_hint" title={t("Speaking order: {order}", { order: order + 1 })}>{order + 1}</span>
                    <BotAvatar preset={bot.avatarPreset} seed={id} color={bot.avatarColor} letter={bot.avatarEmoji ? t(bot.avatarEmoji) : label.slice(0, 1)} size={26} />
                    <span className="cete_room_member_name" title={label}>{label}</span>
                    <div className="cete_member_controls">
                      {bot.modelConfig.source === 'custom'
                        ? <span className="cete_hint" title={bot.modelConfig.model}>{t("Custom endpoint · managed by agent")}</span>
                        : <MemberModel member={bot} models={models} defaultSelection={defaultSelection} route={route}
                            onChange={value => setMemberModels(previous => {
                              const next = { ...previous }
                              if (value) next[id] = value
                              else delete next[id]
                              return next
                            })} />}
                    </div>
                    <button type="button" className="cete_icon_btn" aria-label={t("Remove {name} from room", { name: label })}
                      title={t("Remove {name} from room", { name: label })} onClick={() => toggleMember(id)}><Icon name="close" size={14} /></button>
                  </div>
                })}
                {!soloBots.length && <div className="cete_hint">{t("Create at least one agent, then add it to a room.")}</div>}
                {soloBots.some(bot => !memberIds.includes(bot.id)) && (
                  <details className="cete_agreement" open={!memberIds.length || undefined}>
                    <summary><Icon name="plus" size={15} />{t("Add members")}</summary>
                    <div className="cete_member_list">
                      {soloBots.filter(bot => !memberIds.includes(bot.id)).map(bot => {
                        const description = displayBotDescription(bot)
                        const label = displayRosterName(bot)
                        return <button key={bot.id} type="button" className="cete_member_pick" onClick={() => toggleMember(bot.id)}>
                          <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji ? t(bot.avatarEmoji) : label.slice(0, 1)} size={26} />
                          <span>{label}{description && <small title={description}>{description}</small>}</span>
                          <Icon name="plus" size={14} />
                        </button>
                      })}
                    </div>
                  </details>
                )}
              </div>

              <details className="cete_agreement">
                <summary>{t("Advanced")}{roomMode !== DEFAULT_ROOM_MODE && <span>{ROOM_MODE_META[roomMode].label}</span>}</summary>
                <div className="cete_field">
                  <span className="cete_label">{t("Collaboration mode")}</span>
                  <Tabs kind="choice" fill className="cete_segment_4" label={t("Collaboration mode")} value={roomMode} onChange={setRoomMode}
                    items={ROOM_MODE_ORDER.map(id => ({ id, icon: ROOM_MODE_META[id].icon, label: ROOM_MODE_META[id].short }))} />
                  <span className="cete_hint">{ROOM_MODE_META[roomMode]?.editorHint ?? ROOM_MODE_META.once.editorHint}</span>
                </div>

                <div className="cete_field_grid">
                  {roomMode !== 'once' ? (
                    <label className="cete_field">
                      <span className="cete_label">{t("Max turns (1–16)")}</span>
                      <input
                        className="cete_input"
                        type="number"
                        min={roomTurns.min}
                        max={roomTurns.max}
                        value={maxTurns}
                        onChange={e => setMaxTurns(withinLimits(e.target.value, { ...roomTurns, default: roomTurns.min }))}
                      />
                    </label>
                  ) : null}
                  <label className="cete_field">
                    <span className="cete_label">{t("Stop after no progress (seconds, 10–1800)")}</span>
                    <input
                      className="cete_input"
                      type="number"
                      min={settings.defaultTimeoutSec.min}
                      max={settings.defaultTimeoutSec.max}
                      value={timeoutSecText}
                      onChange={e => setTimeoutSecText(e.target.value)}
                      placeholder={t("Leave blank for 300 seconds (5 minutes)")}
                    />
                  </label>
                </div>
              </details>
            </>
          ) : null}

          {activeTab === 'model' && kind === 'bot' ? (
            <>
              {modeField}

              {modelFields}

              {permissionField}{folderFields}

              {skillFields}
            </>
          ) : null}

          {activeTab === 'advanced' && kind === 'bot' ? (
            <>
              {toolFields}

              {limitFields}
            </>
          ) : null}

          {error ? <Notice tone="error">{error}</Notice> : null}
        </div>

        <div className="cete_modal_foot">
          <div>
            {isEdit && onDelete ? (
              <button
                type="button"
                className="cete_btn cete_btn_danger"
                onClick={() => setDeleteDialogOpen(true)}
                disabled={saving}
              >
                <Icon name="trash" size={14} /> {t("Delete")}
              </button>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={requestClose} disabled={saving}>{t("Cancel")}</button>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving}>
              {saving ? t("short::Saving…") : isEdit ? t("Save") : t(room ? "Create room" : "Create agent")}
            </button>
          </div>
        </div>
      </form>
    </Dialog>
      {guard.prompt}
      {deleteDialog}
    </>
  )
}

function SkillBindings({ skills, skillBindings, setSkillBindings }: {
  skills: SkillRecord[]
  skillBindings: SkillBinding[]
  setSkillBindings: React.Dispatch<React.SetStateAction<SkillBinding[]>>
}) {
  const toggleSkill = (id: string) => {
    setSkillBindings(prev => prev.some(b => b.skillId === id)
      ? prev.filter(b => b.skillId !== id)
      : [...prev, { skillId: id, mode: 'auto' }])
  }

  const setSkillMode = (id: string, nextMode: SkillLoadMode) => {
    setSkillBindings(prev => prev.map(b => b.skillId === id ? { ...b, mode: nextMode } : b))
  }

  return (
    <div className="cete_field">
      <span className="cete_label">{t("Assigned skills ({count} selected)", { count: skillBindings.length })}</span>
      {skills.length === 0 ? (
        <div className="cete_hint">{t("Create a skill in Skills, or add a template in one click.")}</div>
      ) : (
        <div className="cete_skill_bind_list">
          {skills.map(sk => {
            const binding = skillBindings.find(b => b.skillId === sk.id)
            const on = Boolean(binding)
            return (
              <div key={sk.id} className="cete_skill_bind_row" data-active={on}>
                <button
                  type="button"
                  className="cete_member_pick"
                  data-active={on}
                  onClick={() => toggleSkill(sk.id)}
                  title={sk.description || sk.instructions.slice(0, 120)}
                >
                  <Icon name="sparkle" size={13} />
                  <span>{sk.name}</span>
                  <span className="cete_check">{on ? '✓' : null}</span>
                </button>
                {binding ? (
                  <CeteSelect
                    compact
                    ariaLabel={t("Load mode for {name}", { name: sk.name })}
                    value={binding.mode}
                    onChange={next => setSkillMode(sk.id, next as SkillLoadMode)}
                    options={[
                      { value: 'auto', label: t("Auto-match") },
                      { value: 'always', label: t("Always on") },
                      { value: 'manual', label: t("Manual") },
                    ]}
                  />
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export type EditorMode = { open: boolean; openModel?: boolean; permissions?: boolean; workspace?: boolean; memory?: boolean; target?: PublicBotRecord | null; defaultKind?: 'bot' | 'room' }
