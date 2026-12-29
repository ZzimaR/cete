import type { Budget, Price, UsageChange, UsageReport, Totals, Breakdown } from '@cete/contracts/usage.ts'
import type { CeteTaskInboxService } from './tasks/service.ts'
import type { ResolvedRoute } from './model-routing.ts'
import { CeteError } from './errors.ts'

type Scope = { session?: string; bot?: string; room?: string; task?: string; kind: string }
type Counts = { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }
export type Meter = (provider?: string) => (counts?: Counts) => void

const day = (date: Date) => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10)
const validKey = (value: unknown): value is string => typeof value === 'string' && !!value.trim() && value.length <= 512
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9
const tokens = (value?: number) => Number.isSafeInteger(value) && value! > 0 ? value! : 0

// USD per million tokens. Weekday peak windows in UTC, excluding holiday adjustments.
export function officialPrice(model: string, now: Date): Price | undefined {
  const hour = now.getUTCHours()
  const peak = now.getUTCDay() % 6 !== 0 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10))
  const scale = peak ? 2 : 1
  if (['deepseek-official/deepseek-flash', 'deepseek-official/deepseek-v4-flash', 'deepseek-official/deepseek-v4-flash-vision-exp'].includes(model))
    return { model, input: .15 * scale, cached: .003 * scale, output: .6 * scale }
  if (model === 'deepseek-official/deepseek-v4-pro')
    return { model, input: .66 * scale, cached: .022 * scale, output: 1.98 * scale }
}

const totals = `COALESCE(SUM(input),0) input, COALESCE(SUM(cached),0) cached, COALESCE(SUM(output),0) output,
  COALESCE(SUM(cost),0) cost, COALESCE(SUM(saved),0) saved, COUNT(*) calls,
  COUNT(*) FILTER (WHERE cost IS NULL) unknown, COALESCE(SUM(missing),0) missing`

