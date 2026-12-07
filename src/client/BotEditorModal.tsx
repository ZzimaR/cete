import React, { useEffect, useRef, useState } from 'react'
import type { AvailableModelInfo, PublicBotRecord } from '../shared/types.ts'
import type { BotSavePayload } from './api.ts'
import { AVATAR_PRESETS, BotAvatar, LETTER_PRESET, resolvePresetId } from './avatars.tsx'
import { Icon } from './icons.tsx'

/** Tile colours: every preset's own ocean tone plus DeepSeek blue. */
const SWATCHES = Array.from(new Set(['#4d6bfe', ...AVATAR_PRESETS.map(p => p.color)]))

export interface BotEditorModalProps {
  initial?: PublicBotRecord | null
  defaultKind?: 'bot' | 'room'
  allBots: PublicBotRecord[]
  models: AvailableModelInfo[]
  defaultSelection: { provider: string; model: string } | null
  onSave: (payload: BotSavePayload) => Promise<void>
  onDelete?: (id: string) => Promise<void>
  onClose: () => void
}

function pickFreshPreset(kind: 'bot' | 'room', allBots: PublicBotRecord[]): string {
  if (kind === 'room') return 'pod'
  const used = new Set(allBots.map(b => b.avatarPreset))
  return (AVATAR_PRESETS.find(p => p.id !== 'pod' && !used.has(p.id)) ?? AVATAR_PRESETS[0]!).id
}

function presetColor(id: string): string {
  return AVATAR_PRESETS.find(p => p.id === id)?.color ?? SWATCHES[0]!
}

