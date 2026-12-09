import { PROJECT_TEMPLATES } from '../shared/templates.ts'
import { ProjectUsage, SaveProjectSkill, VersionChanges } from './ProjectEvidence.tsx'
import React, { useEffect, useMemo, useState } from 'react'
import type { ProjectRecord, ProjectStageRecord, PublicBotRecord, ToolStep } from '../shared/types.ts'
import { ceteApi, type ProjectCreatePayload, type ProjectUpdatePayload } from './api.ts'
import { copyText, DivingIndicator, formatDuration, ThinkingBlock, ToolSteps } from './chatParts.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { Icon } from './icons.tsx'
import { SafeMarkdown } from './markdown.tsx'

export function projectStatusMeta(status: ProjectRecord['status']): { label: string; tone?: string } {
  switch (status) {
    case 'queued': return { label: '排队中', tone: 'model' }
    case 'running': return { label: '执行中', tone: 'agent' }
    case 'completed': return { label: '已通过', tone: 'agent' }
    case 'paused': return { label: '已暂停', tone: 'room' }
    case 'interrupted': return { label: '已中断', tone: 'room' }
    case 'stopped': return { label: '已停止' }
    case 'failed': return { label: '失败' }
  }
}

function stageLabel(stage: ProjectStageRecord['stage']): string {
  switch (stage) {
    case 'rd_implement': return 'RD 实现'
    case 'qa_review': return 'QA 独立验收'
    case 'rd_fix': return 'RD 修复'
  }
}

function stageStatusLabel(status: ProjectStageRecord['status']): string {
  switch (status) {
    case 'running': return '执行中'
    case 'passed': return '通过'
    case 'returned': return 'QA 退回'
    case 'failed': return '校验失败'
    case 'interrupted': return '已中断'
    case 'aborted': return '已中止'
  }
}

function splitPaths(input: string): string[] {
  return input.split(/\r?\n/).map(path => path.trim()).filter(Boolean)
}

export interface ProjectCreateModalProps {
  bots: PublicBotRecord[]
  defaultMaxQaReturns?: number
  defaultMaxTotalStages?: number
  onClose: () => void
  onCreate: (payload: ProjectCreatePayload) => Promise<void>
  onBotsChanged?: () => void
}

