import React, { useState } from 'react'
import type { ProjectRecord } from '../shared/types.ts'
import { ceteApi } from './api.ts'
import { CeteSelect, SmoothCollapse } from './ui.tsx'

export function VersionChanges({ project }: { project: ProjectRecord }) {
  const deliveries = project.timeline.filter(item => item.role === 'rd' && item.status === 'passed' && item.fileDigests)
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const left = deliveries.find(item => item.id === fromId) ?? deliveries.at(-2)
  const right = deliveries.find(item => item.id === toId) ?? deliveries.at(-1)
  if (!left?.fileDigests || !right?.fileDigests) return null
  const before = left.fileDigests
  const after = right.fileDigests
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap(path => {
    if (!Object.hasOwn(before, path)) return [{ path, label: '新增' }]
    if (!Object.hasOwn(after, path)) return [{ path, label: '删除' }]
    return before[path] !== after[path] ? [{ path, label: '修改' }] : []
  })
  const versionOptions = deliveries.map(item => ({
    value: item.id,
    label: `#${item.attempt} · ${item.workspaceAfterHash?.slice(0, 8) ?? ''}`,
  }))
  return (
    <SmoothCollapse title="比较交付版本">
      <div className="cete_workspace_actions">
        <div className="cete_inline_select_field">
          <span className="cete_label">起始版本</span>
          <CeteSelect compact ariaLabel="起始版本" value={left.id} onChange={setFromId} options={versionOptions} />
        </div>
        <div className="cete_inline_select_field">
          <span className="cete_label">目标版本</span>
          <CeteSelect compact ariaLabel="目标版本" value={right.id} onChange={setToId} options={versionOptions} />
        </div>
      </div>
      {changed.length ? <ul>{changed.map(item => <li key={item.path}>{item.label} <code>{item.path}</code></li>)}</ul> : <p>文件内容相同。</p>}
    </SmoothCollapse>
  )
}

export function ProjectUsage({ project }: { project: ProjectRecord }) {
  const [inputRate, setInputRate] = useState('')
  const [outputRate, setOutputRate] = useState('')
  const [currency, setCurrency] = useState('CNY')
  const recorded = project.timeline.filter(item => item.usage)
  const totals = recorded.reduce((count, item) => ({
    input: count.input + (item.usage?.inputTokens ?? 0), output: count.output + (item.usage?.outputTokens ?? 0),
  }), { input: 0, output: 0 })
  const hasRates = inputRate.trim() && outputRate.trim() && Number(inputRate) >= 0 && Number(outputRate) >= 0 &&
    Number.isFinite(Number(inputRate)) && Number.isFinite(Number(outputRate))
  const estimated = (totals.input * Number(inputRate) + totals.output * Number(outputRate)) / 1_000_000
  return (
    <SmoothCollapse title="项目用量与成本" className="cete_cfg_card">
      {recorded.length ? (
        <>
          <p>已记录 {recorded.length} / {project.timeline.length} 个阶段，输入 {totals.input.toLocaleString()} / 输出 {totals.output.toLocaleString()} token。</p>
          <p className="cete_hint">可输入每百万 token 的统一单价估算已记录阶段。实际账单以模型服务商为准。</p>
          <div className="cete_workspace_actions">
            <label>输入单价 <input className="cete_input" type="number" min="0" step="any" value={inputRate} onChange={event => setInputRate(event.target.value)} /></label>
            <label>输出单价 <input className="cete_input" type="number" min="0" step="any" value={outputRate} onChange={event => setOutputRate(event.target.value)} /></label>
            <div className="cete_inline_select_field">
              <span className="cete_label">币种</span>
              <CeteSelect compact ariaLabel="币种" value={currency} onChange={setCurrency} options={[{ value: 'CNY', label: 'CNY' }, { value: 'USD', label: 'USD' }]} />
            </div>
          </div>
          {hasRates && Number.isFinite(estimated) ? <output>估算 {new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 6 }).format(estimated)}</output> : null}
        </>
      ) : <p className="cete_hint">当前项目没有宿主返回的阶段 token 用量。</p>}
    </SmoothCollapse>
  )
}

export function SaveProjectSkill({ project }: { project: ProjectRecord }) {
  const [name, setName] = useState(project.name.slice(0, 80))
  const [instructions, setInstructions] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const draft = () => setInstructions([
    '任务目标', project.goal, '执行步骤', project.plan || '根据目标执行并在工作区生成交付物。', '验收条件', project.acceptance,
  ].join('\n').slice(0, 12_000))
  return (
    <details className="cete_cfg_card" onToggle={event => {
      if (event.currentTarget.open && !instructions && !notice) draft()
    }}>
      <summary>将这次项目保存为技能</summary>
      <form className="cete_field" onSubmit={async event => {
        event.preventDefault()
        setPending(true)
        setNotice('')
        try {
          await ceteApi.saveSkill({ name, instructions, description: '从已完成项目提炼的可复用流程' })
          setNotice('已保存到鲸集技能库。')
        } catch (error) {
          setNotice(error instanceof Error ? error.message : String(error))
        } finally {
          setPending(false)
        }
      }}>
        <p className="cete_hint">保存前请将项目特有的细节改成可复用步骤。技能可在角色编辑器分配。</p>
        <label className="cete_field">技能名称<input className="cete_input" maxLength={80} required value={name} onChange={event => setName(event.target.value)} /></label>
        <label className="cete_field">技能草稿<textarea className="cete_textarea" required maxLength={12000} value={instructions} onChange={event => setInstructions(event.target.value)} /></label>
        <button className="cete_btn cete_btn_primary" disabled={pending}>保存技能</button>
        {notice ? <span role="status">{notice}</span> : null}
      </form>
    </details>
  )
}
