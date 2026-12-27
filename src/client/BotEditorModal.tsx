import { LONG_MODEL_LIST, matchesModel } from './workbench/display.tsx'
import { ROLE_TEMPLATES } from '../shared/roles.ts'
import { displayBotDescription, displayBotName, localize, t } from './i18n.ts'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentPermissionPreset, WorkspaceHost, AvailableModelInfo, PublicBotRecord, RoomMode, SkillBinding, SkillLoadMode, SkillRecord } from '../shared/types.ts'
import type { BotSavePayload } from './api.ts'
import { ceteApi } from './api.ts'
import { FRESH_GROUP_PRESETS, namedCreaturePreset } from '../shared/avatars.ts'
import { effortNames } from '../shared/reasoning.ts'
import { AVATAR_PRESETS, avatarPresetsFor, BotAvatar, LETTER_PRESET, photoSource, resolvePresetId } from './avatars.tsx'
import { PhotoEditor, PhotoInput } from './avatars/PhotoEditor.tsx'
import { useDiscardGuard } from './useDiscardGuard.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { ReasoningWaves } from './ReasoningWaves.tsx'
import { Icon } from './icons.tsx'
import { EditorMemory } from './memory/EditorMemory.tsx'
import { AgentPageFrame, Card, type AgentPage } from './workbench/AgentPage.tsx'
import { SafeMarkdown } from './markdown.tsx'
import { CeteSelect, TagChipsInput } from './ui.tsx'
import { WorkspaceFoldersField, initialWriteCwds, readWorkspaceFolders } from './WorkspaceFoldersField.tsx'

/** Tile colours: every preset's own ocean tone plus DeepSeek blue. */
const SWATCHES = Array.from(new Set(['#4d6bfe', ...AVATAR_PRESETS.map(p => p.color)]))

const CUSTOM_EFFORTS = localize([
  { id: 'low', name: effortNames.low, description: t("轻量思考，响应更快") },
  { id: 'medium', name: effortNames.medium, description: '平衡思考深度与速度' },
  { id: 'high', name: effortNames.high, description: '深度推理，适合复杂问题' },
] as const)

interface ModelSelectProps {
  value: string
  models: AvailableModelInfo[]
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
  onChange: (next: string) => void
}

