import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Language } from '@cete/contracts/language.ts'

interface Area { x: number; y: number; width: number; height: number }
export interface Placement { x?: number; y?: number; width: number; height: number; maximized: boolean }

export const minimum = { width: 420, height: 530 }
const usual = { width: 1290, height: 860 }

type Point = Pick<Area, 'x' | 'y'>

const inside = ({ x, y }: Point, box: Area) =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height

/** Only new progress across the gap extends the timeout. Jitter cannot keep a peek open. */
export function trackPeek(anchor: Point, panel: Area, now: number) {
  const distance = ({ x, y }: Point) => Math.hypot(
    Math.max(panel.x - x, x - panel.x - panel.width + 1, 0),
    Math.max(panel.y - y, y - panel.y - panel.height + 1, 0),
  )
  let closest = distance(anchor)
  let lastActive = now
  return (point: Point, tray: Area, time: number) => {
    const gap = distance(point)
    if (inside(point, tray) || Math.hypot(point.x - anchor.x, point.y - anchor.y) < 18 || gap === 0 || gap < closest) {
      closest = gap
      lastActive = time
    }
    return time - lastActive <= 620
  }
}

/** Right above the icon, or below it when the bar is at the top. Icons in the hidden area of Windows are no exception. */
export function placePeek(icon: Area, area: Area, { width, height }: Pick<Area, 'width' | 'height'>): Point {
  const gap = 8
  const clamp = (value: number, start: number, space: number) => {
    const margin = space >= 12 ? 6 : 0
    return Math.max(start + margin, Math.min(start + space - margin, value))
  }
  const above = icon.y + icon.height / 2 > area.y + area.height / 2
  return {
    x: clamp(Math.round(icon.x + (icon.width - width) / 2), area.x, area.width - width),
    y: clamp(above ? icon.y - height - gap : icon.y + icon.height + gap, area.y, area.height - height),
  }
}

/** The icon under the pointer. Some systems report no position for it, or an old one. */
export function iconAt(point: Point, reported: Area): Area {
  return inside(point, reported) ? reported : { x: point.x - 12, y: point.y - 12, width: 24, height: 24 }
}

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
  value: Partial<Placement> & { trayExplained?: boolean; languageOverride?: Language | null } = {}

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
