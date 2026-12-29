import { UsageCalendar } from './UsageCalendar.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { useEffect, useRef, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { Breakdown, Budget, Range, Totals, UsageChange, UsageReport } from '@cete/contracts/usage.ts'
import { ceteApi } from '../../api/index.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect, Empty } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const total = (v: Totals) => v.input + v.cached + v.output
const num = (n: number) => n.toLocaleString()
const compact = (n: number) => {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(n >= 10_000 ? 1 : 1) + 'K'
  return String(Math.round(n))
}
const share = (part: number, whole: number) => {
  if (whole <= 0 || part <= 0) return '0%'
  const pct = (part / whole) * 100
  return pct < 0.1 ? '<0.1%' : (pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)) + '%'
}
type Group = keyof UsageReport['groups']

const KIND_ICONS: Record<string, Parameters<typeof Icon>[0]['name']> = {
  chat: 'sparkle',
  agent: 'terminal',
  routing: 'relay',
  dm: 'mail',
  task: 'clock',
  memory: 'brain',
  skill: 'book',
  compact: 'layers',
  team: 'users',
}

function splitModelId(id: string): { provider?: string; name: string } {
  const idx = id.indexOf('/')
  if (idx <= 0 || idx === id.length - 1) return { name: id }
  return { provider: id.slice(0, idx), name: id.slice(idx + 1) }
}

const chartColors = ['var(--cete-accent)', 'var(--cete-ok)', 'var(--cete-fg-3)', 'var(--cete-fg-4)']

