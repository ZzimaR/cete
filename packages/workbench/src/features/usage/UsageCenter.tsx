import { UsageBars } from './UsageBars.tsx'
import { UsageCalendar } from './UsageCalendar.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { PageHeader } from '../../components/ui/PageFrame.tsx'
import { useEffect, useRef, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { Breakdown, Budget, Range, Totals, UsageChange, UsageReport } from '@cete/contracts/usage.ts'
import { ceteApi } from '../../api/index.ts'
import { deepSeekIcon } from '../models/deepseek-icon.ts'
import { displayBotName, t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect, Empty } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

const total = (v: Totals) => v.input + v.cached + v.output
const num = (n: number) => n.toLocaleString()
/** Two decimals read as money. A budget keeps every digit the user typed. */
const money = (n: number) => n > 0 && n < .005 ? '<$0.01' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const exact = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const compact = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : num(n)
const share = (part: number, whole: number) => {
  const pct = whole > 0 ? part / whole * 100 : 0
  return pct > 0 && pct < 0.1 ? '<0.1%' : (pct >= 10 || !pct ? pct.toFixed(0) : pct.toFixed(1)) + '%'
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

const GROUP_ICONS: Record<Group, Parameters<typeof Icon>[0]['name']> = {
  model: 'cpu', session: 'quote', bot: 'sparkle', room: 'users', task: 'clock', chain: 'relay', kind: 'sparkle', day: 'history',
}

function splitModelId(id: string): { provider?: string; name: string } {
  const idx = id.indexOf('/')
  if (idx <= 0 || idx === id.length - 1) return { name: id }
  return { provider: id.slice(0, idx), name: id.slice(idx + 1) }
}

/** Enough rows to answer where most of it went. */
const SHORT_LIST = 8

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
  const [all, setAll] = useState(false)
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
  const rows = data?.groups[group] ?? []
  const shown = all ? rows : rows.slice(0, SHORT_LIST)
  const maxRow = Math.max(1, ...rows.map(total))
  const budget = data?.budgets.find(b => b.scope === scope && b.period === period)
  const price = data?.prices.find(p => p.model === model)
  const priceLabels = { input: t("未命中输入"), cached: t("缓存命中"), output: t("输出") }
  const modelCandidates = data
    ? Array.from(new Set([...data.groups.model.map(r => r.label), ...data.prices.map(p => p.model)]))
    : []

  const lead = (row: Breakdown) => {
    if (group === 'model' && /deepseek/i.test(row.label)) return <span className="cete_usage_lead"><img src={deepSeekIcon} width={18} height={14} alt="" /></span>
    const entity = group === 'bot' || group === 'room' ? botById.get(row.label) : undefined
    return entity ? avatarFor(entity, 24) : <span className="cete_usage_lead"><Icon size={15} name={
      group === 'kind' ? KIND_ICONS[row.label] ?? 'sparkle' : GROUP_ICONS[group]} /></span>
  }

  const renderEntityTitle = (row: Breakdown) => {
    if (group === 'session') {
      const session = sessions.get(row.label)
      return <button type="button" className="cete_usage_session" disabled={!session} onClick={session?.open}>
        {session?.title || t("会话不可用")}
      </button>
    }
    const model = group === 'model' ? splitModelId(row.label) : undefined
    const label = model?.name ?? (group === 'kind' ? kinds[row.label] ?? row.label : names.get(row.label) ?? row.label)
    return <span className="cete_usage_name" title={row.label}>{label}{model?.provider && <small>{model.provider}</small>}</span>
  }

  return (
    <section className="cete_page" aria-label={t("用量与预算")}>
      <PageHeader icon="chart" title={t("用量与预算")} />
      <div className="cete_tasks_panel cete_usage">
      <div className="cete_usage_scroll">
        <div className="cete_usage_toolbar">
          <Tabs kind="choice" label={t("统计范围")} value={date ? '' : range} onChange={key => { if (key) setRange(key as Range); setDate('') }} disabled={busy}
            items={(Object.keys(ranges) as Range[]).map(key => ({ id: key, label: ranges[key] }))} />
          {date && <button type="button" className="cete_filter_pill" data-active="true" onClick={() => setDate('')}>{date}<Icon name="close" size={11} /></button>}
          {busy && !data && <span className="cete_spinner" role="status" aria-label={t("正在加载…")} />}
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        {data && v && (
          <>
            <dl className="cete_usage_totals">
              {[
                { name: t("总用量"), value: compact(grandTotal), more: num(grandTotal) + ' tokens' },
                { name: t("预估费用"), value: money(v.cost), more: v.unknown > 0 ? t("{count} 次未计费", { count: v.unknown }) : v.saved > 0 ? t("缓存省下 {amount}", { amount: money(v.saved) }) : '' },
                { name: t("调用次数"), value: num(v.calls), more: v.calls > 0 ? t("均 {avg} / 次", { avg: compact(grandTotal / v.calls) }) : '' },
                { name: t("缓存命中"), value: share(v.cached, grandTotal), more: v.cached > 0 ? compact(v.cached) + ' tokens' : '' },
              ].map(item => <div key={item.name}>
                <dt>{item.name}</dt>
                <dd className="cete_usage_kpi_val">{item.value}</dd>
                <dd>{item.more}</dd>
              </div>)}
            </dl>

            {!date && range !== 'today' && <UsageBars data={data} range={range} choose={setDate} describe={(tokens, day) => {
              const row = data.groups.day.find(item => item.label === day)
              return num(tokens) + ' tokens' + (row ? ' · ' + t("{count} 次调用", { count: num(row.calls) }) + (row.unknown === row.calls ? '' : ' · ' + money(row.cost)) : '')
            }} />}

            <UsageCalendar data={data} selected={date} choose={setDate} />

            <section className="cete_usage_box">
              <header className="cete_usage_head">
                <strong>{t("用在哪里")}</strong>
                <CeteSelect compact ariaLabel={t("分组维度")} value={group} onChange={key => { setGroup(key as Group); setAll(false) }}
                  options={(Object.keys(groups) as Group[]).filter(key => key === group || data.groups[key].length).map(key => ({ value: key, label: t("按{name}", { name: groups[key] }) }))} />
              </header>
              {rows.length ? <table>
                <thead><tr><th>{groups[group]}</th><th>{t("调用次数")}</th><th>Tokens</th><th>{t("预估费用")}</th></tr></thead>
                <tbody>{shown.map(row => <tr key={row.label}>
                  <td><div className="cete_usage_entity">{lead(row)}{renderEntityTitle(row)}
                    <span className="cete_usage_share" title={t("占所选时段总用量的比例")}>
                      <i><b style={{ width: total(row) / maxRow * 100 + '%' }} /></i>{share(total(row), grandTotal)}</span></div></td>
                  <td>{num(row.calls)}</td>
                  <td title={(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(key => priceLabels[key] + ' ' + num(row[key])).join('\n')}>{compact(total(row))}</td>
                  <td>{row.unknown === row.calls ? '—' : money(row.cost) + (row.unknown ? '*' : '')}</td>
                </tr>)}</tbody>
              </table> : <Empty>{t("所选时段暂无调用。升级后的新请求会在这里显示。")}</Empty>}
              {rows.length > SHORT_LIST && <button type="button" className="cete_text_action" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? t("收起") : t("显示全部 {count} 项", { count: rows.length })}</button>}
              {group === 'session' && data.firstSessionDay && <small>{t("会话排行从 {date} 开始，仅统计可归属的调用。", { date: data.firstSessionDay })}</small>}
              {!!v.unknown && <small>{t("{count} 次调用未计费，其中 {missing} 次未完整上报用量。", { count: v.unknown, missing: v.missing })}</small>}
            </section>

            <div className="cete_usage_box cete_usage_more">
            <details>
              <summary className="cete_usage_summary">
                <strong>{t("费用预算")}</strong>
                <small>{data.budgets.length ? t("{count} 条预算", { count: data.budgets.length }) : t("未设置")}</small>
                <Icon name="chevronRight" size={14} className="cete_usage_chev" />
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
                              <span className="cete_usage_lead"><Icon name="globe" size={15} /></span>
                            )}
                            <span className="cete_usage_limit_name">{names.get(b.scope) ?? b.scope}</span>
                            <span className="cete_chip">{periods[b.period]}</span>
                          </button>
                          <div className="cete_usage_limit_right">
                            {b.period !== 'task' && (
                              <progress className="cete_usage_progress" value={b.spent} max={b.limit} data-warn={ratio >= 80 || undefined} />
                            )}
                            <span className="cete_usage_limit_amount">
                              {b.period !== 'task' ? `${money(b.spent)} / ` : ''}{exact(b.limit)}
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
                            <span className="cete_usage_lead"><Icon name="globe" size={15} /></span>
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

            <details>
              <summary className="cete_usage_summary">
                <strong>{t("模型价格")}</strong>
                <small>USD / 1M tokens</small>
                <Icon name="chevronRight" size={14} className="cete_usage_chev" />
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
                      <span className="cete_label">{priceLabels[key]}</span>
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
            </div>
          </>
        )}
      </div>
      </div>
    </section>
  )
}
