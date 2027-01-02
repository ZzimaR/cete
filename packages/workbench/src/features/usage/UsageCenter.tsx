import { PriceForm } from './PriceForm.tsx'
import { UsageBars } from './UsageBars.tsx'
import { UsageCalendar } from './UsageCalendar.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Tabs } from '../../components/ui/Tabs.tsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import type { QuotaSource } from '@cete/contracts/desktop.ts'
import type { Breakdown, Budget, Range, Totals, UsageChange, UsageReport } from '@cete/contracts/usage.ts'
import { ceteApi } from '../../api/index.ts'
import { ProviderLogo } from '../models/ProviderMark.tsx'
import { activePlans, quotaPlan } from '@cete/contracts/plans.ts'
import { planText } from '../models/planText.ts'
import { useDesktopSettings } from '../settings/useDesktopSettings.ts'
import { PlanBadge, PlanLimits, usePlans, usePlanUsage } from '../models/PlanUsage.tsx'
import { ProviderMark } from '../models/ProviderMark.tsx'
import { ManageUsage } from '../models/ProviderUsage.tsx'
import { displayError, displayBotName, getLocale, t } from '../../i18n/index.ts'
import { compactNumber, formatNumber, formatTokenCount } from '../../i18n/format.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { CeteSelect, Empty } from '../../components/ui/ui.tsx'
import { avatarFor } from '../../components/avatars/avatars.tsx'