function ModelSelect({ value, models, defaultSelection, onChange }: ModelSelectProps) {
  const [open, setOpen] = useState(false)
  const [focusIdx, setFocusIdx] = useState(-1)
  const [query, setQuery] = useState('')
  const wrapRef = useRef<HTMLDivElement | null>(null)

  const needle = query.trim()
  const options = useMemo(() => {
    const shown = needle ? models.filter(m => matchesModel(m, needle)) : models
    // Keep each provider together, in the order the host lists them.
    const grouped = [...new Set(shown.map(m => m.provider))].flatMap(id => shown.filter(m => m.provider === id))
    return [
      ...(needle ? [] : [{ key: '', model: null as AvailableModelInfo | null }]),
      ...grouped.map(m => ({ key: `${m.provider}::${m.id}`, model: m as AvailableModelInfo | null })),
    ]
  }, [models, needle])
  const several = new Set(models.map(m => m.provider)).size > 1

  const selectedModel = value ? models.find(m => `${m.provider}::${m.id}` === value) ?? null : null

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const toggle = () => {
    setOpen(prev => {
      const next = !prev
      setQuery('')
      if (next) {
        const idx = options.findIndex(o => o.key === value)
        setFocusIdx(idx >= 0 ? idx : 0)
      }
      return next
    })
  }

  const pick = (key: string) => {
    onChange(key)
    setOpen(false)
  }

  const move = (next: (index: number) => number) => {
    setFocusIdx(next)
    requestAnimationFrame(() => wrapRef.current?.querySelector('[data-focused=true]')?.scrollIntoView({ block: 'nearest' }))
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        toggle()
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      move(i => (i + 1) % Math.max(1, options.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      move(i => (i - 1 + options.length) % Math.max(1, options.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const opt = options[focusIdx]
      if (opt) pick(opt.key)
    }
  }

  return (
    <div className="cete_select" ref={wrapRef} data-open={open}>
      <button
        type="button"
        className="cete_select_trigger"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={toggle}
        onKeyDown={handleKeyDown}
      >
        <span className="cete_select_val">
          {selectedModel ? (
            <>
              <span className="cete_select_dot" data-ok={selectedModel.available} />
              <span className="cete_select_name">{selectedModel.name}</span>
              <span className="cete_select_tag">{t(selectedModel.providerName)}</span>
              {!selectedModel.available ? <span className="cete_select_warn">{t("未配置凭据")}</span> : null}
            </>
          ) : (
            <>
              <span className="cete_select_name">{t("跟随默认模型")}</span>
              {defaultSelection ? (
                <span className="cete_select_tag">{defaultSelection.model}</span>
              ) : null}
            </>
          )}
        </span>
        <span className="cete_select_chev"><Icon name="chevronDown" size={14} /></span>
      </button>

      {open ? (
        <div className="cete_select_menu" role="listbox">
          {models.length > LONG_MODEL_LIST && <label className="cete_model_search">
            <Icon name="search" size={15} />
            <input type="search" autoFocus value={query} aria-label={t("搜索模型")} placeholder={t("搜索模型")} spellCheck={false}
              onChange={e => { setQuery(e.target.value); setFocusIdx(0) }}
              onKeyDown={e => { if (!e.nativeEvent.isComposing) handleKeyDown(e) }} />
          </label>}
          {!options.length && <p className="cete_model_empty">{t("没有匹配的模型")}</p>}
          {options.map((opt, idx) => {
            const active = opt.key === value
            const focused = idx === focusIdx
            if (!opt.model) {
              return (
                <React.Fragment key="__default__">
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    className="cete_select_opt"
                    data-active={active}
                    data-focused={focused}
                    onMouseEnter={() => setFocusIdx(idx)}
                    onClick={() => pick('')}
                  >
                    <div className="cete_select_opt_main">
                      <span className="cete_select_opt_title">{t("跟随默认模型")}</span>
                      {defaultSelection ? (
                        <span className="cete_select_opt_sub">
                          {defaultSelection.provider} / {defaultSelection.model}
                        </span>
                      ) : (
                        <span className="cete_select_opt_sub">{window.ceteDesktop ? t("桌面默认模型") : t("自动使用 DSH 当前默认模型")}</span>
                      )}
                    </div>
                    {active ? <span className="cete_select_check"><Icon name="check" size={14} strokeWidth={2.2} /></span> : null}
                  </button>
                  {models.length > 0 ? <div className="cete_select_sep" /> : null}
                </React.Fragment>
              )
            }
            const m = opt.model
            const heading = several && options[idx - 1]?.model?.provider !== m.provider
            return <React.Fragment key={opt.key}>
              {heading && <div className="cete_model_heading">{t(m.providerName)}</div>}
              <button
                type="button"
                role="option"
                aria-selected={active}
                className="cete_select_opt"
                data-active={active}
                data-focused={focused}
                data-unavailable={!m.available}
                onMouseEnter={() => setFocusIdx(idx)}
                onClick={() => pick(opt.key)}
              >
                <div className="cete_select_opt_main">
                  <div className="cete_select_opt_row">
                    <span className="cete_select_dot" data-ok={m.available} />
                    <span className="cete_select_opt_title">{m.name}</span>
                    {m.reasoning?.efforts.length ? (
                      <span className="cete_select_pill"><Icon name="brain" size={10} /> {t("可调思考")}</span>
                    ) : null}
                    {!m.available ? <span className="cete_select_warn">{t("未配置凭据")}</span> : null}
                  </div>
                  <span className="cete_select_opt_sub">
                    {several ? m.description ?? m.id : t(m.providerName) + (m.description ? ` · ${m.description}` : '')}
                  </span>
                </div>
                {active ? <span className="cete_select_check"><Icon name="check" size={14} strokeWidth={2.2} /></span> : null}
              </button>
            </React.Fragment>
          })}
        </div>
      ) : null}
    </div>
  )
}

const permissionHints: Record<AgentPermissionPreset, string> = localize({
  'read-only': 'DSH 沙箱默认禁止修改文件。仍可读取系统允许访问的文件。',
  'workspace-write': '可在当前工作区和 DSH 允许的目录内修改文件。群聊使用群工作目录。',
  'danger-full-access': '允许在系统权限范围内修改工作区外的文件，DSH 不再请求审批。仅用于可信任务。',
  auto: '使用完全访问沙箱，由 DSH 自动审查插件处理审批。',
})

export const permissionCards: readonly {
  id: AgentPermissionPreset
  title: string
  desc: string
  danger?: boolean
}[] = localize([
  { id: 'read-only', title: '仅可查看', desc: '只读文件与检索，不可修改文件' },
  { id: 'workspace-write', title: '工作区内修改', desc: '受系统沙箱保护，仅限工作目录内修改' },
  { id: 'auto', title: '自动审批', desc: '使用完全访问沙箱，由 DSH 自动审查插件处理审批。' },
  { id: 'danger-full-access', title: '完全访问', desc: '跳过沙箱与审批，仅用于高度可信任务', danger: true },
] as const)

const COMMON_DENIABLE_TOOLS: readonly { id: string; label: string }[] = localize([
  { id: 'pwsh', label: '终端 (pwsh)' },
  { id: 'bash', label: '终端 (bash)' },
  { id: 'write', label: '新建文件 (write)' },
  { id: 'edit', label: '编辑文件 (edit)' },
  { id: 'apply_patch', label: '补丁修改 (patch)' },
  { id: 'cete_dm', label: '私信队友 (cete_dm)' },
  { id: 'cete_delegate_async', label: '派发后台任务' },
  { id: 'cete_memory_write', label: '写入记忆' },
] as const)

const COMMON_TOOL_IDS = new Set(COMMON_DENIABLE_TOOLS.map(item => item.id))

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
  defaultSelection: { provider: string; model: string; reasoningEffort?: string } | null
  onSave: (payload: BotSavePayload) => Promise<void>
  onDelete?: (id: string, deleteWorkspace?: boolean) => Promise<void>
  onClose: () => void
}

function tabLabel(full: string, short: string) {
  return <><span className="cete_tab_full">{full}</span><span className="cete_tab_short" aria-hidden="true">{short}</span></>
}

function pickFreshPreset(kind: 'bot' | 'room', allBots: PublicBotRecord[]): string {
  const pool = avatarPresetsFor(kind).filter(p => kind === 'bot' || FRESH_GROUP_PRESETS.includes(p.id))
  const counts = new Map<string, number>(pool.map(p => [p.id, 0]))
  for (const b of allBots) {
    if (b.kind !== kind) continue
    const pid = resolvePresetId(b.avatarPreset, b.id)
    if (pid && counts.has(pid)) counts.set(pid, (counts.get(pid) ?? 0) + 1)
  }
  return pool.reduce((best, p) => ((counts.get(p.id) ?? 0) < (counts.get(best.id) ?? 0) ? p : best), pool[0]!).id
}

function presetColor(id: string): string {
  return AVATAR_PRESETS.find(p => p.id === id)?.color ?? SWATCHES[0]!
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
  const missingPermission = Boolean(permission && !permissionPresets.includes(permission))

  const initialPreset = initial
    ? (photoSource(initial.avatarPreset) ? initial.avatarPreset! : resolvePresetId(initial.avatarPreset, initial.id) ?? LETTER_PRESET)
    : pickFreshPreset(kind, allBots)
  const [avatarPreset, setAvatarPreset] = useState(initialPreset)
  const [presetTouched, setPresetTouched] = useState(isEdit)
  // Stays on offer while another avatar is being tried.
  const [photo, setPhoto] = useState(photoSource(initialPreset) ? initialPreset : '')
  const [photoFile, setPhotoFile] = useState<File>()
  const photoInput = useRef<HTMLInputElement>(null)
  const [avatarColor, setAvatarColor] = useState(initial?.avatarColor ?? presetColor(initialPreset))
  const avatarSeed = initial?.id ?? 'new'
  const originalColor = initial?.avatarColor?.toLowerCase()
  const colors = originalColor && !SWATCHES.includes(originalColor) ? [...SWATCHES, originalColor] : SWATCHES
  const [avatarEmoji, setAvatarEmoji] = useState(initial?.avatarEmoji ?? '')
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

  const [modelSource, setModelSource] = useState<'dsh' | 'custom'>(desktop ? 'dsh' : initial?.modelConfig.source ?? 'dsh')
  const initialRouteKey = initial?.modelConfig.provider && initial?.modelConfig.model
    ? `${initial.modelConfig.provider}::${initial.modelConfig.model}`
    : ''
  const [dshRouteKey, setDshRouteKey] = useState(initialRouteKey)
  const [reasoningEffort, setReasoningEffort] = useState(initial?.modelConfig.reasoningEffort ?? '')
  const [customBaseUrl, setCustomBaseUrl] = useState(initial?.modelConfig.baseUrl ?? '')
  const [customModel, setCustomModel] = useState(initial?.modelConfig.model ?? '')
  const [customApiKeyEnv, setCustomApiKeyEnv] = useState(initial?.modelConfig.apiKeyEnv ?? '')
  const [customApiKey, setCustomApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [customTesting, setCustomTesting] = useState(false)
  const [customModels, setCustomModels] = useState<string[]>([])
  const [customTestNotice, setCustomTestNotice] = useState('')
  const [temperature, setTemperature] = useState(
    initial?.modelConfig.temperature !== undefined ? String(initial.modelConfig.temperature) : '',
  )
  const [maxTokens, setMaxTokens] = useState(
    initial?.modelConfig.maxTokens !== undefined ? String(initial.modelConfig.maxTokens) : '',
  )
  const [memberIds, setMemberIds] = useState<string[]>(initial?.memberIds ?? [])
  const [skillBindings, setSkillBindings] = useState<SkillBinding[]>(() =>
    initial?.skillBindings && initial.skillBindings.length > 0
      ? initial.skillBindings
      : (initial?.skillIds ?? []).map(skillId => ({ skillId, mode: 'always' as const })),
  )
  const [deniedTools, setDeniedTools] = useState<string[]>(() => initial?.deniedTools ?? [])
  const toggleDeniedTool = (toolId: string) => {
    setDeniedTools(prev => (prev.includes(toolId) ? prev.filter(id => id !== toolId) : [...prev, toolId]))
  }
  const customDeniedTools = deniedTools.filter(id => !COMMON_TOOL_IDS.has(id))
  const [roleMemoryEnabled, setRoleMemoryEnabled] = useState<boolean>(Boolean(initial?.roleMemory?.enabled))
  const [roleMemoryContent, setRoleMemoryContent] = useState<string>(initial?.roleMemory?.content ?? '')
  const [useRoleMemory, setUseRoleMemory] = useState<boolean>(initial?.useRoleMemory !== false)
  const [roomMode, setRoomMode] = useState<RoomMode>(initial?.roomMode ?? 'relay')
  const [maxTurns, setMaxTurns] = useState<number>(initial?.maxTurns ?? 8)
  const [saving, setSaving] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deleteWorkspace, setDeleteWorkspace] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  // Compare values instead of tracking edits, so undoing a change leaves nothing to confirm.
  const fingerprint = JSON.stringify([
    name, description, mode, permission, presetTouched || isEdit ? [avatarPreset, avatarColor] : '', avatarEmoji, systemPrompt,
    channelMemory, cwd, extraCwds, writeCwds, timeoutSecText, modelSource, dshRouteKey, reasoningEffort, customBaseUrl, customModel,
    customApiKeyEnv, customApiKey, clearApiKey, temperature, maxTokens, memberIds, skillBindings, deniedTools, roleMemoryEnabled,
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
  const letter = (avatarEmoji.trim() || name.trim().slice(0, 1) || 'A').toUpperCase()

  const activeDshModel = useMemo(() => {
    if (dshRouteKey) {
      return models.find(m => `${m.provider}::${m.id}` === dshRouteKey) ?? null
    }
    if (defaultSelection) {
      return models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) ?? null
    }
    return null
  }, [dshRouteKey, models, defaultSelection])

  const effortOptions = modelSource === 'dsh'
    ? (activeDshModel?.reasoning?.efforts ?? [])
    : CUSTOM_EFFORTS

  const effortLevels = effortOptions.map(opt => opt.id)
  const handleSelectDshRoute = (nextKey: string) => {
    setDshRouteKey(nextKey)
    if (!reasoningEffort) return
    const nextModel = nextKey
      ? models.find(m => `${m.provider}::${m.id}` === nextKey)
      : (defaultSelection ? models.find(m => m.provider === defaultSelection.provider && m.id === defaultSelection.model) : undefined)
    const nextEfforts = nextModel?.reasoning?.efforts ?? []
    if (!nextEfforts.some(e => e.id === reasoningEffort)) {
      setReasoningEffort('')
    }
  }

  useEffect(() => { if (!page) nameRef.current?.focus() }, [])
  useEffect(() => {
    if (page) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || saving || deleteDialogOpen || guard.asking ||
        (e.target instanceof Element && e.target.closest('.cete_folders_add_row input'))) return
      e.preventDefault()
      e.stopPropagation()
      requestClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  const switchKind = (next: 'bot' | 'room') => {
    if (next === kind) return
    setKind(next)
    if (avatarPreset === LETTER_PRESET || photoSource(avatarPreset)) return
    const preset = (next === 'bot' ? namedCreaturePreset(name) : undefined) ?? pickFreshPreset(next, allBots)
    setAvatarPreset(preset)
    setAvatarColor(presetColor(preset))
    setPresetTouched(false)
  }

  const choosePreset = (id: string) => {
    setPresetTouched(true)
    if (id === avatarPreset) return
    setAvatarPreset(id)
    if (id !== LETTER_PRESET && !photoSource(id)) setAvatarColor(presetColor(id))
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
    if (kind === 'bot' && modelSource === 'custom' && (!customBaseUrl.trim() || !customModel.trim())) {
      setError(t("自定义端点需要填写 Base URL 和 Model ID。"))
      return
    }
    setSaving(true)
    setError('')
    try {
      let provider = ''
      let model = ''
      if (modelSource === 'dsh' && dshRouteKey) {
        const sep = dshRouteKey.indexOf('::')
        if (sep > 0) {
          provider = dshRouteKey.slice(0, sep)
          model = dshRouteKey.slice(sep + 2)
        }
      } else if (modelSource === 'custom') {
        model = customModel.trim()
      }

      const tempNum = temperature.trim() !== '' ? Number(temperature) : undefined
      const maxTokNum = maxTokens.trim() !== '' ? Number(maxTokens) : undefined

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
          modelConfig: {
            source: modelSource,
            provider,
            model,
            ...(modelSource === 'custom' ? {
              baseUrl: customBaseUrl.trim(),
              apiKeyEnv: customApiKeyEnv.trim(),
              ...(customApiKey.trim() ? { apiKey: customApiKey.trim() } : {}),
              ...(clearApiKey ? { clearApiKey: true } : {}),
            } : {}),
            ...(tempNum !== undefined && Number.isFinite(tempNum) ? { temperature: tempNum } : {}),
            ...(maxTokNum !== undefined && Number.isFinite(maxTokNum) && maxTokNum > 0 ? { maxTokens: maxTokNum } : {}),
            reasoningEffort: effortOptions.some(e => e.id === reasoningEffort) ? reasoningEffort : '',
          },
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
          maxTurns: Math.min(Math.max(Math.round(maxTurns) || 8, 1), 16),
          cwd: mergedFolders.cwd,
          extraCwds: mergedFolders.extraCwds,
          channelMemory: channelMemory.trim(),
          useRoleMemory,
        }),
        timeoutSec: timeoutSecText.trim() ? Math.min(Math.max(Number(timeoutSecText) || 300, 10), 1800) : null,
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
                    if (kind === 'bot' && !presetTouched) {
                      const preset = namedCreaturePreset(nextName) ?? initialPreset
                      if (preset !== avatarPreset) {
                        setAvatarPreset(preset)
                        setAvatarColor(presetColor(preset))
                      }
                    }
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
  const avatarFields = (
    <>
              <div className="cete_field">
                <span className="cete_label">{kind === 'room' ? t("群聊头像") : t("智能体头像")}</span>
                <div className="cete_av_grid">
                  {avatarPresetsFor(kind).map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className="cete_av_pick"
                      data-active={avatarPreset === p.id}
                      aria-pressed={avatarPreset === p.id}
                      onClick={() => choosePreset(p.id)}
                      title={t(p.name)}
                    >
                      <BotAvatar preset={p.id} seed={avatarSeed} color={avatarPreset === p.id ? avatarColor : p.color} letter="" size={38} animate={avatarPreset === p.id} />
                      {avatarPreset === p.id && <Icon name="check" size={13} />}
                      <span>{t(p.name)}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="cete_av_pick"
                    data-active={avatarPreset === LETTER_PRESET}
                    aria-pressed={avatarPreset === LETTER_PRESET}
                    onClick={() => choosePreset(LETTER_PRESET)}
                    title={t("字母徽章")}
                  >
                    <BotAvatar preset={LETTER_PRESET} seed={avatarSeed} color={avatarColor} letter={letter} size={38} />
                    {avatarPreset === LETTER_PRESET && <Icon name="check" size={13} />}
                    <span>{t("字母")}</span>
                  </button>
                  {photo && <button type="button" className="cete_av_pick" data-active={avatarPreset === photo} aria-pressed={avatarPreset === photo}
                    title={t("使用这张照片")} onClick={() => choosePreset(photo)}>
                    <BotAvatar preset={photo} seed={avatarSeed} color={avatarColor} letter={letter} size={38} />
                    {avatarPreset === photo && <Icon name="check" size={13} />}
                    <span>{t("照片")}</span>
                  </button>}
                  <button type="button" className="cete_av_pick" title={t("从电脑里选一张照片当头像")} onClick={() => photoInput.current?.click()}>
                    <span className="cete_av_upload" aria-hidden="true"><Icon name="plus" size={17} /></span>
                    <span>{photo ? t("换照片") : t("上传照片")}</span>
                  </button>
                </div>
                <PhotoInput inputRef={photoInput} onPick={setPhotoFile} />
                {photoFile && <PhotoEditor file={photoFile} size={256} onAnother={() => photoInput.current?.click()} onClose={() => setPhotoFile(undefined)}
                  onDone={next => { setPhoto(next); choosePreset(next); setPhotoFile(undefined) }} />}
              </div>

              {avatarPreset === LETTER_PRESET && <div className="cete_field_grid">
                <div className="cete_field">
                  <span className="cete_label">{t("底色")}</span>
                  <div className="cete_swatch_row">
                    {colors.map(hex => (
                      <button
                        key={hex}
                        type="button"
                        className="cete_swatch"
                        style={{ backgroundColor: hex }}
                        data-active={avatarColor.toLowerCase() === hex.toLowerCase()}
                        aria-pressed={avatarColor.toLowerCase() === hex.toLowerCase()}
                        onClick={() => { setAvatarColor(hex); setPresetTouched(true) }}
                        aria-label={hex}
                      />
                    ))}
                  </div>
                </div>
                <label className="cete_field">
                  <span className="cete_label">{t("徽章字符")}</span>
                  <input
                    className="cete_input"
                    value={avatarEmoji}
                    onChange={e => setAvatarEmoji(e.target.value)}
                    placeholder={t("默认取名称首字")}
                    maxLength={4}
                  />
                </label>
              </div>}
    </>
  )
  const promptFields = (
    <>
            <section id="cete-prompt-panel" role="tabpanel" aria-labelledby="cete-prompt-tab" className="cete_prompt_panel">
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
              <div className="cete_segment" role="group" aria-label={t("提示词视图")}>
                <button type="button" className="cete_segment_opt" data-active={!previewPrompt} aria-pressed={!previewPrompt} onClick={() => setPreviewPrompt(false)}>{t("编辑原文")}</button>
                <button type="button" className="cete_segment_opt" data-active={previewPrompt} aria-pressed={previewPrompt} onClick={() => setPreviewPrompt(true)}>{t("Markdown 预览")}</button>
              </div>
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
                  <div className="cete_segment">
                    <button type="button" className="cete_segment_opt" data-active={mode === 'chat'} onClick={() => setMode('chat')}>Chat</button>
                    <button type="button" className="cete_segment_opt" data-active={mode === 'agent'} onClick={() => { setMode('agent'); setModelSource('dsh') }}>Agent</button>
                  </div>
                  <span className="cete_hint">{mode === 'agent' ? desktop ? t("使用工作区工具，每次修改文件前都需要确认。") : t("使用 DSH 原生 Agent，执行权限可在下方选择。") : t("轻量流式对话，不调用工具。")}</span>
                </div>
    </>
  )
  const sourceField = (
    <>
                {!desktop && <div className="cete_field">
                  <span className="cete_label">{t("模型来源")}</span>
                  <div className="cete_segment">
                    <button type="button" className="cete_segment_opt" data-active={modelSource === 'dsh'} onClick={() => setModelSource('dsh')}>{t("DSH 模型")}</button>
                    <button type="button" className="cete_segment_opt" data-active={modelSource === 'custom'} disabled={mode === 'agent'} onClick={() => setModelSource('custom')}>{t("自定义端点")}</button>
                  </div>
                  <span className="cete_hint">{mode === 'agent' ? t("Agent 模式仅支持 DSH 已配置的模型。") : t("可使用任意 OpenAI 兼容接口。")}</span>
                </div>}
    </>
  )
  const modelFields = (
    <>
              {modelSource === 'dsh' ? (
                <div className="cete_field">
                  <span className="cete_label">{t("模型")}</span>
                  <ModelSelect
                    value={dshRouteKey}
                    models={models}
                    defaultSelection={defaultSelection}
                    onChange={handleSelectDshRoute}
                  />
                </div>
              ) : (
                <>
                  <div className="cete_field_grid">
                    <label className="cete_field">
                      <span className="cete_label">Base URL</span>
                      <input className="cete_input" value={customBaseUrl} onChange={e => setCustomBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
                    </label>
                    <label className="cete_field">
                      <span className="cete_label">Model ID</span>
                      <input className="cete_input" value={customModel} onChange={e => setCustomModel(e.target.value)} placeholder="deepseek-chat" />
                    </label>
                  </div>
                  <div className="cete_field_grid">
                    <label className="cete_field">
                      <span className="cete_label">{t("宿主授权的 API Key 环境变量")}</span>
                      <input className="cete_input" value={customApiKeyEnv} onChange={e => setCustomApiKeyEnv(e.target.value)} placeholder="OPENAI_API_KEY" />
                    </label>
                    <label className="cete_field">
                      <span className="cete_label">{t("或直接填写 Key")}{initial?.modelConfig.hasApiKey ? t("（服务地址不变时可留空）") : ''}</span>
                      <input
                        type="password"
                        className="cete_input"
                        value={customApiKey}
                        onChange={e => { setCustomApiKey(e.target.value); setClearApiKey(false) }}
                        placeholder="sk-..."
                        autoComplete="new-password"
                      />
                    </label>
                  </div>
                  {initial?.modelConfig.hasApiKey ? (
                    <label className="cete_member_row">
                      <input type="checkbox" checked={clearApiKey} onChange={e => setClearApiKey(e.target.checked)} />
                      <span>{t("清除已保存的本地 API Key")}</span>
                    </label>
                  ) : null}
                  <div className="cete_workspace_actions">
                    <button
                      type="button"
                      className="cete_btn"
                      disabled={customTesting || !customBaseUrl.trim()}
                      onClick={async () => {
                        setCustomTesting(true)
                        setCustomTestNotice('')
                        try {
                          const res = await ceteApi.testCustomModel({
                            botId: initial?.id,
                            baseUrl: customBaseUrl.trim(),
                            apiKey: customApiKey.trim() || undefined,
                            apiKeyEnv: customApiKeyEnv.trim() || undefined,
                            model: customModel.trim() || undefined,
                          })
                          const list = res.models ?? []
                          setCustomModels(list)
                          if (!customModel.trim() && list[0]) setCustomModel(list[0])
                          setCustomTestNotice(
                            res.status === 'listed'
                              ? t("连接成功，获取到 {count} 个模型", { count: list.length })
                              : res.status === 'unlisted'
                                ? t("已连接，获取到 {count} 个模型，可点击下方填入 Model ID。", { count: list.length })
                                : t("此接口未提供 /models 列表，请手动填写模型 ID。"),
                          )
                        } catch (err) {
                          setCustomModels([])
                          setCustomTestNotice(err instanceof Error ? err.message : t("连接失败，请检查 Base URL、API Key 与网络。"))
                        } finally {
                          setCustomTesting(false)
                        }
                      }}
                    >
                      {customTesting ? t("正在测试…") : t("测试连接并获取模型")}
                    </button>
                  </div>
                  {customTestNotice ? <div className="cete_hint" role="status">{customTestNotice}</div> : null}
                  {customModels.length > 0 ? (
                    <div className="cete_model_chips">
                      {customModels.slice(0, 24).map(id => (
                        <button
                          key={id}
                          type="button"
                          className="cete_model_chip"
                          data-active={customModel === id}
                          onClick={() => setCustomModel(id)}
                        >
                          {id}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              )}

              {effortOptions.length > 0 ? (
                <div className="cete_field">
                  <span className="cete_label cete_label_icon">
                    <Icon name="brain" size={12} /> {t("默认推理强度")}
                  </span>
                  <div className="cete_segment cete_segment_wrap" role="radiogroup" aria-label={t("默认推理强度")}>
                    <button
                      type="button"
                      className="cete_segment_opt"
                      data-active={reasoningEffort === ''}
                      onClick={() => setReasoningEffort('')}
                    >
                      {t("默认")}
                    </button>
                    {effortOptions.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        className="cete_segment_opt"
                        data-active={reasoningEffort === opt.id}
                        onClick={() => setReasoningEffort(opt.id)}
                        title={opt.description}
                      >
                        <ReasoningWaves level={opt.id} levels={effortLevels} />
                        {opt.name}
                      </button>
                    ))}
                  </div>
                  <span className="cete_hint">
                    {(() => {
                      const picked = effortOptions.find(e => e.id === reasoningEffort)
                      if (picked?.description) return picked.description
                      if (modelSource === 'dsh' && activeDshModel?.reasoning?.defaultEffort) {
                        const defName = effortOptions.find(e => e.id === activeDshModel.reasoning?.defaultEffort)?.name ?? activeDshModel.reasoning.defaultEffort
                        return t("留空跟随模型默认（当前默认：{name}）。", { name: defName })
                      }
                      return modelSource === 'custom'
                        ? t("通过 OpenAI 兼容参数 reasoning_effort 传递，默认不传。")
                        : t("控制模型的推理思考深度；更高程度通常更准确但耗时更长。")
                    })()}
                  </span>
                </div>
              ) : modelSource === 'dsh' && models.length > 0 ? (
                <div className="cete_hint">{t("当前所选模型没有可调节的推理强度。")}</div>
              ) : null}
    </>
  )
  const permissionField = mode !== 'agent' ? null : (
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
                      {permissionCards.filter(card => !desktop || card.id === 'read-only' || card.id === 'workspace-write').map((card, idx) => {
                        const available = permissionPresets.includes(card.id)
                        const active = permission === card.id
                        return (
                          <button
                            key={card.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            autoFocus={openPermissions && (active || (!permission && idx === 0))}
                            disabled={!available}
                            className="cete_perm_card"
                            data-active={active}
                            data-danger={card.danger || undefined}
                            onClick={() => setPermission(card.id)}
                          >
                            <span className="cete_perm_card_head">
                              <span className="cete_perm_card_title">{card.title}</span>
                              {card.danger ? <span className="cete_badge" data-tone="error">{t("高权限")}</span> : null}
                              {!available ? <span className="cete_chip">{t("不可用")}</span> : null}
                            </span>
                            <span className="cete_perm_card_desc">{desktop && card.id === 'workspace-write'
                              ? t("仅限工作区内，每次修改前都需要确认。") : card.desc}</span>
                          </button>
                        )
                      })}
                    </div>
                    <span className="cete_hint" role="status" style={missingPermission || permission === 'danger-full-access' ? { color: 'var(--cete-err)' } : undefined}>
                      {desktop ? permission === 'read-only' ? t("只能查看和搜索工作区文件。") : t("仅限工作区内，每次修改前都需要确认。")
                        : missingPermission ? t("所选预设已不可用，执行将暂停。请重新选择或恢复对应插件。")
                        : permission ? permissionHints[permission]
                        : permissionPresets.length ? t("沿用 DSH 的会话权限。")
                        : t("当前宿主未提供可选权限，将沿用 DSH 的会话设置。")}
                    </span>
                    <span className="cete_hint">{t("保存后适用于该智能体的新会话，包括群聊和后台任务。不会自动重试失败的操作。")}</span>
                  </div>
  )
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
  const toolFields = (
    <>
              {mode === 'agent' ? (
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
                    {COMMON_DENIABLE_TOOLS.filter(item => !desktop || !['pwsh', 'bash', 'apply_patch'].includes(item.id)).map(item => {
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
              ) : null}
    </>
  )
  const limitFields = (
    <>
              <label className="cete_field">
                <span className="cete_label">{t("单轮思考超时（秒，可选，10 – 1800）")}</span>
                <input
                  className="cete_input"
                  type="number"
                  min={10}
                  max={1800}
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
    <div className="cete_backdrop cete_editor_backdrop" data-project={initial?.kind === 'room'} onMouseDown={(e) => { if (e.target === e.currentTarget && !deleteDialogOpen) requestClose() }}>
      <form className="cete_modal cete_editor_modal" role="dialog" aria-modal="true" aria-labelledby="cete-editor-title" onMouseDown={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }}>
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

        <div className="cete_modal_tabs" role="tablist" aria-label={t("编辑分区")}>
          <button
            type="button"
            role="tab"
            className="cete_modal_tab"
            aria-selected={activeTab === 'basic'}
            data-active={activeTab === 'basic'}
            onClick={() => setActiveTab('basic')}
          >
            {kind === 'room' ? t("基础信息") : tabLabel(t("基础与人设"), t("人设"))}
          </button>
          {kind === 'bot' ? (
            <button
              id="cete-prompt-tab"
              type="button"
              role="tab"
              className="cete_modal_tab"
              aria-selected={activeTab === 'prompt'}
              aria-controls="cete-prompt-panel"
              data-active={activeTab === 'prompt'}
              onClick={() => setActiveTab('prompt')}
            >
              {tabLabel(t("系统提示词"), t("提示词"))}
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            className="cete_modal_tab"
            aria-selected={activeTab === 'model'}
            data-active={activeTab === 'model'}
            onClick={() => setActiveTab('model')}
          >
            {kind === 'room' ? t("成员与协作（{count}）", { count: memberIds.length }) : tabLabel(t("模型与权限"), t("模型"))}
          </button>
          <button type="button" role="tab" id="cete-memory-tab" className="cete_modal_tab"
            aria-selected={activeTab === 'memory'} data-active={activeTab === 'memory'}
            aria-controls="cete-memory-panel" onClick={() => setActiveTab('memory')}>
            <Icon name="brain" size={15} />
            {kind === 'room' ? t("群聊记忆") : tabLabel(t("智能体记忆"), t("记忆"))}
          </button>
          {kind === 'bot' ? (
            <button
              type="button"
              role="tab"
              className="cete_modal_tab"
              aria-selected={activeTab === 'advanced'}
              data-active={activeTab === 'advanced'}
              onClick={() => setActiveTab('advanced')}
            >
              <span>{tabLabel(t("高级设置"), t("高级"))}</span>
              {advancedCount > 0 ? <span className="cete_modal_tab_badge">{advancedCount}</span> : null}
            </button>
          ) : null}
        </div>

        <div key={activeTab} className="cete_modal_body">
          {activeTab === 'memory' ? (
            memoryFields
          ) : null}
          {activeTab === 'basic' ? (
            <>
              {!isEdit ? (
                <div className="cete_segment" role="tablist">
                  <button type="button" className="cete_segment_opt" data-active={kind === 'bot'} onClick={() => { switchKind('bot'); setActiveTab('basic') }}>
                    <Icon name="sparkle" size={13} /> {t("智能体")}
                  </button>
                  <button type="button" className="cete_segment_opt" data-active={kind === 'room'} onClick={() => { switchKind('room'); setActiveTab('basic') }}>
                    <Icon name="users" size={13} /> {t("群聊")}
                  </button>
                </div>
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
                <div className="cete_segment cete_segment_4">
                  <button type="button" className="cete_segment_opt" data-active={roomMode === 'relay'} onClick={() => setRoomMode('relay')}>
                    <Icon name="relay" size={12} /> {t("智能协作")}
                  </button>
                  <button type="button" className="cete_segment_opt" data-active={roomMode === 'coordinator'} onClick={() => setRoomMode('coordinator')}>
                    <Icon name="sparkle" size={12} /> {t("总管")}
                  </button>
                  <button type="button" className="cete_segment_opt" data-active={roomMode === 'roundtable'} onClick={() => setRoomMode('roundtable')}>
                    <Icon name="repeat" size={12} /> {t("圆桌")}
                  </button>
                  <button type="button" className="cete_segment_opt" data-active={roomMode === 'once'} onClick={() => setRoomMode('once')}>
                    <Icon name="users" size={12} /> {t("单轮")}
                  </button>
                </div>
                <span className="cete_hint">
                  {roomMode === 'coordinator'
                    ? t("首位成员派工，成员各答一轮后由总管汇总。需要来回质疑时可选圆桌。")
                    : roomMode === 'relay'
                      ? t("直接说目标，由系统选人。想听不同意见，可以说「请从数据和文案两个角度分别回答」。需要独立验收时，在「本条安排」中选「交付验收」。")
                      : roomMode === 'roundtable'
                        ? t("全员连续多轮碰撞，无补充的成员自动跳过并结束。")
                        : t("仅首轮依次发言一次，不触发后续接力。")}
                </span>
              </div>

              <div className="cete_field_grid">
                {roomMode !== 'once' ? (
                  <label className="cete_field">
                    <span className="cete_label">{t("单次最大发言数（1 – 16）")}</span>
                    <input
                      className="cete_input"
                      type="number"
                      min={1}
                      max={16}
                      value={maxTurns}
                      onChange={e => setMaxTurns(Math.min(Math.max(Number(e.target.value) || 1, 1), 16))}
                    />
                  </label>
                ) : null}
                <label className="cete_field">
                  <span className="cete_label">{t("单轮思考超时（秒，10 – 1800）")}</span>
                  <input
                    className="cete_input"
                    type="number"
                    min={10}
                    max={1800}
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

          {error ? <div className="cete_modal_error">{error}</div> : null}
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
    </div>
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