export class UsageLedger {
  private readonly db
  private readonly tasks: CeteTaskInboxService
  constructor(tasks: CeteTaskInboxService) {
    this.tasks = tasks
    this.db = tasks.database
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cete_usage (
        day TEXT, bot TEXT, room TEXT, task TEXT, chain TEXT, kind TEXT, model TEXT,
        input INTEGER, cached INTEGER, output INTEGER, cost REAL, saved REAL, missing INTEGER
      );
      CREATE INDEX IF NOT EXISTS usage_day ON cete_usage(day);
      CREATE INDEX IF NOT EXISTS usage_task ON cete_usage(task);
      CREATE TABLE IF NOT EXISTS cete_prices (model TEXT PRIMARY KEY, input REAL, cached REAL, output REAL);
      CREATE TABLE IF NOT EXISTS cete_budgets (scope TEXT, period TEXT, cap REAL, block INTEGER, PRIMARY KEY(scope,period));
      CREATE TABLE IF NOT EXISTS cete_alerts (scope TEXT, period TEXT, window TEXT, level INTEGER, PRIMARY KEY(scope,period,window,level));
    `)
    tasks.transaction(() => {
      const columns = this.db.prepare('PRAGMA table_info(cete_usage)').all().map(row => row.name)
      if (!columns.includes('session')) this.db.exec('ALTER TABLE cete_usage ADD COLUMN session TEXT')
      if (!columns.includes('started')) this.db.exec('ALTER TABLE cete_usage ADD COLUMN started INTEGER')
    })
  }

  change(change: UsageChange) {
    const invalid = () => new CeteError('用量设置无效。', 'CETE_INVALID_ARGS')
    if (!change || typeof change !== 'object') throw invalid()
    if ('budget' in change) {
      const b = change.budget
      if (!b || !validKey(b.scope) || !['day','month','task'].includes(b.period)
        || !amount(b.limit) || typeof b.block !== 'boolean') throw invalid()
      if (!b.limit) this.db.prepare('DELETE FROM cete_budgets WHERE scope=? AND period=?').run(b.scope,b.period)
      else this.db.prepare('INSERT OR REPLACE INTO cete_budgets VALUES(?,?,?,?)').run(b.scope,b.period,b.limit,+b.block)
    } else if ('price' in change) {
      const p = change.price
      if (!p || !validKey(p.model) || ![p.input,p.cached,p.output].every(amount)) throw invalid()
      this.db.prepare('INSERT OR REPLACE INTO cete_prices VALUES(?,?,?,?)').run(p.model,p.input,p.cached,p.output)
    } else if ('removePrice' in change && validKey(change.removePrice)) {
      this.db.prepare('DELETE FROM cete_prices WHERE model=?').run(change.removePrice)
    } else throw invalid()
  }

  private budgets() {
    return this.db.prepare('SELECT scope, period, cap AS "limit", block FROM cete_budgets').all()
      .map(row => ({ ...row, block: Boolean(row.block) }) as Budget)
  }

  private spent(b: Budget, window: string) {
    const time = b.period === 'task' ? 'task=?' : b.period === 'day' ? 'day=?' : 'day BETWEEN ? AND ?'
    const filter = b.scope === '*' ? '' : ' AND (bot=? OR room=?)'
    const args = b.period === 'month' ? [window + '-01', window + '-31'] : [window]
    if (b.scope !== '*') args.push(b.scope,b.scope)
    return Number(this.db.prepare('SELECT SUM(cost) n FROM cete_usage WHERE ' + time + filter).get(...args)?.n ?? 0)
  }

  meter(route: ResolvedRoute, scope: Scope): Meter {
    return (provider = route.provider) => {
      const now = new Date()
      const date = day(now)
      const model = provider + '/' + route.model
      const price = this.db.prepare('SELECT * FROM cete_prices WHERE model=?').get(model) as Price | undefined ?? officialPrice(model, now)
      const limits = this.budgets().filter(b => (b.scope === '*' || b.scope === scope.bot || b.scope === scope.room)
        && (b.period !== 'task' || scope.task)).map(b => ({
          b, window: b.period === 'task' ? scope.task! : b.period === 'day' ? date : date.slice(0,7),
        }))
      for (const { b, window } of limits) {
        if (b.block && this.spent(b,window) >= b.limit) throw new CeteError('已达到费用预算，请在用量中心调整。', 'CETE_RUN_FAILED')
      }
      const chain = scope.task && this.tasks.getTask(scope.task)?.chainId
      return counts => {
        const input = tokens(counts?.inputTokens) + tokens(counts?.cacheWriteTokens)
        const cached = tokens(counts?.cacheReadTokens)
        const output = tokens(counts?.outputTokens)
        const missing = counts?.inputTokens == null || counts?.outputTokens == null
        const cost = price && !missing ? (input*price.input + cached*price.cached + output*price.output)/1e6 : null
        const saved = price && !missing ? cached * (price.input-price.cached)/1e6 : 0
        this.db.prepare('INSERT INTO cete_usage (day,bot,room,task,chain,kind,model,input,cached,output,cost,saved,missing,session,started) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(date,scope.bot ?? '',scope.room ?? '',scope.task ?? '',chain ?? '',scope.kind,model,input,cached,output,cost,saved,+missing,scope.session ?? null,now.getTime())
        for (const { b, window } of limits) {
          const ratio = this.spent(b,window) / b.limit
          if (ratio < .8) continue
          const level = ratio >= 1 ? 100 : 80
          if (this.db.prepare('INSERT OR IGNORE INTO cete_alerts VALUES(?,?,?,?)').run(b.scope,b.period,window,level).changes) {
            this.tasks.inbox.push({ kind: 'note', title: '费用预算已达 ' + level + '%',
              body: [b.scope === '*' ? '全局' : b.scope, window, 'USD ' + b.limit].join(' · ') })
          }
        }
      }
    }
  }

  report(range: string | null): UsageReport {
    const now = new Date()
    const date = day(now)
    const start = new Date(now)
    start.setDate(start.getDate() - 364)
    now.setDate(now.getDate() - (now.getDay()+6)%7)
    const exact = range && /^\d{4}-\d{2}-\d{2}$/.test(range) ? range : undefined
    const since = exact ?? (range === 'all' ? '' : range === 'today' ? date : range === 'week' ? day(now) : date.slice(0,7))
    const until = exact ?? (range === 'all' ? '9999-12-31' : date)
    const groups = {} as UsageReport['groups']
    for (const key of ['day','model','bot','room','task','chain','kind','session'] as const) {
      const order = key === 'day' ? 'day DESC LIMIT 30' : 'SUM(input+cached+output) DESC LIMIT 100'
      groups[key] = this.db.prepare(`SELECT ${key} label, ${totals} FROM cete_usage
        WHERE day BETWEEN ? AND ? AND ${key}!='' GROUP BY ${key} ORDER BY ${order}`).all(since,until) as Breakdown[]
    }
    return {
      totals: this.db.prepare('SELECT ' + totals + ' FROM cete_usage WHERE day BETWEEN ? AND ?').get(since,until) as Totals,
      groups,
      today: date,
      legacyDates: !!this.db.prepare('SELECT 1 FROM cete_usage WHERE started IS NULL LIMIT 1').get(),
      firstSessionDay: this.db.prepare('SELECT day FROM cete_usage WHERE session IS NOT NULL ORDER BY day LIMIT 1').get()?.day as string | undefined,
      calendar: this.db.prepare('SELECT day, SUM(input+cached+output) tokens FROM cete_usage WHERE day BETWEEN ? AND ? GROUP BY day')
        .all(day(start),date) as UsageReport['calendar'],
      trend: groups.day.length ? this.db.prepare('SELECT day, model, SUM(input+cached+output) tokens FROM cete_usage WHERE day BETWEEN ? AND ? GROUP BY day,model')
        .all(groups.day.at(-1)!.label,until) as UsageReport['trend'] : [],
      topModels: this.db.prepare('SELECT model FROM cete_usage WHERE day BETWEEN ? AND ? GROUP BY model ORDER BY SUM(input+cached+output) DESC, model LIMIT 5')
        .all(day(start),date).map(row => String(row.model)),
      prices: this.db.prepare('SELECT * FROM cete_prices').all() as Price[],
      budgets: this.budgets().map(b => ({ ...b, spent: b.period === 'task' ? 0 : this.spent(b,b.period === 'day' ? date : date.slice(0,7)) })),
    }
  }
}