const total = (v: Totals) => v.input + v.cached + v.output
/** Two decimals read as money. A budget keeps every digit the user typed. */
const exact = (n: number, maximumFractionDigits = 8) => formatNumber(n, {
  style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits,
})
const money = (n: number) => n > 0 && n < .005 ? `<${exact(.01, 2)}` : exact(n, 2)
const share = (part: number, whole: number) => {
  const fraction = whole > 0 ? part / whole : 0
  if (fraction > 0 && fraction < .001) return `<${formatNumber(.001, { style: 'percent', maximumFractionDigits: 1 })}`
  return formatNumber(fraction, { style: 'percent', maximumFractionDigits: fraction >= .1 ? 0 : 1 })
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

/** What is left of a plan comes from the account behind it, so it also counts use outside Cete. */
function Subscription({ source, children }: { source: QuotaSource; children?: ReactNode }) {
  const rows = usePlanUsage(source)
  return <article className="cete_subscription">
    <header><PlanBadge source={source} rows={rows} /><strong>{quotaPlan(source)?.name}</strong></header>
    <div><PlanLimits source={source} rows={rows} />{children}</div>
  </article>
}

/** Enough rows to answer where most of it went. */
const SHORT_LIST = 8

export function UsageCenter({ bots, sessions }: {
  bots: PublicBotRecord[]
  sessions: Map<string, { title: string; open: () => void }>
}) {
  const [date, setDate] = useState('')
  const [tab, setTab] = useState<'overview' | 'budgets' | 'pricing'>('overview')
  const [range, setRange] = useState<Range>('month')
  const [group, setGroup] = useState<Group>('model')
  const [data, setData] = useState<UsageReport>()
  const [error, setError] = useState('')
  const [savedNotice, setSavedNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState('*')
  const [period, setPeriod] = useState<Budget['period']>('month')
  const [model, setModel] = useState('')
  const [all, setAll] = useState(false)
  const generation = useRef(0)
  const plans = usePlans()
  const otherPlans = activePlans(useDesktopSettings().settings?.planStates).filter(plan => !plans.includes(plan.quotaSource))

  async function load(change?: UsageChange, notice?: string) {
    const id = ++generation.current
    setBusy(true)
    setError('')
    if (change) setSavedNotice('')
    try {
      const next = await ceteApi.usage(date || range, change)
      if (generation.current === id) {
        setData(next)
        if (notice) setSavedNotice(notice)
      }
    } catch (err) {
      if (generation.current === id) setError(displayError(err))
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
  names.set('*', t("Global"))
  const groups: Record<Group, string> = {
    model: t("Model"), session: t("Sessions"), bot: t("Agent"), room: t("Room"), task: t("Task"), chain: t("Chain"), kind: t("Purpose"), day: t("Date"),
  }
  const kinds: Record<string, string> = {
    chat: t("Session"), agent: t("Agent"), routing: t("Routing"), dm: t("Direct message"), task: t("Background task"),
    memory: t("Memory extraction"), skill: t("Skill draft"), compact: t("Context compaction"), team: t("Team draft"),
  }
  const periods = { day: t("Daily"), month: t("Monthly"), task: t("Per task") }
  const ranges: Record<Range, string> = { today: t("Today"), week: t("This week"), month: t("This month"), all: t("All time") }
  const v = data?.totals
  const grandTotal = v ? total(v) : 0
  const rows = data?.groups[group] ?? []
  const shown = all ? rows : rows.slice(0, SHORT_LIST)
  const maxRow = Math.max(1, ...rows.map(total))
  const budget = data?.budgets.find(b => b.scope === scope && b.period === period)
  const price = data?.prices.find(p => p.model === model)
  const priceLabels = { input: t("Uncached input"), cached: t("Cache hits"), output: t("Output") }
  const modelCandidates = data
    ? Array.from(new Set([...data.groups.model.map(r => r.label), ...data.prices.map(p => p.model)]))
    : []

  const lead = (row: Breakdown) => {
    const entity = group === 'bot' || group === 'room' ? botById.get(row.label) : undefined
    const icon = <Icon size={15} name={group === 'kind' ? KIND_ICONS[row.label] ?? 'sparkle' : GROUP_ICONS[group]} />
    return entity ? avatarFor(entity, 24) : <span className="cete_usage_lead">
      {group === 'model' ? <ProviderLogo id={row.label.split('/')[0]} fallback={icon} /> : icon}</span>
  }

  const renderEntityTitle = (row: Breakdown) => {
    if (group === 'session') {
      const session = sessions.get(row.label)
      return <button type="button" className="cete_usage_session" disabled={!session} onClick={session?.open}>
        {session?.title || t("Session unavailable")}
      </button>
    }
    const model = group === 'model' ? splitModelId(row.label) : undefined
    const label = model?.name ?? (group === 'kind' ? kinds[row.label] ?? row.label : names.get(row.label) ?? row.label)
    return <span className="cete_usage_name" title={row.label}>{label}{model?.provider && <small>{model.provider}</small>}</span>
  }

  return (
    <div className="cete_usage">
      <Tabs<'overview' | 'budgets' | 'pricing'>
        look="line"
        label={t("Usage and budgets")}
        value={tab}
        onChange={next => { setTab(next); setSavedNotice('') }}
        items={[
          { id: 'overview', label: t("Overview") },
          { id: 'budgets', label: t("Budgets"), count: data?.budgets.length || undefined },
          { id: 'pricing', label: t("Price") },
        ]}
      />

      {error && <Notice tone="error">{error}</Notice>}
      {savedNotice && <Notice tone="success" onClose={() => setSavedNotice('')}>{savedNotice}</Notice>}

      {tab === 'overview' && <>
      {(otherPlans.length > 0 || plans.length > 0) && <section className="cete_usage_part" aria-label={t("Plans")}>
        <h3>{t("Plans")}</h3>
        <p>{t("Counted by each account, including use outside Cete.")}</p>
        <div className="cete_subscriptions">
          {otherPlans.map(plan => <article key={plan.id} className="cete_subscription">
            <header><ProviderMark id={plan.id} name={plan.name} /><strong>{plan.name}</strong></header>
            <p>{planText(plan, 'fallback')} <ManageUsage plan={plan} /></p>
          </article>)}
          {plans.map(source => <Subscription key={source} source={source}>
            {planText(quotaPlan(source), 'source') && <p>{planText(quotaPlan(source), 'source')} <ManageUsage plan={quotaPlan(source)} /></p>}
          </Subscription>)}
        </div>
      </section>}
      <div className="cete_usage_part"><h3>{t("On this computer")}</h3><p>{t("Only requests made by Cete. Costs are estimates from public prices, not a bill.")}</p></div>
      <div className="cete_usage_toolbar">
        <Tabs kind="choice" label={t("Date range")} value={date ? '' : range} onChange={key => { if (key) setRange(key as Range); setDate('') }} disabled={busy}
          items={(Object.keys(ranges) as Range[]).map(key => ({ id: key, label: ranges[key] }))} />
        {date && <button type="button" className="cete_filter_pill" data-active="true" onClick={() => setDate('')}>{date}<Icon name="close" size={11} /></button>}
        {busy && !data && <span className="cete_spinner" role="status" aria-label={t("long::Loading…")} />}
      </div>

      {data && v && (
        <>
          <dl className="cete_usage_totals">
            {[
              { name: t("Total tokens"), value: compactNumber(grandTotal), more: formatTokenCount(grandTotal) },
              { name: t("Estimated cost"), value: money(v.cost), more: v.unknown > 0 ? t("{count} unpriced", { count: v.unknown }) : v.saved > 0 ? t("Cache saved {amount}", { amount: money(v.saved) }) : '' },
              { name: t("Calls"), value: formatNumber(v.calls), more: v.calls > 0 ? t("Avg {avg} / call", { avg: compactNumber(grandTotal / v.calls) }) : '' },
              { name: t("Cache hits"), value: share(v.cached, grandTotal), more: v.cached > 0 ? formatTokenCount(v.cached, true) : '' },
            ].map(item => <div key={item.name}>
              <dt>{item.name}</dt>
              <dd className="cete_usage_kpi_val">{item.value}</dd>
              <dd>{item.more}</dd>
            </div>)}
          </dl>

          {!date && range !== 'today' && <UsageBars data={data} range={range} choose={setDate} describe={(tokens, day) => {
            const row = data.groups.day.find(item => item.label === day)
            if (!row) return formatTokenCount(tokens)
            const calls = row.calls === 1 ? t("1 call") : t("{count} calls", { count: formatNumber(row.calls) })
            return [formatTokenCount(tokens), calls, row.unknown === row.calls ? '' : money(row.cost)].filter(Boolean).join(' · ')
          }} />}

          <UsageCalendar data={data} selected={date} choose={setDate} />

          <section className="cete_usage_box">
            <header className="cete_usage_head">
              <strong>{t("Where it went")}</strong>
              <CeteSelect compact ariaLabel={t("Breakdown dimension")} value={group} onChange={key => { setGroup(key as Group); setAll(false) }}
                options={(Object.keys(groups) as Group[]).filter(key => key === group || data.groups[key].length).map(key => ({ value: key, label: t("By {name}", { name: groups[key] }) }))} />
            </header>
            {rows.length ? <table>
              <thead><tr><th>{groups[group]}</th><th>{t("Calls")}</th><th>{t("Tokens")}</th><th>{t("Estimated cost")}</th></tr></thead>
              <tbody>{shown.map(row => <tr key={row.label}>
                <td><div className="cete_usage_entity">{lead(row)}{renderEntityTitle(row)}
                  <span className="cete_usage_share" title={t("Share of total tokens in the selected period")}>
                    <i><b style={{ width: total(row) / maxRow * 100 + '%' }} /></i>{share(total(row), grandTotal)}</span></div></td>
                <td>{formatNumber(row.calls)}</td>
                <td title={(Object.keys(priceLabels) as (keyof typeof priceLabels)[]).map(key => priceLabels[key] + ' ' + formatNumber(row[key])).join('\n')}>{compactNumber(total(row))}</td>
                <td>{row.unknown === row.calls ? '—' : money(row.cost) + (row.unknown ? '*' : '')}</td>
              </tr>)}</tbody>
            </table> : <Empty>{t("No calls in this period. New requests appear here after the upgrade.")}</Empty>}
            {rows.length > SHORT_LIST && <button type="button" className="cete_text_action" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t("Collapse") : t("Show all {count} entries", { count: rows.length })}</button>}
            {group === 'session' && data.firstSessionDay && <small>{t("Session rankings include attributable calls since {date}.", {
              date: new Date(data.firstSessionDay).toLocaleDateString(getLocale(), { timeZone: 'UTC' }),
            })}</small>}
            {!!v.unknown && <small>{t("{count} calls excluded from cost, including {missing} with incomplete usage data.", { count: v.unknown, missing: v.missing })}</small>}
          </section>
        </>
      )}
      </>}

      {tab === 'budgets' && data && (
        <section className="cete_usage_box cete_usage_details_body" aria-label={t("Spending limits")}>
          <p className="cete_usage_desc">{t("Inbox alerts at 80% and 100%. Limits check recorded costs only. Active, concurrent and unpriced requests can exceed them.")}</p>
          {data.budgets.length > 0 && (
            <div className="cete_usage_limits">
              {data.budgets.map(b => {
                const target = botById.get(b.scope)
                const ratio = b.period !== 'task' && b.limit > 0 ? (b.spent / b.limit) * 100 : 0
                const level = ratio >= 100 ? 'over' : ratio >= 80 ? 'warn' : 'ok'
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
                        <progress className="cete_usage_progress" value={b.spent} max={b.limit} data-level={level} data-warn={ratio >= 80 || undefined} />
                      )}
                      <span className="cete_usage_limit_amount">
                        {b.period !== 'task' ? `${money(b.spent)} / ` : ''}{exact(b.limit)}
                      </span>
                      <span className="cete_chip" data-tone={b.block ? 'error' : undefined}>
                        {b.block ? t("Block at limit") : t("Alerts only")}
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
              void load({ budget: { scope, period, limit: Number(form.get('limit')), block: form.has('block') } }, t("Budget saved."))
            }}
          >
            <div className="cete_field">
              <span className="cete_label">{t("Budget scope")}</span>
              <CeteSelect
                ariaLabel={t("Budget scope")}
                value={scope}
                onChange={setScope}
                options={[
                  {
                    value: '*',
                    label: t("Global"),
                    sub: t("All agents and rooms combined"),
                    leading: (
                      <span className="cete_usage_lead"><Icon name="globe" size={15} /></span>
                    ),
                  },
                  ...bots.map(b => ({
                    value: b.id,
                    label: displayBotName(b.id, b.name),
                    sub: b.kind === 'room' ? t("Room · {count} members", { count: b.memberIds.length }) : (b.description || (b.mode === 'agent' ? 'Agent' : 'Chat')),
                    leading: avatarFor(b, 20),
                  })),
                ]}
              />
            </div>
            <div className="cete_field">
              <span className="cete_label">{t("Budget period")}</span>
              <CeteSelect
                ariaLabel={t("Budget period")}
                value={period}
                onChange={v => setPeriod(v as Budget['period'])}
                options={Object.entries(periods).map(([key, name]) => ({ value: key, label: name }))}
              />
            </div>
            <label className="cete_field">
              <span className="cete_label">{t("USD limit (0 to remove)")}</span>
              <input className="cete_input" type="number" min="0" step="any" required name="limit" defaultValue={budget?.limit} />
            </label>
            <div className="cete_usage_form_actions">
              <label className="cete_usage_check">
                <input type="checkbox" name="block" defaultChecked={budget?.block} />
                <span>{t("Block new calls at the limit")}</span>
              </label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {budget && <button type="button" className="cete_btn cete_btn_danger" disabled={busy}
                  onClick={() => void load({ budget: { scope, period, limit: 0, block: false } }, t("Budget saved."))}>{t("Remove budget")}</button>}
                <button className="cete_btn cete_btn_primary" disabled={busy}>{t("Save budget")}</button>
              </div>
            </div>
          </form>
        </section>
      )}

      {tab === 'pricing' && data && (
        <section className="cete_usage_box cete_usage_details_body" aria-label={t("Model prices")}>
          <p className="cete_usage_desc">{t("Official API estimates use UTC weekday peak rates without holiday adjustments. Overrides apply to future calls sharing the same route name.")}</p>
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
            <span className="cete_label">{t("usage::Model ID")}</span>
            <input
              className="cete_input cete_usage_mono"
              aria-label={t("usage::Model ID")}
              placeholder="custom/model"
              value={model}
              onChange={e => setModel(e.target.value)}
            />
          </label>
          <PriceForm model={model} price={price} busy={busy} onChange={change => void load(change, t("Pricing saved."))} />
        </section>
      )}
    </div>
  )
}