export function ProjectCreateModal({ bots, defaultMaxQaReturns = 2, defaultMaxTotalStages = 8, onClose, onCreate, onBotsChanged }: ProjectCreateModalProps) {
  const [name, setName] = useState('')
  const [goal, setGoal] = useState('')
  const [acceptance, setAcceptance] = useState('')
  const [plan, setPlan] = useState('')
  const [exclusions, setExclusions] = useState('')
  const [teamRoomId, setTeamRoomId] = useState('')
  const [projectMemory, setProjectMemory] = useState('')
  const [useRoleMemory, setUseRoleMemory] = useState(true)
  const [suggestMemory, setSuggestMemory] = useState(false)
  const [maxQaReturns, setMaxQaReturns] = useState(String(defaultMaxQaReturns))
  const [maxTotalStages, setMaxTotalStages] = useState(String(defaultMaxTotalStages))
  const [saving, setSaving] = useState(false)
  const [creatingPair, setCreatingPair] = useState(false)
  const [error, setError] = useState('')

  const handleQuickCreateRdQa = async () => {
    setCreatingPair(true)
    setError('')
    try {
      const suffix = Date.now().toString(36).slice(-4)
      await ceteApi.saveTeamDraft({
        name: '',
        description: '',
        roles: [
          {
            name: `研发鱼-${suffix}`,
            description: '负责在项目工作目录中编写实现与修复问题',
            mode: 'agent',
            systemPrompt: '你是项目研发工程师，负责在托管工作目录中落地高质量实现并根据 QA 反馈修复问题。',
            projectRoles: ['rd'],
          },
          {
            name: `验收鱼-${suffix}`,
            description: '负责独立核验项目产物并输出结构化验收结论',
            mode: 'agent',
            systemPrompt: '你是独立 QA 验收官，严禁修改工作区文件，请逐条核验验收标准并输出结构化 JSON 结论。',
            projectRoles: ['qa'],
          },
        ],
      })
      onBotsChanged?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreatingPair(false)
    }
  }

  const rooms = useMemo(() => bots.filter(b => b.kind === 'room'), [bots])

  const eligibility = useMemo(() => {
    const solo = bots.filter(b => b.kind === 'bot')
    const pool = teamRoomId
      ? (() => {
          const room = rooms.find(r => r.id === teamRoomId)
          const set = new Set(room?.memberIds ?? [])
          return solo.filter(b => set.has(b.id))
        })()
      : solo
    const rd = pool.filter(b => b.mode === 'agent' && b.modelConfig.source === 'dsh' && (b.projectRoles ?? []).includes('rd'))
    const qa = pool.filter(b => b.mode === 'agent' && b.modelConfig.source === 'dsh' && (b.projectRoles ?? []).includes('qa'))
    const hasDistinctPair = rd.some(r => qa.some(q => q.id !== r.id))
    return { rd, qa, hasDistinctPair }
  }, [bots, rooms, teamRoomId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !goal.trim()) {
      setError('项目名称和目标不能为空。')
      return
    }
    const effectiveAcceptance = acceptance.trim() || `完成「${name.trim()}」的目标要求，并通过独立复核检查。`
    setSaving(true)
    setError('')
    try {
      await onCreate({
        name: name.trim(),
        goal: goal.trim(),
        acceptance: effectiveAcceptance,
        useRoleMemory,
        suggestMemory,
        plan: plan.trim(),
        excludedPaths: splitPaths(exclusions),
        ...(teamRoomId ? { teamRoomId } : {}),
        projectMemory: projectMemory.trim(),
        maxQaReturns: Math.min(Math.max(Number(maxQaReturns) || 0, 0), 10),
        maxTotalStages: Math.min(Math.max(Number(maxTotalStages) || 8, 2), 20),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cete_backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="cete_modal" onSubmit={handleSubmit}>
        <div className="cete_modal_head">
          <div className="cete_modal_title">新建本地项目</div>
          <button type="button" className="cete_icon_btn" onClick={onClose} title="关闭">
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="cete_modal_body">
          <div className="cete_workspace_actions" aria-label="项目模板">
            {PROJECT_TEMPLATES.map(template => (
              <button className="cete_btn" key={template.name} type="button" onClick={() => {
                setName(template.name)
                setGoal(template.goal)
                setAcceptance(template.acceptance)
                setPlan(template.plan)
              }}>{template.name}模板</button>
            ))}
          </div>

          <label className="cete_field">
            <span className="cete_label">项目名称</span>
            <input
              className="cete_input"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="例如：CLI 参数解析器实现"
              maxLength={100}
              autoFocus
            />
          </label>

          <label className="cete_field">
            <span className="cete_label">目标（Goal）</span>
            <textarea
              className="cete_textarea"
              value={goal}
              onChange={e => setGoal(e.target.value)}
              placeholder="用一两句话描述要交付的功能或产物…"
            />
          </label>

          <div className="cete_field_grid">
            <label className="cete_field">
              <span className="cete_label">负责团队（可选）</span>
              <select
                className="cete_input"
                value={teamRoomId}
                onChange={e => setTeamRoomId(e.target.value)}
              >
                <option value="">全部符合能力的智能体</option>
                {rooms.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
            <div className="cete_field">
              <span className="cete_label">当前候选匹配</span>
              <div className="cete_hint" style={{ paddingTop: 6 }}>
                RD: {eligibility.rd.length > 0 ? eligibility.rd.map(b => b.name).join(', ') : '无'} ·
                QA: {eligibility.qa.length > 0 ? eligibility.qa.map(b => b.name).join(', ') : '无'}
                {!eligibility.hasDistinctPair ? (
                  <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span>需至少两名不同 Agent 分别具备 RD 与 QA 能力，否则创建后自动暂停。</span>
                    {!teamRoomId ? (
                      <button type="button" className="cete_btn" disabled={creatingPair || saving} onClick={() => void handleQuickCreateRdQa()}>
                        {creatingPair ? '创建中…' : '一键创建默认 RD + QA 角色'}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <details className="cete_details">
            <summary><Icon name="chevronRight" size={12} /> 高级交付与验收选项（可选）</summary>
            <div className="cete_details_body">
              <label className="cete_field">
                <span className="cete_label">验收标准（Acceptance Criteria，留空自动生成默认标准）</span>
                <textarea
                  className="cete_textarea"
                  value={acceptance}
                  onChange={e => setAcceptance(e.target.value)}
                  placeholder="可选：列出可验证的验收条件，供独立 QA 逐条核验并输出证据…"
                />
              </label>

              <label className="cete_field">
                <span className="cete_label">执行计划（Plan，可选）</span>
                <textarea
                  className="cete_textarea"
                  style={{ minHeight: 54 }}
                  value={plan}
                  onChange={e => setPlan(e.target.value)}
                  placeholder="可选：拆分步骤或约束建议…"
                />
              </label>

              <label className="cete_field">
                <span className="cete_label">验收范围排除路径（每行一个相对路径）</span>
                <textarea className="cete_textarea" style={{ minHeight: 54 }} placeholder={'node_modules\ndist'} value={exclusions} onChange={event => setExclusions(event.target.value)} />
              </label>

              <div className="cete_field_grid">
                <label className="cete_field">
                  <span className="cete_label">最大 QA 退回次数（0~10）</span>
                  <input className="cete_input" type="number" min={0} max={10} value={maxQaReturns} onChange={e => setMaxQaReturns(e.target.value)} />
                </label>
                <label className="cete_field">
                  <span className="cete_label">最大总执行阶段数（2~20）</span>
                  <input className="cete_input" type="number" min={2} max={20} value={maxTotalStages} onChange={e => setMaxTotalStages(e.target.value)} />
                </label>
              </div>

              <label className="cete_field">
                <span className="cete_label">项目备忘 / 记忆（可选，仅作用于本项目）</span>
                <textarea
                  className="cete_textarea"
                  style={{ minHeight: 54 }}
                  value={projectMemory}
                  onChange={e => setProjectMemory(e.target.value)}
                  placeholder="手动记录本项目的上下文约束，不会跨项目传播…"
                />
              </label>
              <label className="cete_member_row">
                <input type="checkbox" checked={useRoleMemory} onChange={e => setUseRoleMemory(e.target.checked)} />
                <span>允许角色使用自己已启用的记忆</span>
              </label>
              <label className="cete_member_row">
                <input type="checkbox" checked={suggestMemory} onChange={e => setSuggestMemory(e.target.checked)} />
                <span>让 QA 在通过验收后起草项目记忆，由我审核</span>
              </label>
            </div>
          </details>

          {error ? <div className="cete_modal_error">{error}</div> : null}
        </div>

        <div className="cete_modal_foot">
          <span className="cete_hint">将在鲸集托管的独立工作目录中执行 RD → QA → 修复闭环。</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={onClose} disabled={saving}>取消</button>
            <button type="submit" className="cete_btn cete_btn_primary" disabled={saving}>
              {saving ? '创建中…' : '创建并入队'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}

export interface ProjectPanelProps {
  project: ProjectRecord
  onUpdated: (project: ProjectRecord) => void
  onDeleted: (projectId: string) => void
  onRefresh: (projectId: string) => Promise<void>
}

export function ProjectPanel({ project, onUpdated, onDeleted, onRefresh }: ProjectPanelProps) {
  const [memoryDraft, setMemoryDraft] = useState(project.projectMemory)
  const [useRoleMemory, setUseRoleMemory] = useState(project.useRoleMemory !== false)
  const [suggestMemory, setSuggestMemory] = useState(project.suggestMemory === true)
  const [maxQaDraft, setMaxQaDraft] = useState(String(project.maxQaReturns))
  const [maxTotalDraft, setMaxTotalDraft] = useState(String(project.maxTotalStages))
  const [savingMeta, setSavingMeta] = useState(false)
  const [metaNotice, setMetaNotice] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [liveStream, setLiveStream] = useState<{ stageId: string; reasoning: string; text: string; steps: ToolStep[] } | null>(null)

  useEffect(() => {
    if (project.status !== 'running' && project.status !== 'queued') {
      setLiveStream(null)
      return
    }
    const ctrl = new AbortController()
    void ceteApi.streamProject(
      project.id,
      (ev) => {
        if (ev.type === 'project-update') {
          onUpdated(ev.project)
          if (ev.project.status !== 'running') setLiveStream(null)
        } else if (ev.type === 'stage-reasoning-delta') {
          setLiveStream(prev => prev && prev.stageId === ev.stageId
            ? { ...prev, reasoning: prev.reasoning + ev.delta }
            : { stageId: ev.stageId, reasoning: ev.delta, text: '', steps: [] })
        } else if (ev.type === 'stage-text-delta') {
          setLiveStream(prev => prev && prev.stageId === ev.stageId
            ? { ...prev, text: prev.text + ev.delta }
            : { stageId: ev.stageId, reasoning: '', text: ev.delta, steps: [] })
        } else if (ev.type === 'stage-tool-call') {
          setLiveStream(prev => prev && prev.stageId === ev.stageId
            ? { ...prev, steps: [...prev.steps, ev.step] }
            : { stageId: ev.stageId, reasoning: '', text: '', steps: [ev.step] })
        } else if (ev.type === 'stage-tool-result') {
          setLiveStream(prev => prev && prev.stageId === ev.stageId
            ? { ...prev, steps: prev.steps.map(s => s.callId === ev.step.callId ? ev.step : s) }
            : { stageId: ev.stageId, reasoning: '', text: '', steps: [ev.step] })
        }
      },
      ctrl.signal,
    ).catch(() => {})
    return () => ctrl.abort()
  }, [project.id, project.status, onUpdated])

  useEffect(() => {
    setMemoryDraft(project.projectMemory)
    setUseRoleMemory(project.useRoleMemory !== false)
    setSuggestMemory(project.suggestMemory === true)
    setMaxQaDraft(String(project.maxQaReturns))
    setMaxTotalDraft(String(project.maxTotalStages))
  }, [project.id, project.projectMemory, project.useRoleMemory, project.suggestMemory, project.maxQaReturns, project.maxTotalStages])

  const meta = projectStatusMeta(project.status)
  const canPause = project.status === 'queued' || project.status === 'running'
  const canResume = project.status === 'paused' || project.status === 'interrupted' || project.status === 'stopped' || project.status === 'failed'
  const canStop = project.status !== 'completed' && project.status !== 'stopped'

  const runAction = async (action: 'pause' | 'resume' | 'stop') => {
    setActionBusy(true)
    setActionError('')
    try {
      const updated = await ceteApi.projectAction(project.id, action)
      onUpdated(updated)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionBusy(false)
    }
  }

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingMeta(true)
    setMetaNotice('')
    setActionError('')
    try {
      const payload: ProjectUpdatePayload = {
        id: project.id,
        projectMemory: memoryDraft.trim(),
        useRoleMemory,
        suggestMemory,
        maxQaReturns: Math.min(Math.max(Number(maxQaDraft) || 0, 0), 10),
        maxTotalStages: Math.min(Math.max(Number(maxTotalDraft) || 8, 2), 20),
        ...(!project.deliverableRevisionHash && project.status !== 'running' ? { excludedPaths: splitPaths(exclusions) } : {}),
      }
      const updated = await ceteApi.updateProject(payload)
      onUpdated(updated)
      setMetaNotice('已保存项目备忘与限制')
      setTimeout(() => setMetaNotice(''), 2500)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingMeta(false)
    }
  }

  const confirmDelete = async () => {
    setActionBusy(true)
    setActionError('')
    try {
      await ceteApi.deleteProject(project.id)
      setDeleteConfirmOpen(false)
      onDeleted(project.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionBusy(false)
    }
  }

  const deliverable = project.deliverableRevisionHash
    ? project.timeline.findLast(stage => stage.role === 'rd' && stage.workspaceAfterHash === project.deliverableRevisionHash)
    : undefined
  const [workspaceCopyMessage, setWorkspaceCopyMessage] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [exclusions, setExclusions] = useState((project.excludedPaths ?? []).join('\n'))
  const criteria = project.acceptance.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const confirmDelivery = async () => {
    if (!project.deliverableRevisionHash) return
    setConfirming(true)
    setActionError('')
    try {
      onUpdated(await ceteApi.confirmProject(project.id, project.deliverableRevisionHash))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally { setConfirming(false) }
  }
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {project.status === 'running' ? (
        <section className="cete_cfg_card cete_live_stage" aria-label="实时阶段输出">
          <div className="cete_cfg_head">
            <strong>实时执行流 · {project.activeAttempt ? `${stageLabel(project.activeAttempt.stage)}（${project.activeAttempt.botName}）` : '运行中'}</strong>
            <span className="cete_chip" data-tone="agent">实时 SSE</span>
          </div>
          {liveStream ? (
            <div className="cete_turn_body">
              {liveStream.reasoning ? <ThinkingBlock text={liveStream.reasoning} live={!liveStream.text} /> : null}
              {liveStream.steps.length > 0 ? <ToolSteps steps={liveStream.steps} live /> : null}
              {liveStream.text ? <SafeMarkdown text={liveStream.text} /> : !liveStream.reasoning && liveStream.steps.length === 0 ? <DivingIndicator label="阶段执行中…" /> : null}
            </div>
          ) : (
            <DivingIndicator label="正在连接阶段实时流…" />
          )}
        </section>
      ) : null}

      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>{project.name}</span>
              <span className="cete_chip" data-tone={meta.tone}>{meta.label}</span>
              <span className="cete_badge">下一阶段：{stageLabel(project.nextStage)}</span>
            </div>
            <div className="cete_topbar_sub" style={{ marginTop: 4 }}>
              托管目录：{project.workspaceDir}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
            {canPause ? (
              <button type="button" className="cete_btn" disabled={actionBusy} onClick={() => void runAction('pause')}>
                暂停
              </button>
            ) : null}
            {canResume ? (
              <button type="button" className="cete_btn cete_btn_primary" disabled={actionBusy} onClick={() => void runAction('resume')}>
                {project.status === 'interrupted' ? '确认恢复执行' : '继续执行'}
              </button>
            ) : null}
            {canStop ? (
              <button type="button" className="cete_btn" disabled={actionBusy} onClick={() => void runAction('stop')}>
                停止
              </button>
            ) : null}
            <button type="button" className="cete_btn" disabled={actionBusy} onClick={() => void onRefresh(project.id)}>
              <Icon name="refresh" size={13} /> 刷新
            </button>
            <button type="button" className="cete_btn cete_btn_danger" disabled={actionBusy} onClick={() => setDeleteConfirmOpen(true)}>
              移除记录
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span className="cete_badge" data-tone="agent">RD：{project.rdBotName || '未分配'}</span>
          <span className="cete_badge" data-tone="model">QA：{project.qaBotName || '未分配'}</span>
          <span className="cete_badge">QA 退回：{project.qaReturnCount} / {project.maxQaReturns}</span>
          <span className="cete_badge">已执行阶段：{project.totalStagesExecuted} / {project.maxTotalStages}</span>
          {project.deliverableRevisionHash ? (
            <span className="cete_badge" title={project.deliverableRevisionHash}>
              当前交付版本：{project.deliverableRevisionHash.slice(0, 12)}
            </span>
          ) : null}
          {project.waitingForBotId ? (
            <span className="cete_badge" data-tone="room">等待角色空闲：{project.waitingForBotId}</span>
          ) : null}
        </div>

        {project.pauseMessage ? (
          <div className="cete_banner" style={{ margin: 0 }}>
            <span>
              <strong>{project.pauseReason === 'approval_required' ? '宿主审批阻止了当前阶段：' : project.pauseReason ? `[${project.pauseReason}] ` : ''}</strong>
              {project.pauseMessage}
              {project.pauseReason === 'approval_required' ? ' 请在 DSH 宿主放行对应命令/路径权限后点击继续执行。' : ''}
            </span>
            {project.pauseReason === 'approval_required' && canResume ? (
              <button type="button" className="cete_btn cete_btn_primary" disabled={actionBusy} onClick={() => void runAction('resume')}>
                已处理审批，继续执行
              </button>
            ) : null}
          </div>
        ) : null}
        {actionError ? <div className="cete_modal_error">{actionError}</div> : null}

        <div className="cete_field_grid" style={{ marginTop: 4 }}>
          <div className="cete_field">
            <span className="cete_label">项目目标（Goal）</span>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{project.goal}</div>
          </div>
          <div className="cete_field">
            <span className="cete_label">验收标准（Acceptance）</span>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{project.acceptance}</div>
          </div>
        </div>

        {project.plan ? (
          <div className="cete_field">
            <span className="cete_label">执行计划（Plan）</span>
            <div style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{project.plan}</div>
          </div>
        ) : null}
      </div>

      {deliverable?.deliverableFiles ? (
        <section className="cete_cfg_card" aria-label="项目交付">
          <div className="cete_cfg_head">
            <strong>交付文件 · {Object.keys(deliverable.fileDigests ?? {}).length || deliverable.deliverableFiles.length} 项</strong>
            <button type="button" className="cete_btn" onClick={async () => {
              const copied = await copyText(project.workspaceDir)
              setWorkspaceCopyMessage(copied ? '已复制工作目录' : '复制失败，可选择上方的目录路径')
            }}>复制工作目录</button>
          </div>
          <div className="cete_hint" role="status">{workspaceCopyMessage}</div>
          <details>
            <summary>查看版本 {deliverable.workspaceAfterHash?.slice(0, 12)} 的文件</summary>
            <ul>
              {(deliverable.fileDigests ? Object.keys(deliverable.fileDigests) : deliverable.deliverableFiles).map(file => <li key={file}><code>{file}</code></li>)}
            </ul>
          </details>
          <VersionChanges project={project} />
          {project.status === 'completed' ? (
            project.confirmedRevision?.hash === project.deliverableRevisionHash
              ? <p className="cete_hint">已人工确认 · {new Date(project.confirmedRevision!.atMs).toLocaleString()}</p>
              : <button className="cete_btn" disabled={confirming} onClick={() => void confirmDelivery()}>人工确认此版本</button>
          ) : null}
          <div className="cete_hint">验收检查托管目录快照，最多 2,000 个文件、单文件 4 MiB、总计 32 MiB。存在符号链接或超限时暂停验收。</div>
        </section>
      ) : null}

      <ProjectUsage project={project} />
      {project.status === 'completed' ? <SaveProjectSkill project={project} /> : null}
      <form className="cete_cfg_card" onSubmit={handleSaveMeta}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>项目记忆与限制（仅作用于本项目）</div>
        <label className="cete_field">
          <span className="cete_label">项目备忘（Project Notes，手动维护，不跨项目传播）</span>
          <textarea
            className="cete_textarea"
            style={{ minHeight: 68 }}
            value={memoryDraft}
            onChange={e => setMemoryDraft(e.target.value)}
            placeholder="填写项目专属约束、接口约定或人工补充说明…"
          />
        </label>
        <label className="cete_member_row">
          <input type="checkbox" checked={useRoleMemory} onChange={e => setUseRoleMemory(e.target.checked)} />
          <span>允许角色使用自己已启用的记忆</span>
        </label>
        <label className="cete_member_row">
          <input type="checkbox" checked={suggestMemory} onChange={e => setSuggestMemory(e.target.checked)} />
          <span>让 QA 在通过验收后起草项目记忆，由我审核</span>
        </label>
        <div className="cete_field_grid">
          <label className="cete_field">
            <span className="cete_label">最大 QA 退回次数（0~10）</span>
            <input className="cete_input" type="number" min={0} max={10} value={maxQaDraft} onChange={e => setMaxQaDraft(e.target.value)} />
          </label>
          <label className="cete_field">
            <span className="cete_label">最大总执行阶段数（2~20）</span>
            <input className="cete_input" type="number" min={2} max={20} value={maxTotalDraft} onChange={e => setMaxTotalDraft(e.target.value)} />
          </label>
        </div>
        <label className="cete_field">
          <span className="cete_label">验收范围排除路径（每行一个相对路径）</span>
          <textarea className="cete_textarea" readOnly={!!project.deliverableRevisionHash || project.status === 'running'} value={exclusions} onChange={event => setExclusions(event.target.value)} />
        </label>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="cete_topbar_sub">{metaNotice}</span>
          <button type="submit" className="cete_btn cete_btn_primary" disabled={savingMeta}>
            {savingMeta ? '保存中…' : '保存项目设置'}
          </button>
        </div>
      </form>

      {project.status === 'running' ? (
        <section className="cete_cfg_card cete_live_stage" aria-label="实时阶段输出">
          <div className="cete_cfg_head">
            <strong>实时执行流 · {project.activeAttempt ? `${stageLabel(project.activeAttempt.stage)}（${project.activeAttempt.botName}）` : '运行中'}</strong>
            <span className="cete_chip" data-tone="agent">实时 SSE</span>
          </div>
          {liveStream ? (
            <div className="cete_turn_body">
              {liveStream.reasoning ? <ThinkingBlock text={liveStream.reasoning} live={!liveStream.text} /> : null}
              {liveStream.steps.length > 0 ? <ToolSteps steps={liveStream.steps} live /> : null}
              {liveStream.text ? <SafeMarkdown text={liveStream.text} /> : !liveStream.reasoning && liveStream.steps.length === 0 ? <DivingIndicator label="阶段执行中…" /> : null}
            </div>
          ) : (
            <DivingIndicator label="正在连接阶段实时流…" />
          )}
        </section>
      ) : null}

      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div style={{ fontWeight: 600, fontSize: 14 }}>阶段时间线与验收证据（{project.timeline.length}）</div>
        </div>
        {project.timeline.length === 0 ? (
          <div className="cete_hint">尚无阶段执行记录。</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {project.timeline.map((st) => {
              const duration = st.endedAtMs ? formatDuration(st.endedAtMs - st.startedAtMs) : '进行中'
              return (
                <div
                  key={st.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--cete-line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>#{st.attempt} {stageLabel(st.stage)}</strong>
                      <span className="cete_chip" data-tone={st.role === 'qa' ? 'model' : 'agent'}>
                        {st.role.toUpperCase()} · {st.botName}
                      </span>
                      <span className="cete_chip" data-tone={st.status === 'passed' ? 'agent' : st.status === 'returned' ? 'room' : undefined}>
                        {stageStatusLabel(st.status)}
                      </span>
                    </div>
                    <span className="cete_hint">{duration}{st.modelUsed ? ` · ${st.modelUsed}` : ''}</span>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <span className="cete_badge" title={st.workspaceBeforeHash}>
                      前快照：{st.workspaceBeforeHash.slice(0, 10)}
                    </span>
                    {st.workspaceAfterHash ? (
                      <span className="cete_badge" title={st.workspaceAfterHash}>
                        后快照：{st.workspaceAfterHash.slice(0, 10)}
                      </span>
                    ) : null}
                    {st.deliverableFiles ? (
                      <span className="cete_badge">交付文件数：{st.deliverableFiles.length}</span>
                    ) : null}
                    {st.verdict ? (
                      <span className="cete_badge" data-tone={st.verdict.verdict === 'pass' ? 'agent' : 'room'}>
                        模型审查：{st.verdict.verdict.toUpperCase()}（校验版本 {st.verdict.reviewedRevision.slice(0, 10)}）
                      </span>
                    ) : null}
                  </div>

                  {st.jobId || st.usage ? (
                    <div className="cete_hint">
                      {st.jobId ? <>宿主作业 <code>{st.jobId}</code>{st.jobStatus ? ` · ${st.jobStatus}` : ''} </> : null}
                      {st.usage ? <>输入 {st.usage.inputTokens ?? '—'} · 输出 {st.usage.outputTokens ?? '—'} token</> : null}
                    </div>
                  ) : null}
                  {st.verdict && !st.verdict.checks?.length ? (
                    <div className="cete_hint">此轮 QA 尚未提供逐项检查依据。</div>
                  ) : null}
                  {st.verdict?.checks?.length ? (
                    <ol className="cete_qa_checks">
                      {st.verdict.checks.map(check => (
                        <li key={check.criterion}>
                          <strong>{criteria[check.criterion - 1] ?? `验收条件 ${check.criterion}`}</strong>
                          <div>{({ pass: '通过', fail: '失败', unverified: '未验证' })[check.outcome]} · {check.evidence}</div>
                        </li>
                      ))}
                    </ol>
                  ) : null}

                  {st.summary ? (
                    <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{st.summary}</div>
                  ) : null}

                  {st.evidence && st.evidence.length > 0 ? (
                    <div style={{ fontSize: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 2 }}>角色报告的证据</div>
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {st.evidence.map((ev, i) => <li key={i}>{ev}</li>)}
                      </ul>
                    </div>
                  ) : null}

                  {st.steps?.length ? (
                    <details>
                      <summary>实际工具调用记录（{st.steps.length}）</summary>
                      <ToolSteps steps={st.steps} live={false} />
                    </details>
                  ) : null}

                  {st.verdict?.issues && st.verdict.issues.length > 0 ? (
                    <div style={{ fontSize: 12 }}>
                      <div style={{ fontWeight: 600, marginBottom: 2 }}>退回问题：</div>
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {st.verdict.issues.map((iss, i) => <li key={i}>{iss}</li>)}
                      </ul>
                    </div>
                  ) : null}

                  {st.verdict?.memorySuggestion ? (
                    <div className="cete_field">
                      <span className="cete_label">QA 记忆草稿</span>
                      <div style={{ whiteSpace: 'pre-wrap' }}>{st.verdict.memorySuggestion}</div>
                      <button type="button" className="cete_btn" onClick={() => {
                        const suggestion = st.verdict?.memorySuggestion
                        if (!suggestion) return
                        setMemoryDraft(previous => previous.includes(suggestion) ? previous : [previous, suggestion].filter(Boolean).join('\n\n'))
                        setMetaNotice('已填入项目备忘草稿，编辑后保存。')
                      }}>填入备忘草稿</button>
                    </div>
                  ) : null}

                  {st.error ? (
                    <div className="cete_err_line">
                      <Icon name="x" size={14} strokeWidth={2.2} />
                      <span>{st.error}</span>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {deleteConfirmOpen ? (
        <ConfirmDialog
          title="移除项目记录"
          message={`确定移除项目「${project.name}」的记录吗？交付文件会保留在工作目录中。`}
          confirmLabel="确认移除"
          busy={actionBusy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleteConfirmOpen(false)}
        />
      ) : null}
    </div>
  )
}
