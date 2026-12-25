import React from 'react'
import { ConfigPage, type ConfigPageForm } from './ConfigPage.tsx'
import { ensureCeteStyles } from './styles.ts'
import { CeteToolCard } from './ToolCard.tsx'
import { createDshIdentity, type AccountContext } from './dshIdentity.ts'
import { getLocale, installLocaleBridge } from './i18n.ts'
import { WorkbenchPanel } from './WorkbenchPanel.tsx'

export const name = 'dsh-cete'
export const inject = ['slots']

const PANEL_ID = 'cete'
const BUNDLE_NAME = 'dsh-cete'
const CONFIG_ENTRY_ID = 'cete'

const CETE_TOOL_NAMES = [
  'cete_status',
  'cete_bot_list',
  'cete_bot_manage',
  'cete_history',
  'cete_ask',
  'cete_ask_team',
  'cete_attachment_upload',
  'cete_attachment_download',
] as const

interface LayoutLike {
  selectPanel?: (id: string | null) => void
}

type ConfigFormMutationOp =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] }

interface ConfigFormSnapshotLike {
  readonly status: 'loading' | 'ready' | 'unavailable'
  readonly value?: Record<string, unknown>
  readonly base?: unknown
  readonly user?: unknown
  readonly revision?: number
  readonly writable: boolean
}

interface ConfigFormLike {
  getSnapshot: () => ConfigFormSnapshotLike
  subscribe: (listener: () => void) => () => void
  mutate: (ops: readonly ConfigFormMutationOp[], expectedRevision?: number) => Promise<boolean>
}

interface ConfigFormsLike {
  get: (entryId: string) => ConfigFormLike
}

interface SlotsLike {
  inject: (slotName: string, callback: () => unknown) => (() => void) | void
  register: (options: Record<string, unknown>, component: React.ComponentType<never>) => (() => void) | void
}

interface SubContextLike extends AccountContext {
  get?: (k: string) => unknown
  effect?: (fn: () => unknown, label?: string) => void
  layout?: LayoutLike
  configForms?: ConfigFormsLike
}

interface LocaleLike {
  getSnapshot: () => { active?: string }
  subscribe: (listener: () => void) => () => void
}

interface ClientContextLike {
  slots: SlotsLike
  get?: (k: string) => unknown
  configForms?: ConfigFormsLike
  locale?: LocaleLike
  effect?: (fn: () => unknown, label?: string) => void
  inject?: (deps: string[], callback: (subCtx: SubContextLike) => void) => void
}

const WHALE_BODY = 'M14.3 9.4c0 2.3-2.6 4.1-6.2 4.1-3 0-5-1.3-5.7-3.4L1.6 6.4l2.7 1.3C5.3 6 7.1 5.1 9.6 5.1c2.7 0 4.7 1.8 4.7 4.3Z'
const WHALE_SPOUT = 'M10.6 3.4c0-.9.6-1.5 1.5-1.7M10.6 3.4c0-.9-.6-1.5-1.5-1.7'
const CALF_TRANSFORM = 'translate(6.95 6.85) scale(0.58)'

