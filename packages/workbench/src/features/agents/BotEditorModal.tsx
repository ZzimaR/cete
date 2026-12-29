import { Notice } from '../../components/ui/Notice.tsx'
import { LONG_MODEL_LIST, matchesModel } from '../models/modelLabels.ts'
import { ROOM_MODE_META, ROOM_MODE_ORDER } from '../teams/roomModes.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { roomTurns, settings, withinLimits } from '@cete/contracts/settings.ts'
import { displayBotDescription, displayBotName, t } from '../../i18n/index.ts'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { DEFAULT_ROOM_MODE, type AgentPermissionPreset, type WorkspaceHost, type AvailableModelInfo, type ModelSelection, type PublicBotRecord,
  type RoomMode, type SkillBinding, type SkillLoadMode, type SkillRecord } from '@cete/contracts/types.ts'
import type { BotSavePayload } from '../../api/index.ts'
import { BotAvatar } from '../../components/avatars/avatars.tsx'
import { AvatarFields, useAvatarDraft } from './AvatarFields.tsx'
import { useDiscardGuard } from '../../components/ui/useDiscardGuard.tsx'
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
import { WorkspaceFoldersField, readWorkspaceFolders } from '../workspace/WorkspaceFoldersField.tsx'

interface ModelSelectProps {
  value: string
  models: AvailableModelInfo[]
  defaultSelection: ModelSelection | null
  onChange: (next: string) => void
}

/** The model list can be long, so it has a search field and a heading for each provider. */
function ModelSelect({ value, models, defaultSelection, onChange }: ModelSelectProps) {
  const id = useId()
  const [query, setQuery] = useState('')
  const needle = query.trim()
  const shown = needle ? models.filter(model => matchesModel(model, needle)) : models
  // Keep each provider together, in the order the host lists them.
  const providers = [...new Set(shown.map(model => model.provider))]
  const keyOf = (model: AvailableModelInfo) => `${model.provider}::${model.id}`
  const selected = models.find(model => keyOf(model) === value)
  const inherited = defaultSelection?.model ?? (window.ceteDesktop ? t("桌面默认模型") : t("自动使用 DSH 当前默认模型"))
  const pick = (key: string) => { onChange(key); closePopover(id) }
  const row = (key: string, name: string, note?: string) =>
    <button type="button" key={key} role="option" aria-selected={key === value} className="cete_menu_row" onClick={() => pick(key)}>
      <span>{name}{note && <em>{note}</em>}</span>{key === value && <Icon name="check" size={14} />}
    </button>
  return <>
    <button type="button" className="cete_input cete_model_select" popoverTarget={id} aria-haspopup="listbox" aria-label={t("模型")}>
      <span>{selected?.name ?? t("跟随默认模型")}</span>
      <small>{!selected ? defaultSelection?.model : selected.available ? t(selected.providerName) : t("未配置凭据")}</small>
      <Icon name="chevronDown" size={14} />
    </button>
    <Popover id={id} label={t("模型")} role="listbox" className="cete_model_options" fit onChange={open => { if (!open) setQuery('') }}>{() => <>
      {models.length > LONG_MODEL_LIST && <label className="cete_model_search">
        <Icon name="search" size={15} />
        <input type="search" value={query} aria-label={t("搜索模型")} placeholder={t("搜索模型")} spellCheck={false}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (needle && shown[0]) pick(keyOf(shown[0]))
          }} />
      </label>}
      {!needle && row('', t("跟随默认模型"), inherited)}
      {providers.map(provider => {
        const group = shown.filter(model => model.provider === provider)
        return <div key={provider} role="group" aria-label={t(group[0]!.providerName)}>
          <div className="cete_menu_title">{t(group[0]!.providerName)}</div>
          {group.map(model => row(keyOf(model), model.name, model.available ? model.description : t("未配置凭据")))}
        </div>
      })}
      {!shown.length && <Empty>{t("没有匹配的模型")}</Empty>}
    </>}</Popover>
  </>
}

