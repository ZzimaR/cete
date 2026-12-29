/** Keyboard shortcuts for the whole workbench. A digit opens that row of the sidebar. */
export type Shortcut = 'find' | 'new' | 'settings' | number

export const shortcutDescriptions = [
  ['find', '查找智能体、会话和历史消息'], ['new', '新会话'], [1, '打开侧栏中的第 1 到 9 项'], ['settings', '设置'],
] as const satisfies readonly (readonly [Shortcut, string])[]

interface Platform { mac: boolean; desktop: boolean }

type KeyInput = Pick<KeyboardEvent, 'altKey' | 'code' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'>

const here = (): Platform => ({
  mac: typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform),
  desktop: typeof window !== 'undefined' && Boolean(window.ceteDesktop),
})

/** Browsers keep Ctrl+N and Ctrl+1–9 for windows and tabs, so a browser uses another modifier for those. */
const modifier = (reserved: boolean, { mac, desktop }: Platform) =>
  reserved && !desktop ? mac ? 'ctrl' : 'alt' : mac ? 'meta' : 'ctrl'

export function shortcutFor(event: KeyInput, platform = here()): Shortcut | undefined {
  if (event.shiftKey) return
  const held = [event.ctrlKey && 'ctrl', event.altKey && 'alt', event.metaKey && 'meta'].filter(Boolean).join('+')
  if (held === modifier(false, platform)) {
    if (event.code === 'KeyK') return 'find'
    if (event.key === ',' || event.code === 'Comma') return 'settings'
  }
  if (held === modifier(true, platform)) {
    if (event.code === 'KeyN') return 'new'
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
    if (digit) return Number(digit)
  }
}

export function shortcutKeys(shortcut: Shortcut, platform = here()) {
  const held = modifier(typeof shortcut === 'number' || shortcut === 'new', platform)
  const key = shortcut === 'find' ? 'K' : shortcut === 'new' ? 'N' : shortcut === 'settings' ? ',' : String(shortcut)
  if (platform.mac) return (held === 'meta' ? '⌘' : '⌃') + key
  return (held === 'alt' ? 'Alt+' : 'Ctrl+') + key
}

/** A tooltip that also names the shortcut. */
export const withKeys = (label: string, shortcut: Shortcut) => label + ' (' + shortcutKeys(shortcut) + ')'
