import type { Context } from '@deepseek-ai/cordis'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import { type CeteRuntime, createCeteFetchRoutes } from '@cete/core/host'

/**
 * Register all `/api/cete/*` routes on DSH's carrier-neutral `ctx.connection.fetch`
 * (works identically on Web and Electron Desktop `dsh-app://app/`, and degrades silently in CLI/headless).
 */
export function registerCeteRoutes(ctx: Context, runtime: CeteRuntime): void {
  const routes = createCeteFetchRoutes(runtime)

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection' as never], (connCtx: Context) => {
      const conn = (connCtx.get('connection' as never) as HostConnectionHandle | undefined)
      if (!conn?.fetch || typeof conn.fetch.register !== 'function') return
      const disposers = routes.map(route => conn.fetch.register(route))
      connCtx.effect(() => async () => {
        for (const dispose of disposers) {
          try { await dispose() } catch {}
        }
      }, 'dsh-cete: connection fetch routes')
    })
  }
}