// Two whales (mother + calf); the mask cuts a gap around the calf so the outlines stay legible at 16px.
function CeteSidebarIcon({ size = 16 }: { size?: number; active?: boolean }) {
  const maskId = `cete-pod-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      data-dsh-panel-entry="cete"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16">
          <rect width="16" height="16" fill="#fff" />
          <path transform={CALF_TRANSFORM} d={WHALE_BODY} fill="#000" stroke="#000" strokeWidth="5.862" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        <g transform="translate(-0.75 0.35) scale(0.84)" strokeWidth="1.607">
          <path d={WHALE_BODY} />
          <path d={WHALE_SPOUT} />
          <circle cx="11.2" cy="8.7" r="1.012" fill="currentColor" stroke="none" />
        </g>
      </g>
      <g transform={CALF_TRANSFORM} strokeWidth="2.328">
        <path d={WHALE_BODY} />
        <path d={WHALE_SPOUT} />
        <circle cx="11.2" cy="8.7" r="1.241" fill="currentColor" stroke="none" />
      </g>
    </svg>
  )
}

function registerSafe(ctx: ClientContextLike, fn: () => unknown, label: string): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(fn, label)
  } else {
    fn()
  }
}

export function apply(ctx: ClientContextLike): void {
  ensureCeteStyles()
  registerSafe(ctx, () => {
    try {
      const localeService = ctx.locale ?? (typeof ctx.get === 'function' ? ctx.get('locale') as LocaleLike | undefined : undefined)
      if (localeService && typeof localeService.getSnapshot === 'function' && typeof localeService.subscribe === 'function') {
        return installLocaleBridge({
          getLocale: () => String(localeService.getSnapshot()?.active ?? ''),
          subscribe: listener => localeService.subscribe(listener),
        })
      }
    } catch {
      // Hosts without a locale service use the default locale.
    }
    return installLocaleBridge()
  }, 'cete.locale')

  const identity = createDshIdentity(getLocale)
  try {
    ctx.inject?.(['accountUi', 'remote', 'remote.account'], identity.bind)
  } catch {
    // Account services are optional, including on API-key-only installations.
  }

  let layoutService: LayoutLike | null = null
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['layout'], (subCtx) => {
        layoutService = (typeof subCtx.get === 'function' ? subCtx.get('layout') : subCtx.layout) as LayoutLike | null
      })
    } catch {
      // Optional layout service
    }
  }

  let liveConfigForm: ConfigFormLike | null = null
  const configFormListeners = new Set<() => void>()
  const setLiveConfigForm = (nextForm: ConfigFormLike | null): void => {
    if (liveConfigForm === nextForm) return
    liveConfigForm = nextForm
    for (const listener of configFormListeners) {
      listener()
    }
  }
  const bindConfigFormsService = (service: ConfigFormsLike | null | undefined, scopeCtx?: SubContextLike): void => {
    const nextForm = typeof service?.get === 'function' ? service.get(CONFIG_ENTRY_ID) : null
    setLiveConfigForm(nextForm)
    if (nextForm && typeof scopeCtx?.effect === 'function') {
      scopeCtx.effect(() => () => {
        if (liveConfigForm === nextForm) setLiveConfigForm(null)
      }, 'dsh-cete: configForms')
    }
  }

  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['configForms'], (subCtx) => {
        const service = (typeof subCtx.get === 'function' ? subCtx.get('configForms') : subCtx.configForms) as ConfigFormsLike | null | undefined
        bindConfigFormsService(service, subCtx)
      })
    } catch {
      // Optional configForms service
    }
  } else {
    const service = (typeof ctx.get === 'function' ? ctx.get('configForms') : ctx.configForms) as ConfigFormsLike | null | undefined
    bindConfigFormsService(service)
  }

  const subscribeConfigForm = (listener: () => void): (() => void) => {
    let unsubscribeForm: (() => void) | null = null
    const bindCurrentForm = () => {
      unsubscribeForm?.()
      unsubscribeForm = liveConfigForm ? liveConfigForm.subscribe(listener) : null
    }
    bindCurrentForm()
    const onServiceChange = () => {
      bindCurrentForm()
      listener()
    }
    configFormListeners.add(onServiceChange)
    return () => {
      configFormListeners.delete(onServiceChange)
      unsubscribeForm?.()
      unsubscribeForm = null
    }
  }

  const getConfigFormSnapshot = (): ConfigFormSnapshotLike | null => (
    liveConfigForm ? liveConfigForm.getSnapshot() : null
  )

  const useAdaptedConfigForm = (overrideForm?: ConfigPageForm): ConfigPageForm | undefined => {
    const snapshot = React.useSyncExternalStore(
      subscribeConfigForm,
      getConfigFormSnapshot,
      getConfigFormSnapshot,
    )
    const activeForm = liveConfigForm
    return React.useMemo<ConfigPageForm | undefined>(() => {
      if (overrideForm) return overrideForm
      if (!activeForm || !snapshot || snapshot.status === 'unavailable') return undefined
      return {
        state: snapshot,
        mutate: (ops, expectedRevision) => activeForm.mutate(ops, expectedRevision),
      }
    }, [overrideForm, activeForm, snapshot])
  }

  // 1. Sidebar panel icon entry
  registerSafe(ctx, () => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 25,
    label: 'Cete',
  }, CeteSidebarIcon as React.ComponentType<never>)), 'dsh-cete: sidebar entry')

  // 2. Main native workbench panel (reuses the same reactive configForms binding)
  const BoundWorkbenchPanel = () => {
    const configForm = useAdaptedConfigForm()
    const viewer = React.useSyncExternalStore(identity.subscribe, identity.getSnapshot, identity.getSnapshot)
    return <WorkbenchPanel configForm={configForm} viewer={viewer} />
  }

  registerSafe(ctx, () => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
  }, BoundWorkbenchPanel as React.ComponentType<never>)), 'dsh-cete: main workbench')

  // 3. Plugin bundle detail configuration page (Settings / Plugins → dsh-cete)
  const BoundConfigPage = (props: { view?: 'summary' | 'page'; form?: ConfigPageForm }) => {
    const configForm = useAdaptedConfigForm(props.form)

    return (
      <ConfigPage
        showPreview
        view={props.view}
        form={configForm}
        openWorkbench={layoutService?.selectPanel ? () => layoutService?.selectPanel?.(PANEL_ID) : undefined}
      />
    )
  }

  registerSafe(ctx, () => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: BUNDLE_NAME,
  }, BoundConfigPage as React.ComponentType<never>)), 'dsh-cete: bundle config')

  // 4. Custom compact chat tool cards for all cete_* tools
  for (const toolName of CETE_TOOL_NAMES) {
    registerSafe(ctx, () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: toolName,
    }, CeteToolCard as React.ComponentType<never>)), `dsh-cete: toolview ${toolName}`)
  }
}