export function UsageCenter({ bots, sessions }: {
  bots: PublicBotRecord[]
  sessions: Map<string, { title: string; open: () => void }>
}) {
  const [date, setDate] = useState('')
  const [range, setRange] = useState<Range>('month')
  const [group, setGroup] = useState<Group>('model')
  const [data, setData] = useState<UsageReport>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState('*')
  const [period, setPeriod] = useState<Budget['period']>('month')
  const [model, setModel] = useState('')
  const [activeDay, setActiveDay] = useState<string | null>(null)
  const generation = useRef(0)

  async function load(change?: UsageChange) {
    const id = ++generation.current
    setBusy(true)
    setError('')
    try {
      const next = await ceteApi.usage(date || range, change)
      if (generation.current === id) setData(next)
    } catch (err) {
      if (generation.current === id) setError(String(err))
    } finally {
      if (generation.current === id) setBusy(false)
    }
  }

  useEffect(() => {
    setActiveDay(null)
    void load()
    // Budgets move while agents work elsewhere. Refresh on return instead of asking for a click.
    const resume = () => { if (!document.hidden) void load() }
    window.addEventListener('focus', resume)
    return () => { generation.current++; window.removeEventListener('focus', resume) }
  }, [range, date])

  const botById = new Map(bots.map(bot => [bot.id, bot]))
  const names = new Map(bots.map(bot => [bot.id, displayBotName(bot.id, bot.name)]))
  names.set('*', t("全局"))
  const groups: Record<Group, string> = {
    model: t("模型"), session: t("会话"), bot: t("智能体"), room: t("群聊"), task: t("任务"), chain: t("协作链"), kind: t("用途"), day: t("日期"),
  }
  const kinds: Record<string, string> = {
    chat: t("对话"), agent: t("智能体"), routing: t("语义路由"), dm: t("私信"), task: t("后台任务"),
    memory: t("记忆提取"), skill: t("技能草稿"), compact: t("上下文压缩"), team: t("团队草稿"),
  }
  const periods = { day: t("每日"), month: t("每月"), task: t("每项任务") }
  const ranges: Record<Range, string> = { today: t("今天"), week: t("本周"), month: t("本月"), all: t("累计") }
  const v = data?.totals
  const grandTotal = v ? total(v) : 0
  const days = data?.groups.day.slice().reverse() ?? []
  const leaders = data?.groups.model.slice(0, 3).map(row => row.label) ?? []
  const series = [...leaders, ...(data && data.groups.model.length > 3 ? [t("其他")] : [])]
  const stacks = new Map<string, number[]>()
  for (const row of data?.trend ?? []) {
    const values = stacks.get(row.day) ?? series.map(() => 0)
    const i = leaders.indexOf(row.model)
    const index = i < 0 ? 3 : i
    values[index] = (values[index] ?? 0) + row.tokens
    stacks.set(row.day, values)
  }
  const maxDay = Math.max(1, ...days.map(total))
  const hoveredDay = activeDay ? days.find(d => d.label === activeDay) : undefined
  const rows = data?.groups[group] ?? []
  const maxRow = Math.max(1, ...rows.map(total))
  const budget = data?.budgets.find(b => b.scope === scope && b.period === period)
  const price = data?.prices.find(p => p.model === model)
  const priceLabels = { input: t("未命中输入"), cached: t("缓存命中"), output: t("输出") }
  const modelCandidates = data
    ? Array.from(new Set([...data.groups.model.map(r => r.label), ...data.prices.map(p => p.model)]))
    : []

  const renderEntityVisual = (row: Breakdown) => {
    if (group === 'bot' || group === 'room') {
      const entity = botById.get(row.label)
      if (entity) return avatarFor(entity, 28)
      return (
        <span className="cete_usage_badge_icon" data-tone={group}>
          <Icon name={group === 'room' ? 'users' : 'sparkle'} size={14} />
        </span>
      )
    }
    if (group === 'model') {
      return <span className="cete_usage_badge_icon" data-tone="model"><Icon name="layers" size={14} /></span>
    }
    if (group === 'kind') {
      return <span className="cete_usage_badge_icon" data-tone="kind"><Icon name={KIND_ICONS[row.label] ?? 'sparkle'} size={14} /></span>
    }
    const iconName = group === 'task' ? 'clock' : group === 'chain' ? 'relay' : 'history'
    return <span className="cete_usage_badge_icon" data-tone={group}><Icon name={iconName} size={14} /></span>
  }

  const renderEntityTitle = (row: Breakdown) => {
    if (group === 'session') {
      const session = sessions.get(row.label)
      return <button type="button" className="cete_usage_session" disabled={!session} onClick={session?.open}>
        {session?.title || t("会话不可用")}
      </button>
    }
    if (group === 'bot' || group === 'room') {
      const entity = botById.get(row.label)
      const label = names.get(row.label) ?? row.label
      return (
        <span className="cete_usage_entity_title">
          <span className="cete_usage_entity_name">{label}</span>
          {entity?.kind === 'bot' && entity.mode === 'agent' ? (
            <span className="cete_chip" data-tone="agent">Agent</span>
          ) : null}
          {entity?.kind === 'room' && entity.memberIds.length > 0 ? (
            <span className="cete_chip" data-tone="room">{t("{count} 位成员", { count: entity.memberIds.length })}</span>
          ) : null}
        </span>
      )
    }
    if (group === 'model') {
      const parts = splitModelId(row.label)
      return (
        <span className="cete_usage_entity_title">
          <span className="cete_usage_entity_name cete_usage_mono">{parts.name}</span>
          {parts.provider ? <span className="cete_chip" data-tone="model">{parts.provider}</span> : null}
        </span>
      )
    }
    const label = group === 'kind' ? (kinds[row.label] ?? row.label) : (names.get(row.label) ?? row.label)
    return (
      <span className="cete_usage_entity_title">
        <span className={`cete_usage_entity_name${group === 'task' || group === 'chain' || group === 'day' ? ' cete_usage_mono' : ''}`}>{label}</span>
      </span>
    )
  }

  return (
    <section className="cete_page" aria-label={t("用量与预算")}>
      <PageHeader icon="chart" title={t("用量与预算")} />
      <div className="cete_tasks_panel cete_usage">
      <div className="cete_usage_scroll">
        <div className="cete_usage_toolbar">
          <Tabs kind="choice" label={t("统计范围")} value={date ? '' : range} onChange={key => { if (key) setRange(key as Range); setDate('') }} disabled={busy}
            items={(Object.keys(ranges) as Range[]).map(key => ({ id: key, label: ranges[key] }))} />
          <div className="cete_usage_toolbar_meta">
            {busy && <span className="cete_usage_loading" role="status"><span className="cete_spinner" />{t("正在加载…")}</span>}
            {date && <button type="button" className="cete_filter_pill" onClick={() => setDate('')}>{date} ×</button>}
            <span className="cete_chip">{t("本地时间")}</span>
          </div>
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        {data && v && (
          <>
            <UsageCalendar data={data} selected={date} choose={setDate} />
            <div className="cete_usage_grid">
              <div className="cete_usage_kpi cete_usage_kpi_accent">
                <span className="cete_usage_kpi_label">{t("总用量")}</span>
                <strong className="cete_usage_kpi_val">{num(grandTotal)}</strong>
                <span className="cete_usage_kpi_sub">
                  {grandTotal > 0 ? t("缓存命中 {pct}", { pct: share(v.cached, grandTotal) }) : 'Tokens'}
                </span>
              </div>
              <div className="cete_usage_kpi">
                <span className="cete_usage_kpi_label">{t("预估费用")}</span>
                <strong className="cete_usage_kpi_val">{money(v.cost)}</strong>
                <span className="cete_usage_kpi_sub">
                  {v.unknown > 0 ? t("{count} 次未计费", { count: v.unknown }) : t("已计价调用合计")}
                </span>
              </div>
              <div className="cete_usage_kpi">
                <span className="cete_usage_kpi_label">{t("调用次数")}</span>
                <strong className="cete_usage_kpi_val">{num(v.calls)}</strong>
                <span className="cete_usage_kpi_sub">
                  {v.calls > 0 ? t("均 {avg} / 次", { avg: compact(grandTotal / v.calls) }) : '—'}
                </span>
              </div>
              <div className="cete_usage_kpi" data-tone={v.saved > 0 ? 'ok' : undefined}>
                <span className="cete_usage_kpi_label">{t("缓存节省")}</span>
                <strong className="cete_usage_kpi_val">{money(v.saved)}</strong>
                <span className="cete_usage_kpi_sub">
                  {v.cached > 0 ? t("命中 {count}", { count: compact(v.cached) }) : '—'}
                </span>
              </div>
            </div>

            <div className="cete_usage_box">
              <div className="cete_usage_box_head">
                <span className="cete_usage_section_title">{t("Token 分布与趋势")}</span>
                <span className="cete_usage_day_readout">
                  {hoveredDay
                    ? `${hoveredDay.label} · ${num(total(hoveredDay))} tokens · ${t("{count} 次调用", { count: num(hoveredDay.calls) })} · ${hoveredDay.unknown === hoveredDay.calls ? '—' : money(hoveredDay.cost)}`
                    : days.length === 1 ? days[0]!.label : days.length ? t("最近 {count} 个有调用的日期", { count: days.length }) : ''}
                </span>
              </div>

              {grandTotal > 0 && (
                <div className="cete_usage_mix" aria-hidden="true">
                  {(['input', 'cached', 'output'] as const).map(k => (
                    v[k] > 0 ? <i key={k} data-kind={k} style={{ width: `${(v[k] / grandTotal) * 100}%` }} /> : null
                  ))}
                </div>
              )}

              <div className="cete_usage_legend">
                {(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(k => (
                  <span key={k} className="cete_usage_legend_item">
                    <i data-kind={k} />
                    <span className="cete_usage_legend_name">{priceLabels[k]}</span>
                    <strong className="cete_usage_legend_num">{num(v[k])}</strong>
                    {grandTotal > 0 && <small>{share(v[k], grandTotal)}</small>}
                  </span>
                ))}
              </div>

              {days.length ? (
                <>
                  <div className="cete_usage_legend">
                    {series.map((name, i) => <span key={i} className="cete_usage_legend_item" title={name}>
                      <i style={{ background: chartColors[i] }} />{name}
                    </span>)}
                  </div>
                  <div className="cete_usage_chart" onMouseLeave={() => setActiveDay(null)}>
                    {days.map(d => {
                      const dTotal = total(d)
                      const barPct = dTotal > 0 ? Math.max(4, (dTotal / maxDay) * 100) : 0
                      return (
                        <div
                          key={d.label}
                          className="cete_usage_bar_col"
                          data-active={activeDay === d.label || undefined}
                          tabIndex={0}
                          title={[d.label, ...(stacks.get(d.label) ?? []).map((n, i) => series[i] + ' · ' + num(n))].join('\n')}
                          onMouseEnter={() => setActiveDay(d.label)}
                          onFocus={() => setActiveDay(d.label)}
                          onBlur={() => setActiveDay(cur => (cur === d.label ? null : cur))}
                        >
                          <span className="cete_usage_bar_stack" style={{ height: `${barPct}%` }}>
                            {stacks.get(d.label)?.map((n, i) => (
                              n > 0 ? <i key={i} style={{ flexGrow: n, background: chartColors[i] }} /> : null
                            ))}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  <div className="cete_usage_axis">
                    <small>{days[0]?.label}</small>
                    {days.length > 1 && <small>{days.at(-1)?.label}</small>}
                  </div>
                </>
              ) : (
                <Empty>{t("所选时段暂无调用。升级后的新请求会在这里显示。")}</Empty>
              )}

              {!!v.unknown && (
                <Notice>{t("{count} 次调用未计费，其中 {missing} 次未完整上报用量。", { count: v.unknown, missing: v.missing })}</Notice>
              )}
            </div>

            <div className="cete_usage_box cete_usage_breakdown">
              <Tabs label={t("分组维度")} value={group} onChange={setGroup}
                items={(Object.keys(groups) as Group[]).map(key => ({ id: key, label: groups[key], count: data.groups[key].length }))} />

              {group === 'session' && <p>{data.firstSessionDay
                ? t("会话排行从 {date} 开始，仅统计可归属的调用。", { date: data.firstSessionDay })
                : t("有会话记录后，这里会按用量排序。")}</p>}
              <div className="cete_usage_table">
                {rows.length > 0 ? (
                  <table>
                    <thead>
                      <tr>
                        <th>{groups[group]}</th>
                        <th>{t("调用次数")}</th>
                        <th>Tokens</th>
                        <th>{t("预估费用")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(row => {
                        const rowTotal = total(row)
                        const barWidth = rowTotal > 0 ? Math.max(2, (rowTotal / maxRow) * 100) : 0
                        const rowShare = share(rowTotal, grandTotal)
                        return (
                          <tr key={row.label}>
                            <td>
                              <div className="cete_usage_entity">
                                {renderEntityVisual(row)}
                                <div className="cete_usage_entity_body">
                                  {renderEntityTitle(row)}
                                  <div className="cete_usage_row_meter" title={`${priceLabels.input} ${num(row.input)} · ${priceLabels.cached} ${num(row.cached)} · ${priceLabels.output} ${num(row.output)}`}>
                                    <span className="cete_usage_row_track">
                                      <span className="cete_usage_row_fill" style={{ width: `${barWidth}%` }}>
                                        {rowTotal > 0 && (['input', 'cached', 'output'] as const).map(k => (
                                          row[k] > 0 ? <i key={k} data-kind={k} style={{ flexGrow: row[k] }} /> : null
                                        ))}
                                      </span>
                                    </span>
                                    <small className="cete_usage_row_share" title={t("占所选时段总用量的比例")}>{rowShare}</small>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="cete_usage_num_cell">{num(row.calls)}</td>
                            <td className="cete_usage_num_cell">
                              <span className="cete_usage_cell_main">{num(rowTotal)}</span>
                              {row.cached > 0 && rowTotal > 0 && (
                                <small className="cete_usage_cell_sub">{t("缓存 {pct}", { pct: share(row.cached, rowTotal) })}</small>
                              )}
                            </td>
                            <td className="cete_usage_num_cell">
                              <span className={row.unknown === row.calls ? 'cete_usage_muted' : 'cete_usage_cell_main'}>
                                {row.unknown === row.calls ? '—' : money(row.cost) + (row.unknown ? '*' : '')}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                ) : (
                  <Empty>{t("暂无数据")}</Empty>
                )}
              </div>
            </div>

            <details className="cete_usage_box cete_usage_details">
              <summary className="cete_usage_summary">
                <span className="cete_usage_summary_left">
                  <span className="cete_usage_badge_icon cete_usage_badge_sm" data-tone="budget">
                    <Icon name="clock" size={13} />
                  </span>
                  <span>{t("费用预算")}</span>
                  <span className="cete_chip">{data.budgets.length}</span>
                </span>
                <Icon name="chevronDown" size={15} className="cete_usage_chev" />
              </summary>
              <div className="cete_usage_details_body">
                <p className="cete_usage_desc">{t("达到 80% 和 100% 时在收件箱提醒。限制只检查已入账费用，进行中、并发和未计价请求可能超额。")}</p>
                {data.budgets.length > 0 && (
                  <div className="cete_usage_limits">
                    {data.budgets.map(b => {
                      const target = botById.get(b.scope)
                      const ratio = b.period !== 'task' && b.limit > 0 ? Math.min(100, (b.spent / b.limit) * 100) : 0
                      return (
                        <div className="cete_usage_limit" key={b.scope + b.period} data-selected={b.scope === scope && b.period === period || undefined}>
                          <button type="button" className="cete_usage_limit_target" onClick={() => { setPeriod(b.period); setScope(b.scope) }}>
                            {target ? avatarFor(target, 22) : (
                              <span className="cete_usage_badge_icon cete_usage_badge_sm" data-tone="global">
                                <Icon name="sparkle" size={12} />
                              </span>
                            )}
                            <span className="cete_usage_limit_name">{names.get(b.scope) ?? b.scope}</span>
                            <span className="cete_chip">{periods[b.period]}</span>
                          </button>
                          <div className="cete_usage_limit_right">
                            {b.period !== 'task' && (
                              <progress className="cete_usage_progress" value={b.spent} max={b.limit} data-warn={ratio >= 80 || undefined} />
                            )}
                            <span className="cete_usage_limit_amount">
                              {b.period !== 'task' ? `${money(b.spent)} / ` : ''}{money(b.limit)}
                            </span>
                            <span className="cete_chip" data-tone={b.block ? 'error' : undefined}>
                              {b.block ? t("超额限制") : t("仅提醒")}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
                <form
                  className="cete_usage_form"
                  key={JSON.stringify([scope, period, budget])}
                  onSubmit={e => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    void load({ budget: { scope, period, limit: Number(form.get('limit')), block: form.has('block') } })
                  }}
                >
                  <div className="cete_field">
                    <span className="cete_label">{t("预算范围")}</span>
                    <CeteSelect
                      ariaLabel={t("预算范围")}
                      value={scope}
                      onChange={setScope}
                      options={[
                        {
                          value: '*',
                          label: t("全局"),
                          sub: t("所有智能体与群聊汇总"),
                          leading: (
                            <span className="cete_usage_badge_icon cete_usage_badge_sm" data-tone="global">
                              <Icon name="sparkle" size={12} />
                            </span>
                          ),
                        },
                        ...bots.map(b => ({
                          value: b.id,
                          label: displayBotName(b.id, b.name),
                          sub: b.kind === 'room' ? t("群聊 · {count} 位成员", { count: b.memberIds.length }) : (b.description || (b.mode === 'agent' ? 'Agent' : 'Chat')),
                          leading: avatarFor(b, 20),
                        })),
                      ]}
                    />
                  </div>
                  <div className="cete_field">
                    <span className="cete_label">{t("预算周期")}</span>
                    <CeteSelect
                      ariaLabel={t("预算周期")}
                      value={period}
                      onChange={v => setPeriod(v as Budget['period'])}
                      options={Object.entries(periods).map(([key, name]) => ({ value: key, label: name }))}
                    />
                  </div>
                  <label className="cete_field">
                    <span className="cete_label">{t("美元上限，填 0 移除")}</span>
                    <input className="cete_input" type="number" min="0" step="any" required name="limit" defaultValue={budget?.limit} />
                  </label>
                  <div className="cete_usage_form_actions">
                    <label className="cete_usage_check">
                      <input type="checkbox" name="block" defaultChecked={budget?.block} />
                      <span>{t("达到上限后阻止新调用")}</span>
                    </label>
                    <button className="cete_btn cete_btn_primary" disabled={busy}>{t("保存预算")}</button>
                  </div>
                </form>
              </div>
            </details>

            <details className="cete_usage_box cete_usage_details">
              <summary className="cete_usage_summary">
                <span className="cete_usage_summary_left">
                  <span className="cete_usage_badge_icon cete_usage_badge_sm" data-tone="model">
                    <Icon name="layers" size={13} />
                  </span>
                  <span>{t("模型价格")}</span>
                  <span className="cete_chip">USD / 1M tokens</span>
                </span>
                <Icon name="chevronDown" size={15} className="cete_usage_chev" />
              </summary>
              <div className="cete_usage_details_body">
                <p className="cete_usage_desc">{t("官方 API 按工作日 UTC 峰谷估算，未扣除法定节假日。自定义价格仅影响后续调用，同名路由共用价格。")}</p>
                {modelCandidates.length > 0 && (
                  <div className="cete_usage_model_picks">
                    {modelCandidates.map(id => (
                      <button
                        type="button"
                        className="cete_filter_pill cete_usage_model_pick"
                        data-active={model === id}
                        key={id}
                        onClick={() => setModel(id)}
                      >
                        {id}
                      </button>
                    ))}
                  </div>
                )}
                <label className="cete_field">
                  <span className="cete_label">{t("模型标识")}</span>
                  <input
                    className="cete_input cete_usage_mono"
                    aria-label={t("模型标识")}
                    placeholder="custom/model"
                    value={model}
                    onChange={e => setModel(e.target.value)}
                  />
                </label>
                <form
                  className="cete_usage_form"
                  key={JSON.stringify([model, price])}
                  onSubmit={e => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    void load({
                      price: {
                        model: model.trim(),
                        input: Number(form.get('input')),
                        cached: Number(form.get('cached')),
                        output: Number(form.get('output')),
                      },
                    })
                  }}
                >
                  {(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(key => (
                    <label className="cete_field" key={key}>
                      <span className="cete_label cete_usage_rate_label"><i data-kind={key} />{priceLabels[key]}</span>
                      <input className="cete_input" required type="number" min="0" step="any" name={key} defaultValue={price?.[key]} />
                    </label>
                  ))}
                  <div className="cete_usage_form_actions">
                    <button className="cete_btn cete_btn_primary" disabled={busy || !model.trim()}>{t("保存价格")}</button>
                    {price && (
                      <button type="button" className="cete_btn cete_btn_danger" disabled={busy} onClick={() => void load({ removePrice: model })}>
                        {t("移除自定义价格")}
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </details>
          </>
        )}
      </div>
      </div>
    </section>
  )
}
