import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { planFor, quotaPlan, planList, planConnected, type PlanId } from '@cete/contracts/plans.ts'
import type { PlanAction, PlanResult, PlanStates } from '@cete/contracts/desktop.ts'
import { groupAcpModels } from '../runtime/acp.ts'
import { planFile, planHost, planPackage, type PlanHost, type PlanService } from './index.ts'
import { createQuotaHub } from './quota.ts'

/** User choices and credentials stay outside the application installation. */
export class PlanServices {
  private active = new Map<PlanId, PlanService>()
  private choices = new Map<string, boolean>()
  private pending = new Map<string, number>()
  private file: string
  private start: (id: PlanId) => PlanService
  private usage = createQuotaHub([])
  private locked = false

  private resetUsage() {
    this.usage = createQuotaHub([...this.active.keys()].map(id => planPackage(id)!.quota))
  }

  constructor(profile: string, host: Omit<PlanHost, 'file' | 'group'>) {
    this.file = join(profile, 'plan-installations.json')
    this.start = id => {
      const context = planHost(id, profile, host, groupAcpModels)
      const open = context.open
      context.open = async url => {
        const target = new URL(url)
        if (target.protocol !== 'https:' || target.username || target.password) throw Error('Invalid authorization URL')
        await open(url)
      }
      return planPackage(id)!.activate(context)
    }
    if (existsSync(this.file)) {
      try {
        const choices = JSON.parse(readFileSync(this.file, 'utf8'))
        if (!choices || typeof choices !== 'object' || Array.isArray(choices)
            || Object.values(choices).some(value => typeof value !== 'boolean')) throw Error()
        this.choices = new Map(Object.entries(choices))
      } catch { this.locked = true; return }
    }
    for (const plan of planList()) {
      const installed = this.choices.get(plan.id) ?? (plan.legacyProfile && existsSync(planFile(profile, plan)))
      if (!installed) continue
      try { this.active.set(plan.id, this.start(plan.id)) }
      catch { console.warn('Plan startup failed', plan.id) }
    }
    this.resetUsage()
  }

  states(): PlanStates {
    return Object.fromEntries([...this.active].map(([id, service]) => [id, service.status()]))
  }
  entries() { return this.active.entries() }
  service(id: string) {
    const plan = planFor(id)
    return plan && this.active.get(plan.id)
  }
  limits(source: unknown) {
    const plan = typeof source === 'string' && quotaPlan(source)
    if (!plan || !planConnected(this.active.get(plan.id)?.status())) return
    return this.usage(source)
  }

  setInstalled(id: PlanId, install: boolean) {
    if (this.locked || this.pending.has(id) || !planFor(id)) throw Error('Unavailable plan')
    if (install === this.active.has(id)) return
    const previous = this.active.get(id)?.status()
    if (previous?.active || previous?.connected || previous?.accounts?.some(account => account.signedIn)) throw Error('Disconnect first')
    const next = new Map(this.choices)
    const service = install ? this.start(id) : undefined
    next.set(id, install)
    writeFileSync(this.file + '.tmp', JSON.stringify(Object.fromEntries(next)), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.choices = next
    if (service) this.active.set(id, service)
    else this.active.delete(id)
    this.resetUsage()
  }

  async manage(id: PlanId, action: PlanAction): Promise<PlanResult> {
    const service = this.active.get(id)
    const allowed = planFor(id)?.mode === 'local' ? ['connect', 'refresh', 'disconnect'] : ['login', 'select', 'logout', 'cancel']
    if (!service || !action || !allowed.includes(action.kind)) return 'failed'
    this.pending.set(id, (this.pending.get(id) ?? 0) + 1)
    try {
      const result = await service.manage(action)
      this.resetUsage()
      return this.active.get(id) === service ? result : 'failed'
    } catch { return 'error' }
    finally {
      const count = this.pending.get(id)! - 1
      if (count) this.pending.set(id, count)
      else this.pending.delete(id)
    }
  }
}