export function BotEditorModal({
  initial,
  defaultKind = 'bot',
  allBots,
  models,
  defaultSelection,
  onSave,
  onDelete,
  onClose,
}: BotEditorModalProps) {
  const isEdit = Boolean(initial)
  const [kind, setKind] = useState<'bot' | 'room'>(initial?.kind ?? defaultKind)
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [mode, setMode] = useState<'chat' | 'agent'>(initial?.mode ?? 'chat')

  const initialPreset = initial
    ? (resolvePresetId(initial.avatarPreset, initial.id) ?? LETTER_PRESET)
    : pickFreshPreset(defaultKind, allBots)
  const [avatarPreset, setAvatarPreset] = useState(initialPreset)
  const [presetTouched, setPresetTouched] = useState(isEdit)
  const [avatarColor, setAvatarColor] = useState(initial?.avatarColor ?? presetColor(initialPreset))
  const [avatarEmoji, setAvatarEmoji] = useState(initial?.avatarEmoji ?? '')
  const [systemPrompt, setSystemPrompt] = useState(initial?.systemPrompt ?? '')
  const [cwd, setCwd] = useState(initial?.cwd ?? '')

  const [modelSource, setModelSource] = useState<'dsh' | 'custom'>(initial?.modelConfig.source ?? 'dsh')
  const initialRouteKey = initial?.modelConfig.provider && initial?.modelConfig.model
    ? `${initial.modelConfig.provider}::${initial.modelConfig.model}`
    : ''
  const [dshRouteKey, setDshRouteKey] = useState(initialRouteKey)
  const [customBaseUrl, setCustomBaseUrl] = useState(initial?.modelConfig.baseUrl ?? '')
  const [customModel, setCustomModel] = useState(initial?.modelConfig.model ?? '')
  const [customApiKeyEnv, setCustomApiKeyEnv] = useState(initial?.modelConfig.apiKeyEnv ?? '')
  const [customApiKey, setCustomApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [temperature, setTemperature] = useState(
    initial?.modelConfig.temperature !== undefined ? String(initial.modelConfig.temperature) : '',
  )
  const [maxTokens, setMaxTokens] = useState(
    initial?.modelConfig.maxTokens !== undefined ? String(initial.modelConfig.maxTokens) : '',
  )
  const [memberIds, setMemberIds] = useState<string[]>(initial?.memberIds ?? [])
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  const soloBots = allBots.filter(b => b.kind === 'bot' && b.id !== initial?.id)
  const letter = (avatarEmoji.trim() || name.trim().slice(0, 1) || 'A').toUpperCase()

  useEffect(() => {
    nameRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const switchKind = (next: 'bot' | 'room') => {
    setKind(next)
    // Follow the kind's natural default until the user picks a creature themselves.
    if (!presetTouched) {
      const p = pickFreshPreset(next, allBots)
      setAvatarPreset(p)
      setAvatarColor(presetColor(p))
    }
  }

  const choosePreset = (id: string) => {
    setAvatarPreset(id)
    setPresetTouched(true)
    if (id !== LETTER_PRESET) setAvatarColor(presetColor(id))
  }

  const toggleMember = (id: string) => {
    setMemberIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError('请输入名称。')
      nameRef.current?.focus()
      return
    }
    if (kind === 'bot' && modelSource === 'custom' && (!customBaseUrl.trim() || !customModel.trim())) {
      setError('自定义端点需要填写 Base URL 和 Model ID。')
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

      await onSave({
        ...(initial ? { id: initial.id } : {}),
        name: name.trim(),
        kind,
        mode: kind === 'room' ? 'chat' : mode,
        description: description.trim(),
        systemPrompt: kind === 'room' ? '' : systemPrompt.trim(),
        avatarColor,
        avatarEmoji: letter,
        avatarPreset,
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
          },
          cwd: mode === 'agent' ? cwd.trim() : '',
        } : {
          memberIds,
        }),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!initial || !onDelete) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    setError('')
    try {
      await onDelete(initial.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const kindWord = kind === 'room' ? '团队' : '智能体'
  const previewSub = description.trim()
    || (kind === 'room' ? `${memberIds.length} 名成员` : mode === 'agent' ? 'Agent · 可调用 DSH 工具' : 'Chat · 轻量流式对话')

  return (
    <div className="cete_backdrop" onMouseDown={onClose}>
      <form className="cete_modal" onMouseDown={e => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="cete_modal_head">
          <BotAvatar
            preset={avatarPreset}
            seed={initial?.id ?? 'new'}
            color={avatarColor}
            letter={letter}
            size={48}
            state={saving ? 'thinking' : 'idle'}
          />
          <div className="cete_modal_title_wrap">
            <div className="cete_modal_title">
              {name.trim() || (isEdit ? `编辑${kindWord}` : `新建${kindWord}`)}
            </div>
            <div className="cete_modal_sub">{previewSub}</div>
          </div>
          <button type="button" className="cete_icon_btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="cete_modal_body">
          {!isEdit ? (
            <div className="cete_segment" role="tablist">
              <button type="button" className="cete_segment_opt" data-active={kind === 'bot'} onClick={() => switchKind('bot')}>
                <Icon name="sparkle" size={13} /> 智能体
              </button>
              <button type="button" className="cete_segment_opt" data-active={kind === 'room'} onClick={() => switchKind('room')}>
                <Icon name="users" size={13} /> 团队
              </button>
            </div>
          ) : null}

          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">名称</span>
              <input
                ref={nameRef}
                className="cete_input"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={kind === 'room' ? '例如：架构评审室' : '例如：Moby'}
                maxLength={80}
              />
            </label>
            <label className="cete_field">
              <span className="cete_label">简介</span>
              <input
                className="cete_input"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="一句话说明专长或用途"
                maxLength={160}
              />
            </label>
          </div>

          <div className="cete_field">
            <span className="cete_label">形象</span>
            <div className="cete_av_grid">
              {AVATAR_PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  className="cete_av_pick"
                  data-active={avatarPreset === p.id}
                  onClick={() => choosePreset(p.id)}
                  title={p.name}
                >
                  <BotAvatar preset={p.id} seed={p.id} color={avatarPreset === p.id ? avatarColor : p.color} letter="" size={38} state={avatarPreset === p.id ? 'thinking' : 'idle'} />
                  <span>{p.name}</span>
                </button>
              ))}
              <button
                type="button"
                className="cete_av_pick"
                data-active={avatarPreset === LETTER_PRESET}
                onClick={() => choosePreset(LETTER_PRESET)}
                title="字母徽章"
              >
                <BotAvatar preset={LETTER_PRESET} seed="letter" color={avatarColor} letter={letter} size={38} />
                <span>字母</span>
              </button>
            </div>
          </div>

          <div className={avatarPreset === LETTER_PRESET ? 'cete_field_grid' : undefined}>
            <div className="cete_field">
              <span className="cete_label">底色</span>
              <div className="cete_swatch_row">
                {SWATCHES.map(hex => (
                  <button
                    key={hex}
                    type="button"
                    className="cete_swatch"
                    style={{ background: hex }}
                    data-active={avatarColor.toLowerCase() === hex.toLowerCase()}
                    onClick={() => setAvatarColor(hex)}
                    aria-label={hex}
                  />
                ))}
              </div>
            </div>
            {avatarPreset === LETTER_PRESET ? (
              <label className="cete_field">
                <span className="cete_label">徽章字符</span>
                <input
                  className="cete_input"
                  value={avatarEmoji}
                  onChange={e => setAvatarEmoji(e.target.value)}
                  placeholder="默认取名称首字"
                  maxLength={4}
                />
              </label>
            ) : null}
          </div>

          <div className="cete_divider" />

          {kind === 'room' ? (
            <div className="cete_field">
              <span className="cete_label">成员 · 已选 {memberIds.length}</span>
              {soloBots.length === 0 ? (
                <div className="cete_hint">请先创建至少一个智能体，再把它们拉进团队。</div>
              ) : (
                <div className="cete_member_list">
                  {soloBots.map(bot => {
                    const order = memberIds.indexOf(bot.id)
                    const on = order >= 0
                    return (
                      <button key={bot.id} type="button" className="cete_member_pick" data-active={on} onClick={() => toggleMember(bot.id)} title={on ? `第 ${order + 1} 位发言` : undefined}>
                        <BotAvatar preset={bot.avatarPreset} seed={bot.id} color={bot.avatarColor} letter={bot.avatarEmoji} size={26} animate={on} />
                        <span>{bot.name}</span>
                        <span className="cete_check">{on ? order + 1 : null}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="cete_hint">发言顺序与勾选顺序一致；在对话里用 @名字 可以单独点名。</div>
            </div>
          ) : (
            <>
              <div className="cete_field_grid">
                <div className="cete_field">
                  <span className="cete_label">执行模式</span>
                  <div className="cete_segment">
                    <button type="button" className="cete_segment_opt" data-active={mode === 'chat'} onClick={() => setMode('chat')}>Chat</button>
                    <button type="button" className="cete_segment_opt" data-active={mode === 'agent'} onClick={() => { setMode('agent'); setModelSource('dsh') }}>Agent</button>
                  </div>
                  <span className="cete_hint">{mode === 'agent' ? '使用 DSH 原生 Agent，可读写文件、执行工具。' : '轻量流式对话，不调用工具。'}</span>
                </div>
                <div className="cete_field">
                  <span className="cete_label">模型来源</span>
                  <div className="cete_segment">
                    <button type="button" className="cete_segment_opt" data-active={modelSource === 'dsh'} onClick={() => setModelSource('dsh')}>DSH 模型</button>
                    <button type="button" className="cete_segment_opt" data-active={modelSource === 'custom'} disabled={mode === 'agent'} onClick={() => setModelSource('custom')}>自定义端点</button>
                  </div>
                  <span className="cete_hint">{mode === 'agent' ? 'Agent 模式仅支持 DSH 已配置的模型。' : '可使用任意 OpenAI 兼容接口。'}</span>
                </div>
              </div>

              {modelSource === 'dsh' ? (
                <label className="cete_field">
                  <span className="cete_label">模型</span>
                  <select className="cete_input" value={dshRouteKey} onChange={e => setDshRouteKey(e.target.value)}>
                    <option value="">
                      跟随默认模型{defaultSelection ? `（${defaultSelection.provider}/${defaultSelection.model}）` : ''}
                    </option>
                    {models.map(m => (
                      <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                        {m.providerName} / {m.name}{m.available ? '' : '（未配置凭据）'}
                      </option>
                    ))}
                  </select>
                </label>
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
                      <span className="cete_label">API Key 环境变量（推荐）</span>
                      <input className="cete_input" value={customApiKeyEnv} onChange={e => setCustomApiKeyEnv(e.target.value)} placeholder="OPENAI_API_KEY" />
                    </label>
                    <label className="cete_field">
                      <span className="cete_label">或直接填写 Key{initial?.modelConfig.hasApiKey ? '（已保存，留空不变）' : ''}</span>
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
                      <span>清除已保存的本地 API Key</span>
                    </label>
                  ) : null}
                </>
              )}

              {mode === 'agent' ? (
                <label className="cete_field">
                  <span className="cete_label">工作目录</span>
                  <input className="cete_input" value={cwd} onChange={e => setCwd(e.target.value)} placeholder="留空使用 DSH 当前目录" />
                </label>
              ) : null}

              <label className="cete_field">
                <span className="cete_label">系统提示词</span>
                <textarea
                  className="cete_textarea"
                  value={systemPrompt}
                  onChange={e => setSystemPrompt(e.target.value)}
                  placeholder="定义它的角色、语气、约束与输出格式…"
                />
              </label>

              {mode === 'chat' ? (
                <details className="cete_details" open={Boolean(temperature || maxTokens)}>
                  <summary><Icon name="chevronRight" size={12} /> 高级参数</summary>
                  <div className="cete_details_body">
                    <div className="cete_field_grid">
                      <label className="cete_field">
                        <span className="cete_label">Temperature（0 – 2）</span>
                        <input className="cete_input" type="number" step="0.1" min="0" max="2" value={temperature} onChange={e => setTemperature(e.target.value)} placeholder="模型默认" />
                      </label>
                      <label className="cete_field">
                        <span className="cete_label">Max Tokens</span>
                        <input className="cete_input" type="number" min="64" step="64" value={maxTokens} onChange={e => setMaxTokens(e.target.value)} placeholder="模型默认" />
                      </label>
                    </div>
                  </div>
                </details>
              ) : null}
            </>
          )}

          {error ? <div className="cete_modal_error">{error}</div> : null}
        </div>

        <div className="cete_modal_foot">
          <div>
            {isEdit && onDelete ? (
              <button type="button" className="cete_btn cete_btn_danger" onClick={() => void handleDelete()} onBlur={() => setConfirmDelete(false)} disabled={saving}>
                <Icon name="trash" size={14} /> {confirmDelete ? '确认删除？' : '删除'}
              </button>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={onClose} disabled={saving}>取消</button>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving}>
              {saving ? '保存中…' : isEdit ? '保存' : `创建${kindWord}`}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
