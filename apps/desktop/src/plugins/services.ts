import { planFor, quotaPlan, planList, planConnected, type PlanId } from '@cete/contracts/plans.ts'
import type { PlanAction, PlanResult, PlanStates } from '@cete/contracts/desktop.ts'
import { groupAcpModels } from '../runtime/acp.ts'
import { planHost, type PlanHost, type PlanService } from './index.ts'
import { startBackend, type Backend } from './backend.ts'
import type { Installed, PlanChannel } from './channel.ts'
import { createQuotaHub } from './quota.ts'

/** User choices and credentials stay outside the application installation. */
export class PlanServices {
  private active = new Map<PlanId, PlanService>()
  private pending = new Map<string, number>()
  private start: (pkg: Installed) => Promise<Backend>
  private channel: PlanChannel
  private backends = new Map<PlanId, Backend>()
  private usage = createQuotaHub([])

  constructor(profile: string, host: Omit<PlanHost, 'file' | 'group'>, channel: PlanChannel, entry: string) {
    this.channel = channel
    this.start = pkg => startBackend(entry, pkg, planHost(pkg.manifest.id, profile, host, groupAcpModels))
  }
  async restore() {
    await Promise.all(planList().map(async ({ id }) => {
      const pkg = this.channel.get(id)
      if (!pkg) return
      try { this.activate(id, await this.start(pkg)) }
      catch { console.warn('Plan startup failed', id) }
    }))
  }
  private activate(id: PlanId, backend: Backend) {
    this.backends.set(id, backend)
    this.active.set(id, backend.service)
    this.resetUsage()
  }
  private resetUsage() {
    this.usage = createQuotaHub([...this.backends.values()].map(backend => backend.pkg.quota))
  }
  close() {
    for (const backend of this.backends.values()) backend.stop()
    this.active.clear()
    this.backends.clear()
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

  async setInstalled(id: PlanId, install: boolean) {
    if (this.pending.has(id) || !planFor(id)) throw Error('Unavailable plan')
    const previous = this.active.get(id)?.status()
    if (previous?.active || previous?.connected || previous?.accounts?.some(account => account.signedIn)) throw Error('Disconnect first')
    this.pending.set(id, 1)
    let backend: Backend | undefined
    try {
      if (install) {
        await this.channel.install(id, async pkg => { backend = await this.start(pkg) })
        this.activate(id, backend!)
      } else {
        this.channel.uninstall(id)
        this.backends.get(id)?.stop()
        this.backends.delete(id)
        this.active.delete(id)
        this.resetUsage()
      }
    } catch (error) { backend?.stop(); throw error }
    finally { this.pending.delete(id) }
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
