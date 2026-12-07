import React, { useCallback, useEffect, useState } from 'react'
import type { CeteStatusSnapshot } from '../shared/types.ts'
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

  const currentVal = form?.state.value ?? {}
  const [defaultProvider, setDefaultProvider] = useState(String(currentVal.defaultProvider ?? ''))
  const [defaultModel, setDefaultModel] = useState(String(currentVal.defaultModel ?? ''))
  const [defaultTimeoutSec, setDefaultTimeoutSec] = useState(String(currentVal.defaultTimeoutSec ?? 120))
  const [maxHistoryMessages, setMaxHistoryMessages] = useState(String(currentVal.maxHistoryMessages ?? 40))
  const [maxAttachmentMb, setMaxAttachmentMb] = useState(String(currentVal.maxAttachmentMb ?? 25))
  const [enableAgentMode, setEnableAgentMode] = useState(Boolean(currentVal.enableAgentMode ?? true))
  const [dataDir, setDataDir] = useState(String(currentVal.dataDir ?? ''))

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
  }, [form?.state.revision])

  const loadStatus = useCallback(async () => {
    setStatusError('')
    try {
      const s = await ceteApi.getStatus()
      setStatus(s)
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  if (view === 'summary') {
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
      ], form.state.revision)
      setSavedNotice(ok ? '已保存并实时生效' : '保存被拒绝，已刷新最新配置')
      setTimeout(() => setSavedNotice(''), 2500)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cete_cfg_wrap">
      <div className="cete_cfg_card">
        <div className="cete_cfg_head">
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Cete 运行状态</div>
            <div className="cete_topbar_sub" style={{ marginTop: 2 }}>
              {status
                ? `${status.botsCount} 个 Bot · ${status.roomsCount} 个团队房间 · ${status.models.length} 个可用 DSH 模型`
                : (statusError || '正在读取状态…')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="cete_btn" onClick={() => void loadStatus()}>
              刷新诊断
            </button>
            {openWorkbench ? (
              <button type="button" className="cete_btn cete_btn_primary" onClick={openWorkbench}>
                打开 Cete 工作台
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
            <span className="cete_badge" data-tone={status.hasJobs ? 'agent' : undefined}>
              后台任务（ctx.jobs）：{status.hasJobs ? '可用' : '降级同步'}
            </span>
            <span className="cete_badge">数据目录：{status.dataDir}</span>
          </div>
        ) : null}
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
