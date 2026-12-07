import React from 'react'
import { ConfigPage, type ConfigPageForm } from './ConfigPage.tsx'
import { ensureCeteStyles } from './styles.ts'
import { CeteToolCard } from './ToolCard.tsx'
import { WorkbenchPanel } from './WorkbenchPanel.tsx'

export const name = 'dsh-cete'
export const inject = ['slots']

const PANEL_ID = 'cete'
const BUNDLE_NAME = 'dsh-cete'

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

interface SlotsLike {
  inject: (slotName: string, callback: () => unknown) => (() => void) | void
  register: (options: Record<string, unknown>, component: React.ComponentType<never>) => (() => void) | void
}

interface ClientContextLike {
  slots: SlotsLike
  effect?: (fn: () => unknown, label?: string) => void
  inject?: (deps: string[], callback: (subCtx: { get?: (k: string) => unknown; layout?: LayoutLike }) => void) => void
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

  // 1. Sidebar panel icon entry
  registerSafe(ctx, () => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 25,
    label: 'Cete',
  }, CeteSidebarIcon as React.ComponentType<never>)), 'dsh-cete: sidebar entry')

  // 2. Main native workbench panel
  registerSafe(ctx, () => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
  }, WorkbenchPanel as React.ComponentType<never>)), 'dsh-cete: main workbench')

  // 3. Plugin bundle detail configuration page (Settings / Plugins → dsh-cete)
  const BoundConfigPage = (props: { view?: 'summary' | 'page'; form?: ConfigPageForm }) => (
    <ConfigPage
      view={props.view}
      form={props.form}
      openWorkbench={layoutService?.selectPanel ? () => layoutService?.selectPanel?.(PANEL_ID) : undefined}
    />
  )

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