interface BotEditorModalProps {
  /** Show an existing agent as a full page instead of a dialog. */
  page?: AgentPage
  openModel?: boolean
  workspaceHost?: WorkspaceHost
  openWorkspace?: boolean
  openPermissions?: boolean
  openMemory?: boolean
  onMemoryResolved?: () => void
  permissionPresets?: AgentPermissionPreset[]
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
  workspaceHost,
  openWorkspace = false,
  openPermissions = false,
  openMemory = false,
  onMemoryResolved,
  permissionPresets = [],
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
  const desktop = !!window.ceteDesktop
  const isEdit = Boolean(initial)
  const [kind, setKind] = useState<'bot' | 'room'>(initial?.kind ?? defaultKind)
  const [activeTab, setActiveTab] = useState<'basic' | 'prompt' | 'model' | 'memory' | 'advanced'>(openMemory ? 'memory' : (openPermissions || openWorkspace || openModel) ? 'model' : 'basic')
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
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

  const modelDraft = useModelDraft({ desktop, initial, models, defaultSelection })
  const { modelSource, setModelSource, temperature, setTemperature, maxTokens, setMaxTokens } = modelDraft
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
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteWorkspace, setDeleteWorkspace] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  // Compare values instead of tracking edits, so undoing a change leaves nothing to confirm.
  const fingerprint = JSON.stringify([
    name, description, mode, permission, avatarDraft.editedPreset, avatarEmoji, systemPrompt,
    channelMemory, cwd, extraCwds, writeCwds, timeoutSecText, modelDraft.editedValues, memberIds, skillBindings, deniedTools, roleMemoryEnabled,
    roleMemoryContent, useRoleMemory, roomMode, maxTurns,
  ])
  const opened = useRef(fingerprint)
  const changed = fingerprint !== opened.current
  const guard = useDiscardGuard(changed && !saving)
  const discarding = useRef(false)
  useEffect(() => {
    if (!page) return
    page.closeGuard.current = retry => {
      if (saving) return false
      if (!changed || discarding.current) return true
      guard.leave(() => { discarding.current = true; retry() })
      return false
    }
    return () => { page.closeGuard.current = undefined }
  })
  const requestClose = () => { if (!saving) guard.leave(onClose) }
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

  const submit = async (root: ParentNode) => {
    if (saving) return
    if (!name.trim()) {
      setError(t("请输入名称。"))
      nameRef.current?.focus()
      return
    }
    if (kind === 'bot' && modelDraft.customEndpointIncomplete) {
      setError(t("自定义端点需要填写 Base URL 和 Model ID。"))
      return
    }
    setSaving(true)
    setError('')
    try {
      const mergedFolders = readWorkspaceFolders(root, cwd, extraCwds)
      await onSave({
        ...(initial ? { id: initial.id } : {}),
        ...(desktop && (kind === 'room' || mode === 'agent') ? { workspaceWriteCwds: writeCwds } : {}),
        name: name.trim(),
        kind,
        mode: kind === 'room' ? 'chat' : mode,
        description: description.trim(),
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
          roomMode,
          maxTurns: withinLimits(maxTurns, roomTurns),
          cwd: mergedFolders.cwd,
          extraCwds: mergedFolders.extraCwds,
          channelMemory: channelMemory.trim(),
          useRoleMemory,
        }),
        timeoutSec: timeoutSecText.trim() ? withinLimits(timeoutSecText, settings.defaultTimeoutSec) : null,
      })
      if (page) page.onReset()
      else onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!initial || !onDelete) return
    setSaving(true)
    setError('')
    try {
      await onDelete(initial.id, deleteWorkspace)
      setDeleteDialogOpen(false)
      onClose()
    } catch (err) {
      setDeleteDialogOpen(false)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const room = kind === 'room'
  const title = isEdit ? t(room ? "编辑群聊" : "编辑智能体") : t(room ? "新建群聊" : "新建智能体")
  const previewSub = displayBotDescription({ id: initial?.id ?? '', description: description.trim() })
    || (room ? t("{count} 名成员", { count: memberIds.length }) : mode === 'agent'
      ? desktop ? t("Agent · 可调用工作区工具") : t("Agent · 可调用 DSH 工具") : t("Chat · 轻量流式对话"))
  const advancedCount = [
    mode === 'agent' && deniedTools.length > 0,
    timeoutSecText.trim(),
    temperature.trim() || maxTokens.trim(),
  ].filter(Boolean).length

  // Field groups. The dialog and the full page lay out the same controls.
  const identityFields = (
    <>
              <label className="cete_field">
                <span className="cete_label">{t("名称")}</span>
                <input
                  ref={nameRef}
                  className="cete_input"
                  value={name}
                  onChange={e => {
                    const nextName = e.target.value
                    setName(nextName)
                    avatarDraft.suggestForName(nextName)
                  }}
                  placeholder={kind === 'room' ? t("例如：架构评审室") : t("例如：Moby")}
                  maxLength={80}
                />
              </label>
              <label className="cete_field">
                <span className="cete_label">{t("简介")}</span>
                <textarea
                  className="cete_textarea"
                  rows={2}
                  style={{ minHeight: 56 }}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder={t("说明该智能体或群聊的专长、目标或用途")}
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
                <select className="cete_input" aria-label={t("职责模板")} value={templateId} onChange={e => setTemplateId(e.target.value)}>
                  <option value="">{t("职责模板")}</option>
                  {ROLE_TEMPLATES.map(item => <option key={item.id} value={item.id}>{t(item.title)}</option>)}
                </select>
                {template && <button type="button" className="cete_btn" onClick={() => {
                  setPreviousPrompt(systemPrompt)
                  setSystemPrompt(t(template.prompt))
                  setTemplateId('')
                  setPreviewPrompt(false)
                }}>{t("替换提示词")}</button>}
                {previousPrompt !== null && <button type="button" className="cete_btn" onClick={() => {
                  setSystemPrompt(previousPrompt)
                  setPreviousPrompt(null)
                }}>{t("撤销替换")}</button>}
              </div>
              {template && <div className="cete_hint">{t(template.prompt)}</div>}
              <Tabs label={t("提示词视图")} value={previewPrompt ? 'preview' : 'edit'} onChange={view => setPreviewPrompt(view === 'preview')}
                items={[{ id: 'edit', label: t("编辑原文") }, { id: 'preview', label: t("Markdown 预览") }]} />
              {previewPrompt ? (
                <div className="cete_prompt_preview" role="region" aria-label={t("Markdown 预览")} tabIndex={0}>
                  {systemPrompt.trim()
                    ? <SafeMarkdown text={systemPrompt} botMentions={false} />
                    : <p className="cete_hint">{t("还没有系统提示词。")}</p>}
                </div>
              ) : (
                <textarea
                  className="cete_textarea cete_prompt_input"
                  aria-label={t("系统提示词")}
                  value={systemPrompt}
                  onChange={event => setSystemPrompt(event.target.value)}
                  placeholder={t("定义它的职责、语气与工作方式…")}
                  spellCheck={false}
                />
              )}
            </section>
    </>
  )
  const modeField = (
    <>
                <div className="cete_field">
                  <span className="cete_label">{t("执行模式")}</span>
                  <Tabs kind="choice" label={t("执行模式")} value={mode} items={[{ id: 'chat', label: 'Chat' }, { id: 'agent', label: 'Agent' }]}
                    onChange={next => { setMode(next); if (next === 'agent') setModelSource('dsh') }} />
                  <span className="cete_hint">{mode === 'agent' ? desktop ? t("可以读写文件、运行命令和联网。哪些操作先问你，由下面的执行权限决定。") : t("使用 DSH 原生 Agent，执行权限可在下方选择。") : t("轻量流式对话，不调用工具。")}</span>
                </div>
    </>
  )
  const sourceField = (
    <>
                {!desktop && <div className="cete_field">
                  <span className="cete_label">{t("模型来源")}</span>
                  <Tabs kind="choice" label={t("模型来源")} value={modelSource} onChange={setModelSource}
                    items={[{ id: 'dsh', label: t("DSH 模型") }, { id: 'custom', label: t("自定义端点"), disabled: mode === 'agent' }]} />
                  <span className="cete_hint">{mode === 'agent' ? t("Agent 模式仅支持 DSH 已配置的模型。") : t("可使用任意 OpenAI 兼容接口。")}</span>
                </div>}
    </>
  )
  const modelFields = <ModelFields draft={modelDraft} dshPicker={
    <ModelSelect value={modelDraft.dshRouteKey} models={models} defaultSelection={defaultSelection}
      onChange={modelDraft.handleSelectDshRoute} />
  } />
  const permissionField = mode === 'agent'
    ? <PermissionField desktop={desktop} permission={permission} permissionPresets={permissionPresets}
        openPermissions={openPermissions} setPermission={setPermission} />
    : null
  const folderFields = mode === 'agent' ? (
                  <WorkspaceFoldersField
                    label={t("工作目录")}
                    hint={desktop ? t("私聊使用此目录，群聊中使用群聊的工作区。") : t("首个自定义目录为主目录，其余作为附加目录注册到 DSH；群聊目录在对应群内自动生效，自定义目录用于 1:1 私聊。")}
                    cwd={cwd}
                    extraCwds={extraCwds}
                    writeCwds={writeCwds}
                    onChange={changeFolders}
                    inheritedRooms={joinedRooms}
                    host={workspaceHost}
                    permission={permission}
                    onSelectAuto={permissionPresets.includes('auto') ? () => setPermission('auto') : undefined}
                  />
  ) : desktop ? (
                <div className="cete_field">
                  <span className="cete_label">{t("项目目录与权限")}</span>
                  <span className="cete_hint">{t("Chat 无法访问文件。切换为 Agent 后，可以添加多个项目并分别设置权限。")}</span>
                  <button type="button" className="cete_btn" onClick={() => { setMode('agent'); setModelSource('dsh') }}>
                    {t("切换为 Agent 并配置目录")}
                  </button>
                </div>
  ) : null
  const skillFields = <SkillBindings skills={skills} skillBindings={skillBindings} setSkillBindings={setSkillBindings} />
  const toolFields = mode === 'agent'
    ? <DeniedToolsField desktop={desktop} deniedTools={deniedTools} setDeniedTools={setDeniedTools} />
    : null
  const limitFields = (
    <>
              <label className="cete_field">
                <span className="cete_label">{t("无进展超时（秒，可选，10 – 1800）")}</span>
                <input
                  className="cete_input"
                  type="number"
                  min={settings.defaultTimeoutSec.min}
                  max={settings.defaultTimeoutSec.max}
                  value={timeoutSecText}
                  onChange={e => setTimeoutSecText(e.target.value)}
                  placeholder={t("留空跟随群聊或全局默认（300 秒）")}
                />
              </label>

              <div className="cete_field_grid">
                <label className="cete_field">
                  <span className="cete_label">Temperature（0 – 2）</span>
                  <input className="cete_input" type="number" step="0.1" min="0" max="2" value={temperature} onChange={e => setTemperature(e.target.value)} placeholder={t("模型默认")} />
                </label>
                <label className="cete_field">
                  <span className="cete_label">Max Tokens</span>
                  <input className="cete_input" type="number" min="64" step="64" value={maxTokens} onChange={e => setMaxTokens(e.target.value)} placeholder={t("模型默认")} />
                </label>
              </div>
    </>
  )
  const deleteDialog = deleteDialogOpen && initial ? (
        <ConfirmDialog
          title={t(room ? "删除群聊" : "删除智能体")}
          message={initial.canManageBots
            ? t("确定删除「{name}」及其聊天记录吗？删除后可从侧栏创建新的管家，原配置和聊天记录无法恢复。", { name: initial.name })
            : t("确定删除「{name}」及其聊天记录吗？此操作无法撤销。", { name: initial.name })}
          confirmLabel={t("确认删除")}
          busy={saving}
          checkboxLabel={t("同时清理 Cete 托管工作目录（workspace，不影响外部自定义路径）")}
          checkboxChecked={deleteWorkspace}
          onCheckboxChange={setDeleteWorkspace}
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
    <AgentPageFrame page={page} title={name.trim() || title} sub={previewSub} changed={changed} saving={saving} error={error}
      avatar={<BotAvatar preset={avatarPreset} seed={avatarSeed} color={avatarColor} letter={letter} size={30} state={saving ? 'thinking' : 'idle'} animate />}
      onSave={root => void submit(root)} onDiscard={page.onReset}
      sections={{
        overview: page.overview,
        memory: <Card title={t("长期说明和经验")}>{memoryFields}</Card>,
        files: <>
          <Card title={t("工具与权限")}>{modeField}{permissionField}</Card>
          {folderFields && <Card title={t("文件夹")}>{folderFields}</Card>}
          {mode === 'agent' && <Card title={t("不允许使用的工具")}>{toolFields}</Card>}
        </>,
        schedule: page.schedule,
        instructions: <>
          <Card title={t("名称和简介")}>{identityFields}</Card>
          <Card title={t("系统提示词")}>{promptFields}</Card>
          <Card title={t("模型和技能")}>{sourceField}{modelFields}{skillFields}</Card>
          <Card title={t("头像")}>{avatarFields}</Card>
          <Card title={t("回复限制")}>{limitFields}</Card>
          {onDelete && <Card title={t("删除")}>
            <div className="cete_agent_delete">
              <span className="cete_hint">{t("删除智能体和它的聊天记录。此操作无法撤销。")}</span>
              <button type="button" className="cete_btn cete_btn_danger" disabled={saving}
                onClick={() => { setDeleteWorkspace(false); setDeleteDialogOpen(true) }}>
                <Icon name="trash" size={14} /> {t("删除智能体")}
              </button>
            </div>
          </Card>}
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
          <button type="button" className="cete_icon_btn" onClick={requestClose} aria-label={t("关闭")}>
            <Icon name="close" size={16} />
          </button>
        </div>

        <Tabs look="line" label={t("编辑分区")} panel="cete-editor" value={activeTab} onChange={setActiveTab} items={[
          { id: 'basic', label: kind === 'room' ? t("基础信息") : tabLabel(t("基础与人设"), t("人设")) },
          ...(kind === 'bot' ? [{ id: 'prompt' as const, label: tabLabel(t("系统提示词"), t("提示词")) }] : []),
          { id: 'model', label: kind === 'room' ? t("成员与协作（{count}）", { count: memberIds.length }) : tabLabel(t("模型与权限"), t("模型")) },
          { id: 'memory', icon: 'brain', label: kind === 'room' ? t("群聊记忆") : tabLabel(t("智能体记忆"), t("记忆")) },
          ...(kind === 'bot' ? [{ id: 'advanced' as const, label: tabLabel(t("高级设置"), t("高级")), count: advancedCount }] : []),
        ]} />

        <div key={activeTab} className="cete_modal_body" role="tabpanel" id="cete-editor" aria-labelledby={'cete-editor-tab-' + activeTab}>
          {activeTab === 'memory' ? (
            memoryFields
          ) : null}
          {activeTab === 'basic' ? (
            <>
              {!isEdit ? (
                <Tabs kind="choice" label={t("类型")} value={kind} onChange={next => { switchKind(next); setActiveTab('basic') }}
                  items={[{ id: 'bot', icon: 'sparkle', label: t("智能体") }, { id: 'room', icon: 'users', label: t("群聊") }]} />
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
              <div className="cete_field">
                <span className="cete_label">{t("成员 · 已选 {count}", { count: memberIds.length })}</span>
                {soloBots.length === 0 ? (
                  <div className="cete_hint">{t("请先创建至少一个智能体，再把它们加入群聊。")}</div>
                ) : (
                  <div className="cete_member_list">
                    {soloBots.map(bot => {
                      const order = memberIds.indexOf(bot.id)
                      const on = order >= 0
                      return (
                        <button key={bot.id} type="button" className="cete_member_pick" aria-pressed={on} data-active={on} onClick={() => toggleMember(bot.id)} title={on ? t("第 {order} 位发言", { order: order + 1 }) : undefined}>
                          <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji} size={26} />
                          <span>{displayBotName(bot.id, bot.name)}
                            {bot.description && <small title={bot.description}>{bot.description}</small>}
                          </span>
                          <span className="cete_check">{on ? order + 1 : null}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="cete_hint">{t("成员之间彼此可见且知晓各自专长；勾选顺序即首轮发言顺序。")}</div>
              </div>

              <div className="cete_field">
                <span className="cete_label">{t("协作模式")}</span>
                <Tabs kind="choice" fill className="cete_segment_4" label={t("协作模式")} value={roomMode} onChange={setRoomMode}
                  items={ROOM_MODE_ORDER.map(id => ({ id, icon: ROOM_MODE_META[id].icon, label: ROOM_MODE_META[id].short }))} />
                <span className="cete_hint">{ROOM_MODE_META[roomMode]?.editorHint ?? ROOM_MODE_META.once.editorHint}</span>
              </div>

              <div className="cete_field_grid">
                {roomMode !== 'once' ? (
                  <label className="cete_field">
                    <span className="cete_label">{t("单次最大发言数（1 – 16）")}</span>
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
                  <span className="cete_label">{t("无进展超时（秒，10 – 1800）")}</span>
                  <input
                    className="cete_input"
                    type="number"
                    min={settings.defaultTimeoutSec.min}
                    max={settings.defaultTimeoutSec.max}
                    value={timeoutSecText}
                    onChange={e => setTimeoutSecText(e.target.value)}
                    placeholder={t("留空默认 300 秒（5 分钟）")}
                  />
                </label>
              </div>

              <WorkspaceFoldersField
                host={workspaceHost}
                label={t("共享工作目录")}
                hint={desktop ? t("群聊中的智能体共用这个工作区。") : t("首个自定义目录为主目录，其余作为附加目录注册到 DSH；群内所有 Agent 成员共享此目录列表。")}
                cwd={cwd}
                extraCwds={extraCwds}
                writeCwds={writeCwds}
                onChange={changeFolders}
              />
            </>
          ) : null}

          {activeTab === 'model' && kind === 'bot' ? (
            <>
              <div className="cete_field_grid">
                {modeField}{sourceField}
              </div>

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
                onClick={() => { setDeleteWorkspace(false); setDeleteDialogOpen(true) }}
                disabled={saving}
              >
                <Icon name="trash" size={14} /> {t("删除")}
              </button>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={requestClose} disabled={saving}>{t("取消")}</button>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving}>
              {saving ? t("保存中…") : isEdit ? t("保存") : t(room ? "创建群聊" : "创建智能体")}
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
      <span className="cete_label">{t("专属技能（已选 {count}）", { count: skillBindings.length })}</span>
      {skills.length === 0 ? (
        <div className="cete_hint">{t("可在工作台「技能」中心创建技能或一键添加模板。")}</div>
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
                    ariaLabel={t("{name} 加载模式", { name: sk.name })}
                    value={binding.mode}
                    onChange={next => setSkillMode(sk.id, next as SkillLoadMode)}
                    options={[
                      { value: 'auto', label: t("智能匹配") },
                      { value: 'always', label: t("始终启用") },
                      { value: 'manual', label: t("手动调用") },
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
