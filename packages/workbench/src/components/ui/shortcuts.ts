/** Keyboard shortcuts for the whole workbench. A digit opens that row of the sidebar. */
export type Shortcut = 'find' | 'new' | 'settings' | number

export const shortcutDescriptions = [
  ['find', 'Find agents, sessions and messages'], ['new', 'New session'], [1, 'Open item 1 to 9 in the sidebar'], ['settings', 'Settings'],
] as const satisfies readonly (readonly [Shortcut, string])[]

type KeyInput = Pick<KeyboardEvent, 'altKey' | 'code' | 'ctrlKey' | 'key' | 'metaKey' | 'shiftKey'>

export const onMac = () => typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

export function shortcutFor(event: KeyInput, mac = onMac()): Shortcut | undefined {
  if (event.shiftKey || event.altKey || event.ctrlKey === mac || event.metaKey !== mac) return
  if (event.code === 'KeyK') return 'find'
  if (event.code === 'KeyN') return 'new'
  if (event.key === ',' || event.code === 'Comma') return 'settings'
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
  if (digit) return Number(digit)
}

export function shortcutKeys(shortcut: Shortcut, mac = onMac()) {
  const key = shortcut === 'find' ? 'K' : shortcut === 'new' ? 'N' : shortcut === 'settings' ? ',' : String(shortcut)
  return (mac ? '⌘' : 'Ctrl+') + key
}

/** A tooltip that also names the shortcut. */
export const withKeys = (label: string, shortcut: Shortcut) => label + ' (' + shortcutKeys(shortcut) + ')'
