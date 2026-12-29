import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface Area { x: number; y: number; width: number; height: number }
export interface Placement { x?: number; y?: number; width: number; height: number; maximized: boolean }

export const minimum = { width: 420, height: 530 }
const usual = { width: 1290, height: 860 }

/** Reopens the window where it was, unless that screen is gone or too small. `areas` starts with the main screen. */
export function placeWindow(saved: Partial<Placement> | undefined, areas: Area[]): Placement {
  const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined
  const [x, y] = [number(saved?.x), number(saved?.y)]
  const wanted = {
    width: Math.max(minimum.width, number(saved?.width) ?? usual.width),
    height: Math.max(minimum.height, number(saved?.height) ?? usual.height),
  }
  // Enough of the title bar has to be reachable to drag the window.
  const home = x === undefined || y === undefined ? undefined : areas.find(area =>
    Math.min(x + wanted.width, area.x + area.width) - Math.max(x, area.x) >= 160 && y >= area.y - 8 && y <= area.y + area.height - 60)
  const area = home ?? areas[0]
  const size = {
    width: Math.min(wanted.width, area?.width ?? wanted.width),
    height: Math.min(wanted.height, area?.height ?? wanted.height),
  }
  return { ...(home && { x, y }), ...size, maximized: saved?.maximized === true }
}

/** What the window remembers between launches. Losing it only costs the position, so problems are ignored. */
export class WindowMemory {
  private file: string
  value: Partial<Placement> & { trayExplained?: boolean } = {}

  constructor(folder: string) {
    this.file = join(folder, 'window.json')
    try {
      const saved: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (saved && typeof saved === 'object') this.value = saved
    } catch { /* The first launch, or a damaged file. */ }
  }

  save(patch: WindowMemory['value']) {
    this.value = { ...this.value, ...patch }
    try { writeFileSync(this.file, JSON.stringify(this.value)) } catch { /* Try again next time. */ }
  }
}
