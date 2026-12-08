import React, { useCallback, useEffect, useState } from 'react'
import type { CeteStatusSnapshot, ProjectRole, PublicBotRecord, SkillRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { ensureCeteStyles } from './styles.ts'

export interface ConfigPageForm {
  readonly state: {
    readonly status: string
    readonly value?: Record<string, unknown>
    readonly revision?: number
    readonly writable: boolean
  }
  readonly mutate: (
    ops: ReadonlyArray<{ op: 'set'; path: string[]; value: unknown } | { op: 'unset'; path: string[] }>,
    expectedRevision?: number,
  ) => Promise<boolean>
}

export interface ConfigPageProps {
  view?: 'summary' | 'page'
  form?: ConfigPageForm
  openWorkbench?: () => void
}

export function ConfigPage({ view = 'page', form, openWorkbench }: ConfigPageProps) {
  ensureCeteStyles()
  const [status, setStatus] = useState<CeteStatusSnapshot | null>(null)
  const [statusError, setStatusError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedNotice, setSavedNotice] = useState('')

  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [bots, setBots] = useState<PublicBotRecord[]>([])
  const [roleEdits, setRoleEdits] = useState<Record<string, { roles: ProjectRole[]; memEnabled: boolean; memContent: string; saving?: boolean; notice?: string }>>({})
  const [editingSkillId, setEditingSkillId] = useState<string>('')
  const [skillName, setSkillName] = useState('')
  const [skillDesc, setSkillDesc] = useState('')
  const [skillInstructions, setSkillInstructions] = useState('')
  const [skillSaving, setSkillSaving] = useState(false)
  const [skillError, setSkillError] = useState('')
  const [skillNotice, setSkillNotice] = useState('')

  const currentVal = form?.state.value ?? {}
  const [defaultProvider, setDefaultProvider] = useState(String(currentVal.defaultProvider ?? ''))
  const [defaultModel, setDefaultModel] = useState(String(currentVal.defaultModel ?? ''))
  const [defaultTimeoutSec, setDefaultTimeoutSec] = useState(String(currentVal.defaultTimeoutSec ?? 120))
  const [maxHistoryMessages, setMaxHistoryMessages] = useState(String(currentVal.maxHistoryMessages ?? 40))
  const [maxAttachmentMb, setMaxAttachmentMb] = useState(String(currentVal.maxAttachmentMb ?? 25))
  const [enableAgentMode, setEnableAgentMode] = useState(Boolean(currentVal.enableAgentMode ?? true))
  const [dataDir, setDataDir] = useState(String(currentVal.dataDir ?? ''))
  const [projectDefaultMaxQaReturns, setProjectDefaultMaxQaReturns] = useState(String(currentVal.projectDefaultMaxQaReturns ?? 2))
  const [projectDefaultMaxTotalStages, setProjectDefaultMaxTotalStages] = useState(String(currentVal.projectDefaultMaxTotalStages ?? 8))

  useEffect(() => {
    if (!form?.state.value) return
    const v = form.state.value
    setDefaultProvider(String(v.defaultProvider ?? ''))
    setDefaultModel(String(v.defaultModel ?? ''))
    setDefaultTimeoutSec(String(v.defaultTimeoutSec ?? 120))
    setMaxHistoryMessages(String(v.maxHistoryMessages ?? 40))
    setMaxAttachmentMb(String(v.maxAttachmentMb ?? 25))
    setEnableAgentMode(Boolean(v.enableAgentMode ?? true))
    setDataDir(String(v.dataDir ?? ''))
    setProjectDefaultMaxQaReturns(String(v.projectDefaultMaxQaReturns ?? 2))
    setProjectDefaultMaxTotalStages(String(v.projectDefaultMaxTotalStages ?? 8))
  }, [form?.state.revision])

  const loadStatus = useCallback(async () => {
    setStatusError('')
    try {
      const [s, skillList, botList] = await Promise.all([
        ceteApi.getStatus(),
        ceteApi.listSkills(),
        ceteApi.listBots(),
      ])
      setStatus(s)
      setSkills(skillList)
      const solo = botList.filter(b => b.kind === 'bot')
      setBots(solo)
      setRoleEdits((prev) => {
        const next: typeof prev = {}
        for (const b of solo) {
          next[b.id] = {
            roles: [...(b.projectRoles ?? [])],
            memEnabled: Boolean(b.roleMemory?.enabled),
            memContent: b.roleMemory?.content ?? '',
            notice: prev[b.id]?.notice,
          }
        }
        return next
      })
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  if (view === 'summary') {
    const handleSaveRoleMemory = async (bot: PublicBotRecord) => {
    const draft = roleEdits[bot.id]
    if (!draft) return
    setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, saving: true, notice: '' } }))
    try {
      await ceteApi.saveBot({
        id: bot.id,
        name: bot.name,
        kind: 'bot',
        projectRoles: draft.roles,
        roleMemory: {
          enabled: draft.memEnabled,
          content: draft.memContent.trim(),
        },
      })
      await loadStatus()
      setRoleEdits(prev => ({ ...prev, [bot.id]: { ...(prev[bot.id] ?? draft), saving: false, notice: '已保存' } }))
      setTimeout(() => {
        setRoleEdits(prev => prev[bot.id] ? { ...prev, [bot.id]: { ...prev[bot.id]!, notice: '' } } : prev)
      }, 2000)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, saving: false, notice: msg } }))
    }
  }

  return (
      <span>
        DSH 原生多 Bot 与团队房间工作台（独立本地存储，支持 Chat / Agent 双模式）。
      </span>
    )
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setSavedNotice('')
    try {
      const ok = await form.mutate([
        { op: 'set', path: ['defaultProvider'], value: defaultProvider.trim() },
        { op: 'set', path: ['defaultModel'], value: defaultModel.trim() },
        { op: 'set', path: ['defaultTimeoutSec'], value: Math.min(Math.max(Number(defaultTimeoutSec) || 120, 10), 600) },
        { op: 'set', path: ['maxHistoryMessages'], value: Math.min(Math.max(Number(maxHistoryMessages) || 40, 4), 200) },
        { op: 'set', path: ['maxAttachmentMb'], value: Math.min(Math.max(Number(maxAttachmentMb) || 25, 1), 100) },
        { op: 'set', path: ['enableAgentMode'], value: enableAgentMode },
        { op: 'set', path: ['dataDir'], value: dataDir.trim() },
        { op: 'set', path: ['projectDefaultMaxQaReturns'], value: Math.min(Math.max(Number(projectDefaultMaxQaReturns.trim() || '2'), 0), 10) },
        { op: 'set', path: ['projectDefaultMaxTotalStages'], value: Math.min(Math.max(Number(projectDefaultMaxTotalStages) || 8, 2), 20) },
      ], form.state.revision)
      if (ok) void loadStatus()
      setSavedNotice(ok ? '已保存并实时生效' : '保存被拒绝，已刷新最新配置')
      setTimeout(() => setSavedNotice(''), 2500)
    } finally {
      setSaving(false)
    }
  }

  const resetSkillForm = () => {
    setEditingSkillId('')
    setSkillName('')
    setSkillDesc('')
    setSkillInstructions('')
    setSkillError('')
  }

  const handleEditSkill = (skill: SkillRecord) => {
    setEditingSkillId(skill.id)
    setSkillName(skill.name)
    setSkillDesc(skill.description)
    setSkillInstructions(skill.instructions)
    setSkillError('')
    setSkillNotice('')
  }

  const handleSaveSkill = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!skillName.trim() || !skillInstructions.trim()) {
      setSkillError('技能名称和指令内容不能为空。')
      return
    }
    setSkillSaving(true)
    setSkillError('')
    setSkillNotice('')
    try {
      await ceteApi.saveSkill({
        ...(editingSkillId ? { id: editingSkillId } : {}),
        name: skillName.trim(),
        description: skillDesc.trim(),
        instructions: skillInstructions.trim(),
      })
      resetSkillForm()
      await loadStatus()
      setSkillNotice('已保存到共享技能库')
      setTimeout(() => setSkillNotice(''), 2500)
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : String(err))
    } finally {
      setSkillSaving(false)
    }
  }

  const handleDeleteSkill = async (skill: SkillRecord) => {
    if (!window.confirm(`删除技能「${skill.name}」？已分配该技能的 Bot 将自动解除绑定。`)) return
    setSkillError('')
    try {
      await ceteApi.deleteSkill(skill.id)
      if (editingSkillId === skill.id) resetSkillForm()
      await loadStatus()
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleSaveRoleMemory = async (bot: PublicBotRecord) => {
    const draft = roleEdits[bot.id]
    if (!draft) return
    setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, saving: true, notice: '' } }))
    try {
      await ceteApi.saveBot({
        id: bot.id,
        name: bot.name,
        kind: 'bot',
        projectRoles: draft.roles,
        roleMemory: {
          enabled: draft.memEnabled,
          content: draft.memContent.trim(),
        },
      })
      await loadStatus()
      setRoleEdits(prev => ({ ...prev, [bot.id]: { ...(prev[bot.id] ?? draft), saving: false, notice: '已保存' } }))
      setTimeout(() => {
        setRoleEdits(prev => prev[bot.id] ? { ...prev, [bot.id]: { ...prev[bot.id]!, notice: '' } } : prev)
      }, 2000)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, saving: false, notice: msg } }))
    }
  }

  return (
    <div className="cete_cfg_wrap">
      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>鲸集运行状态</div>
            <div className="cete_topbar_sub" style={{ marginTop: 2 }}>
              {status
                ? `${status.botsCount} 个 Bot · ${status.roomsCount} 个团队房间 · ${status.skillsCount} 个共享技能 · ${status.models.length} 个可用 DSH 模型`
                : (statusError || '正在读取状态…')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={() => void loadStatus()}>
              刷新诊断
            </button>
            {openWorkbench ? (
              <button type="button" className="cete_btn cete_btn_primary" onClick={openWorkbench}>
                打开鲸集工作台
              </button>
            ) : null}
          </div>
        </div>
        {status ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <span className="cete_badge" data-tone="model">
              默认模型：{status.defaultSelection ? `${status.defaultSelection.provider}/${status.defaultSelection.model}` : '未设置'}
            </span>
            <span className="cete_badge" data-tone={status.hasAgents ? 'agent' : undefined}>
              Agent 模式：{status.hasAgents ? '可用' : '不可用'}
            </span>
            <span className="cete_badge" data-tone={status.hasApproval ? 'agent' : undefined}>
              DSH 原生审批：{status.hasApproval ? '已接入' : '未挂载'}
            </span>
            <span className="cete_badge" data-tone={status.hasJobs ? 'agent' : undefined}>
              后台任务（ctx.jobs）：{status.hasJobs ? '可用' : '降级同步'}
            </span>
            <span className="cete_badge">数据目录：{status.dataDir}</span>
          </div>
        ) : null}
      </div>

      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>共享技能库（仅指令）</div>
            <div className="cete_topbar_sub" style={{ marginTop: 2 }}>
              在此维护可复用的指令型技能，在智能体编辑器中按角色勾选启用；技能不包含可执行代码，也不绕过 DSH 原生工具与审批。
            </div>
          </div>
          {editingSkillId ? (
            <button type="button" className="cete_btn" onClick={resetSkillForm}>
              取消编辑
            </button>
          ) : null}
        </div>

        {skills.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {skills.map(sk => (
              <div
                key={sk.id}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid var(--cete-line)',
                  background: editingSkillId === sk.id ? 'var(--cete-surface-2)' : 'transparent',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{sk.name}</div>
                  {sk.description ? (
                    <div className="cete_topbar_sub" style={{ marginTop: 2 }}>{sk.description}</div>
                  ) : null}
                  <div className="cete_hint" style={{ marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {sk.instructions.slice(0, 120)}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <button type="button" className="cete_btn" onClick={() => handleEditSkill(sk)}>编辑</button>
                  <button type="button" className="cete_btn cete_btn_danger" onClick={() => void handleDeleteSkill(sk)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="cete_hint">暂无共享技能。可在下方创建第一个指令型技能。</div>
        )}

        <form onSubmit={handleSaveSkill} style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">{editingSkillId ? '编辑技能名称' : '新建技能名称'}</span>
              <input
                className="cete_input"
                value={skillName}
                onChange={e => setSkillName(e.target.value)}
                placeholder="例如：安全评审清单"
                maxLength={80}
              />
            </label>
            <label className="cete_field">
              <span className="cete_label">简介（可选）</span>
              <input
                className="cete_input"
                value={skillDesc}
                onChange={e => setSkillDesc(e.target.value)}
                placeholder="一句话说明适用场景"
                maxLength={200}
              />
            </label>
          </div>
          <label className="cete_field">
            <span className="cete_label">技能指令（Markdown / 纯文本，仅指令）</span>
            <textarea
              className="cete_textarea"
              value={skillInstructions}
              onChange={e => setSkillInstructions(e.target.value)}
              placeholder="编写该技能的审阅步骤、输出模板或领域规范…"
            />
          </label>
          {skillError ? <div className="cete_modal_error">{skillError}</div> : null}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="cete_topbar_sub">{skillNotice}</span>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={skillSaving}>
              {skillSaving ? '保存中…' : editingSkillId ? '更新技能' : '添加技能'}
            </button>
          </div>
        </form>
      </div>

      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>项目角色能力与私有记忆（手动维护）</div>
            <div className="cete_topbar_sub" style={{ marginTop: 2 }}>
              显式勾选智能体的 RD / QA 能力并管理其私有指令记忆（默认关闭，不会跨角色共享或自动跨项目学习）。
            </div>
          </div>
        </div>
        {bots.length === 0 ? (
          <div className="cete_hint">暂无智能体。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {bots.map((bot) => {
              const draft = roleEdits[bot.id] ?? {
                roles: [...(bot.projectRoles ?? [])],
                memEnabled: Boolean(bot.roleMemory?.enabled),
                memContent: bot.roleMemory?.content ?? '',
              }
              const toggleRole = (role: ProjectRole) => {
                const nextRoles = draft.roles.includes(role)
                  ? draft.roles.filter(r => r !== role)
                  : [...draft.roles, role]
                setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, roles: nextRoles } }))
              }
              return (
                <div
                  key={bot.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--cete-line)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>{bot.name}</strong>
                      <span className="cete_chip" data-tone={bot.mode === 'agent' ? 'agent' : undefined}>
                        {bot.mode === 'agent' ? 'Agent' : 'Chat'}
                      </span>
                      {bot.mode !== 'agent' || bot.modelConfig.source !== 'dsh' ? (
                        <span className="cete_hint">需 Agent + DSH 模型才可参与项目执行</span>
                      ) : null}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <label className="cete_member_row" style={{ gap: 4 }}>
                        <input type="checkbox" checked={draft.roles.includes('rd')} onChange={() => toggleRole('rd')} />
                        <span>RD</span>
                      </label>
                      <label className="cete_member_row" style={{ gap: 4 }}>
                        <input type="checkbox" checked={draft.roles.includes('qa')} onChange={() => toggleRole('qa')} />
                        <span>QA</span>
                      </label>
                      <label className="cete_member_row" style={{ gap: 4 }}>
                        <input
                          type="checkbox"
                          checked={draft.memEnabled}
                          onChange={e => setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, memEnabled: e.target.checked } }))}
                        />
                        <span>启用私有记忆</span>
                      </label>
                    </div>
                  </div>
                  <textarea
                    className="cete_textarea"
                    style={{ minHeight: 54 }}
                    value={draft.memContent}
                    onChange={e => setRoleEdits(prev => ({ ...prev, [bot.id]: { ...draft, memContent: e.target.value } }))}
                    placeholder={`${bot.name} 的手动私有指令记忆（仅在启用开关打开时注入）…`}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="cete_topbar_sub">{draft.notice || ''}</span>
                    <button
                      type="button"
                      className="cete_btn"
                      disabled={Boolean(draft.saving)}
                      onClick={() => void handleSaveRoleMemory(bot)}
                    >
                      {draft.saving ? '保存中…' : '保存角色配置'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {form ? (
        <form className="cete_cfg_card" onSubmit={handleSave}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>插件默认参数（实时热更新）</div>
          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">默认 DSH Provider（留空跟随全局）</span>
              <input className="cete_input" value={defaultProvider} onChange={e => setDefaultProvider(e.target.value)} placeholder="留空自动继承" />
            </label>
            <label className="cete_field">
              <span className="cete_label">默认 Model ID（留空跟随全局）</span>
              <input className="cete_input" value={defaultModel} onChange={e => setDefaultModel(e.target.value)} placeholder="留空自动继承" />
            </label>
          </div>

          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">单轮超时（秒，10~600）</span>
              <input className="cete_input" type="number" min={10} max={600} value={defaultTimeoutSec} onChange={e => setDefaultTimeoutSec(e.target.value)} />
            </label>
            <label className="cete_field">
              <span className="cete_label">上下文历史条数上限（4~200）</span>
              <input className="cete_input" type="number" min={4} max={200} value={maxHistoryMessages} onChange={e => setMaxHistoryMessages(e.target.value)} />
            </label>
          </div>

          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">单文件附件上限（MiB，1~100）</span>
              <input className="cete_input" type="number" min={1} max={100} value={maxAttachmentMb} onChange={e => setMaxAttachmentMb(e.target.value)} />
            </label>
            <label className="cete_field">
              <span className="cete_label">自定义存储目录（留空为 $DSH_HOME/cete）</span>
              <input className="cete_input" value={dataDir} onChange={e => setDataDir(e.target.value)} placeholder="~/.dsh/cete" />
            </label>
          </div>

          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">项目默认最大 QA 退回次数（0~10）</span>
              <input className="cete_input" type="number" min={0} max={10} value={projectDefaultMaxQaReturns} onChange={e => setProjectDefaultMaxQaReturns(e.target.value)} />
            </label>
            <label className="cete_field">
              <span className="cete_label">项目默认最大总阶段数（2~20）</span>
              <input className="cete_input" type="number" min={2} max={20} value={projectDefaultMaxTotalStages} onChange={e => setProjectDefaultMaxTotalStages(e.target.value)} />
            </label>
          </div>

          <label className="cete_member_row">
            <input type="checkbox" checked={enableAgentMode} onChange={e => setEnableAgentMode(e.target.checked)} />
            <span>允许 Bot 以 DSH 原生 Agent 模式运行（调用宿主工具）</span>
          </label>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <span className="cete_topbar_sub">{savedNotice || (form.state.writable ? '' : '当前配置不可写')}</span>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving || !form.state.writable}>
              {saving ? '保存中…' : '保存配置'}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
