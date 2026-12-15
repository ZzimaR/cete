import { useEffect, useRef, useState } from 'react'
import type { PublicBotRecord } from '../shared/types.ts'
import type { Range, Totals, UsageChange, UsageReport, Budget } from '../shared/usage.ts'
import { ceteApi } from './api.ts'
import { displayBotName, t } from './i18n.ts'
import { Icon } from './icons.tsx'

const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const total = (v: Totals) => v.input + v.cached + v.output
const num = (n: number) => n.toLocaleString()
type Group = keyof UsageReport['groups']

export function UsageCenter({ bots, onClose }: { bots: PublicBotRecord[]; onClose: () => void }) {
  const [range, setRange] = useState<Range>('month')
  const [group, setGroup] = useState<Group>('model')
  const [data, setData] = useState<UsageReport>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState('*')
  const [period, setPeriod] = useState<Budget['period']>('month')
  const [model, setModel] = useState('')
  const generation = useRef(0)
  async function load(change?: UsageChange) {
    const id = ++generation.current
    setBusy(true)
    setError('')
    try {
      const next = await ceteApi.usage(range, change)
      if (generation.current === id) setData(next)
    } catch (err) {
      if (generation.current === id) setError(String(err))
    } finally {
      if (generation.current === id) setBusy(false)
    }
  }
  useEffect(() => {
    setData(undefined)
    void load()
    return () => { generation.current++ }
  }, [range])

  const names = new Map(bots.map(bot => [bot.id, displayBotName(bot.id, bot.name)]))
  names.set('*', t("全局"))
  const groups = { model: t("模型"), bot: t("智能体"), room: t("群聊"), task: t("任务"), chain: t("协作链"), kind: t("用途"), day: t("日期") }
  const kinds: Record<string, string> = {
    chat: t("对话"), agent: t("智能体"), routing: t("语义路由"), dm: t("私信"), task: t("后台任务"),
    memory: t("记忆提取"), skill: t("技能草稿"), compact: t("上下文压缩"), team: t("团队草稿"),
  }
  const periods = { day: t("每日"), month: t("每月"), task: t("每项任务") }
  const ranges = { today: t("今天"), week: t("本周"), month: t("本月"), all: t("累计") }
  const v = data?.totals
  const days = data?.groups.day.slice().reverse() ?? []
  const max = Math.max(1, ...days.map(total))
  const budget = data?.budgets.find(b => b.scope === scope && b.period === period)
  const price = data?.prices.find(p => p.model === model)
  const priceLabels = { input: t("未命中输入"), cached: t("缓存命中"), output: t("输出") }
  return <section className="cete_tasks_panel cete_usage" aria-label={t("用量与预算")}>
    <header className="cete_tasks_head">
      <strong>{t("用量与预算")}</strong>
      <div className="cete_tasks_head_actions">
        <button className="cete_icon_btn" disabled={busy} aria-label={t("刷新")} onClick={() => void load()}><Icon name="refresh" /></button>
        <button className="cete_icon_btn" aria-label={t("关闭")} onClick={onClose}><Icon name="close" /></button>
      </div>
    </header>
    <div className="cete_usage_scroll">
      <div className="cete_usage_line">{(Object.keys(ranges) as Range[]).map(key =>
        <button key={key} className="cete_filter_pill" disabled={busy} data-active={key === range} aria-pressed={key === range}
          onClick={() => setRange(key)}>{ranges[key]}</button>)}<small>UTC</small></div>
      {error && <div role="alert">{error}</div>}
      {busy && <small role="status">{t("正在加载…")}</small>}
      {data && v && <>
        <div className="cete_usage_grid">
          {[[t("总用量"), num(total(v))], [t("预估费用"), money(v.cost)], [t("调用次数"), num(v.calls)],
            [t("缓存节省"), money(v.saved)]].map(([label,value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}
        </div>
        <div className="cete_usage_box">
          <div className="cete_usage_line">{(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(k =>
            <span key={k}><i data-kind={k}/>{priceLabels[k]} {num(v[k])}</span>)}</div>
          {days.length ? <>
            <div className="cete_usage_chart">{days.map(d => <div key={d.label} tabIndex={0} title={d.label + ' · ' + num(total(d)) + ' tokens · ' + money(d.cost)}>
              {(['input','cached','output'] as const).map(k => <i key={k} data-kind={k} style={{height: d[k]/max*100+'%'}} />)}
            </div>)}</div>
            <div className="cete_tasks_head"><small>{days[0]?.label}</small><small>{t("最近 30 个有调用的日期")}</small><small>{days.at(-1)?.label}</small></div>
          </> : <p>{t("所选时段暂无调用。升级后的新请求会在这里显示。")}</p>}
          {!!v.unknown && <p role="status">{t("{count} 次调用未计费，其中 {missing} 次未完整上报用量。", { count: v.unknown, missing: v.missing })}</p>}
        </div>
        <div className="cete_usage_line">{(Object.keys(groups) as Group[]).map(key =>
          <button key={key} className="cete_filter_pill" data-active={key === group} aria-pressed={key === group} onClick={() => setGroup(key)}>{groups[key]}</button>)}</div>
        <div className="cete_usage_table"><table>
          <thead><tr><th>{groups[group]}</th><th>{t("调用次数")}</th><th>Tokens</th><th>{t("预估费用")}</th></tr></thead>
          <tbody>{data.groups[group].map(row => <tr key={row.label}>
            <td>{group === 'kind' ? kinds[row.label] : names.get(row.label) ?? row.label}</td><td>{num(row.calls)}</td>
            <td>{num(total(row))}</td><td>{row.unknown === row.calls ? '—' : money(row.cost) + (row.unknown ? '*' : '')}</td>
          </tr>)}</tbody>
        </table>{!data.groups[group].length && <small>{t("暂无数据")}</small>}</div>
        <details className="cete_usage_box">
          <summary>{t("费用预算")} · {data.budgets.length}</summary>
          <p>{t("达到 80% 和 100% 时在收件箱提醒。限制只检查已入账费用，进行中、并发和未计价请求可能超额。")}</p>
          {data.budgets.map(b => <div className="cete_usage_limit" key={b.scope+b.period}>
            <button className="cete_btn" onClick={() => { setPeriod(b.period); setScope(b.scope) }}>{names.get(b.scope) ?? b.scope} · {periods[b.period]}</button>
            {b.period !== 'task' && <progress value={b.spent} max={b.limit} />}
            {b.period !== 'task' && money(b.spent) + ' / '}{money(b.limit)} {b.block ? t("超额限制") : t("仅提醒")}
          </div>)}
          <form key={JSON.stringify([scope,period,budget])} onSubmit={e => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void load({ budget: { scope, period, limit: Number(form.get('limit')), block: form.has('block') } })
          }}>
            <select className="cete_input" aria-label={t("预算范围")} value={scope} onChange={e => setScope(e.target.value)}>
              {[...names].reverse().map(([id,name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <select className="cete_input" aria-label={t("预算周期")} value={period} onChange={e => setPeriod(e.target.value as Budget['period'])}>
              {Object.entries(periods).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <label>{t("美元上限，填 0 移除")}<input className="cete_input" type="number" min="0" step="any" required name="limit" defaultValue={budget?.limit}/></label>
            <label><input type="checkbox" name="block" defaultChecked={budget?.block}/>{t("达到上限后阻止新调用")}</label>
            <button className="cete_btn cete_btn_primary" disabled={busy}>{t("保存预算")}</button>
          </form>
        </details>
        <details className="cete_usage_box">
          <summary>{t("模型价格")} · USD / 1M tokens</summary>
          <p>{t("官方 API 按工作日 UTC 峰谷估算，未扣除法定节假日。自定义价格仅影响后续调用，同名路由共用价格。")}</p>
          <div className="cete_usage_line">{Array.from(new Set([...data.groups.model.map(r => r.label), ...data.prices.map(p => p.model)])).map(id =>
            <button className="cete_btn" key={id} onClick={() => setModel(id)}>{id}</button>)}</div>
          <input className="cete_input" aria-label={t("模型标识")} placeholder="custom/model" value={model} onChange={e => setModel(e.target.value)}/>
          <form key={JSON.stringify([model,price])} onSubmit={e => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            void load({ price: { model: model.trim(), input: Number(form.get('input')), cached: Number(form.get('cached')), output: Number(form.get('output')) } })
          }}>
            {(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(key => <label key={key}>{priceLabels[key]}
              <input className="cete_input" required type="number" min="0" step="any" name={key} defaultValue={price?.[key]} /></label>)}
            <button className="cete_btn cete_btn_primary" disabled={busy || !model.trim()}>{t("保存价格")}</button>
            {price && <button type="button" className="cete_btn" disabled={busy} onClick={() => void load({removePrice:model})}>{t("移除自定义价格")}</button>}
          </form>
        </details>
      </>}
    </div>
  </section>
}
