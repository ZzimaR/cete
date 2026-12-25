import type { ViewerIdentity } from './workbench/Viewer.tsx'

interface AccountState {
  view?: { status: string }
  failed?: boolean
}

export interface AccountContext {
  accountUi?: {
    getSnapshot(): AccountState
    clientMetadata(locale: string): unknown
  }
  remote?: { account?: {
    getProfile(metadata: unknown): Promise<{
      ok: boolean
      value?: { status: string; value?: { name?: unknown; avatarUrl?: unknown } } | null
    }>
  } }
  on?: (event: 'account-ui/change' | 'account-ui/refresh', handler: (state?: AccountState, reset?: boolean) => void) => void
  effect?: (setup: () => () => void, label: string) => void
}

function picture(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href
  } catch { /* Use the initial when a picture is unavailable. */ }
}

export function createDshIdentity(locale: () => string) {
  let viewer: ViewerIdentity | undefined
  const listeners = new Set<() => void>()
  let read: (() => void) | undefined
  let generation = 0
  function publish(next?: ViewerIdentity) {
    viewer = next
    for (const listener of listeners) listener()
  }
  function bind(ctx: AccountContext) {
    const ui = ctx.accountUi
    const account = ctx.remote?.account
    if (!ui || !account?.getProfile || !ctx.on || !ctx.effect) return
    let active = true
    let signedIn = false
    const refresh = async () => {
      if (!active || !listeners.size) return
      const request = ++generation
      signedIn = false
      publish()
      try {
        const state = ui.getSnapshot()
        if (state.failed || state.view?.status !== 'credential-stored') return
        signedIn = true
        const response = await account.getProfile(ui.clientMetadata(locale()))
        if (request !== generation || !active || !response.ok || response.value?.status !== 'ready') return
        const profile = response.value.value
        const name = typeof profile?.name === 'string' ? profile.name.trim() : ''
        const avatarUrl = picture(profile?.avatarUrl)
        if (name || avatarUrl) publish({ name: name || undefined, avatarUrl, source: 'DeepSeek' })
      } catch { /* Older hosts and offline accounts use the local profile. */ }
    }
    ctx.on('account-ui/change', (state, reset) => {
      if (!active) return
      if (!state || state.failed || state.view?.status !== 'credential-stored') {
        signedIn = false
        generation++
        publish()
      } else if (reset || !signedIn) void refresh()
    })
    ctx.on('account-ui/refresh', refresh)
    ctx.effect(() => {
      read = refresh
      void refresh()
      return () => {
        active = false
        if (read !== refresh) return
        read = undefined
        generation++
        publish()
      }
    }, 'dsh-cete: viewer identity')
  }
  return {
    bind,
    getSnapshot: () => viewer,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) read?.()
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          generation++
          viewer = undefined
        }
      }
    },
  }
}
