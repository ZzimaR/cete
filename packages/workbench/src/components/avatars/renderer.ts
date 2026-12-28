import { getPreset, OUTLINE, SPOUT, type AvatarPreset } from './presets.ts'
import { rigFor, type AvatarClipName, type EyeMood, type FrameSpec, type Poses, type Rig } from './motion.ts'

export interface ColorPath { c: string; d: string }
export interface SpriteFrame { ms: number; paths: ColorPath[] }
export interface SpriteClip { enter: SpriteFrame[]; loop: SpriteFrame[]; still: SpriteFrame }

const N = 16
// Leave a single pixel of overscan for tails and fins on translated poses.
// The 16px viewBox stays centered, and the tile provides the surrounding gutter.
const BLEED = 1
const EXTENT = N + 2 * BLEED
const FX_COLORS: Record<string, string> = { ...SPOUT, Y: 'var(--cete-spark, #ffe680)', I: '#3b3054', W: '#ffffff' }

// ── Composition ──────────────────────────────────────────────────────────────

const isBody = (c: string | undefined) => c !== undefined && c !== '.'
const isSkinLike = (c: string | undefined) => c !== undefined && !'.KEWPSs'.includes(c)

interface Eye { x0: number; y0: number; x1: number; y1: number; skin: string }

function findEyes(g: string[][]): Eye[] {
  const seen = new Set<number>()
  const eyes: Eye[] = []
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (g[y]![x] !== 'E' || seen.has(y * N + x)) continue
    const stack: [number, number][] = [[x, y]]
    const cells: [number, number][] = []
    seen.add(y * N + x)
    while (stack.length) {
      const [cx, cy] = stack.pop()!
      cells.push([cx, cy])
      for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as const) {
        const c = g[ny]?.[nx]
        if ((c === 'E' || c === 'W') && !seen.has(ny * N + nx)) { seen.add(ny * N + nx); stack.push([nx, ny]) }
      }
    }
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1])
    const eye = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), skin: 'B' }
    if (eye.x1 - eye.x0 > 1 || eye.y1 - eye.y0 > 1) continue
    const count = new Map<string, number>()
    for (let yy = eye.y0 - 1; yy <= eye.y1 + 1; yy++) for (let xx = eye.x0 - 1; xx <= eye.x1 + 1; xx++) {
      const c = g[yy]?.[xx]
      if (isSkinLike(c)) count.set(c!, (count.get(c!) ?? 0) + 1)
    }
    eye.skin = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'B'
    eyes.push(eye)
  }
  return eyes
}

function applyEye(g: string[][], e: Eye, mood: EyeMood) {
  const get = (x: number, y: number) => g[y]?.[x]
  const set = (x: number, y: number, c: string) => { if (isBody(get(x, y))) g[y]![x] = c }
  const skinAt = (x: number, y: number) => isSkinLike(get(x, y))
  const { x0, y0, x1, y1, skin } = e
  if (x0 === x1 && y0 === y1) {
    const x = x0, y = y0
    if (mood === 'blink') set(x, y, skin)
    else if (mood === 'up' && skinAt(x, y - 1)) { set(x, y - 1, 'E'); set(x, y, skin) }
    else if (mood === 'happy') {
      set(x, y, skin)
      for (const [hx, hy] of [[x - 1, y], [x, y - 1], [x + 1, y]] as const) if (skinAt(hx, hy)) set(hx, hy, 'E')
    } else if (mood === 'x') {
      for (const [hx, hy] of [[x - 1, y - 1], [x + 1, y - 1], [x - 1, y + 1], [x + 1, y + 1]] as const) if (skinAt(hx, hy)) set(hx, hy, 'E')
    }
    return
  }
  if (x1 - x0 !== 1 || y1 - y0 !== 1) return
  const top = [get(x0, y0)!, get(x1, y0)!]
  const bottom = [get(x0, y1)!, get(x1, y1)!]
  const row = (y: number, a: string, b: string) => { set(x0, y, a); set(x1, y, b) }
  switch (mood) {
    case 'blink': row(y0, skin, skin); row(y1, 'E', 'E'); break
    case 'half': row(y0, 'K', 'K'); row(y1, 'E', 'E'); break
    case 'up':
      if (skinAt(x0, y0 - 1) && skinAt(x1, y0 - 1)) { row(y0 - 1, top[0]!, top[1]!); row(y0, bottom[0]!, bottom[1]!); row(y1, skin, skin) }
      break
    case 'happy':
      row(y0, 'E', 'E'); row(y1, skin, skin)
      if (skinAt(x0 - 1, y1)) set(x0 - 1, y1, 'E')
      if (skinAt(x1 + 1, y1)) set(x1 + 1, y1, 'E')
      break
    case 'x':
      row(y0, skin, skin); row(y1, skin, skin)
      for (const [hx, hy] of [[x0 - 1, y0 - 1], [x0 + 1, y0 - 1], [x0, y0], [x0 - 1, y0 + 1], [x0 + 1, y0 + 1]] as const) set(hx, hy, 'E')
      break
    default: break
  }
}

function applyPoses(g: string[][], poses: Poses | undefined, names: string | undefined) {
  if (!names) return
  for (const name of names.split('+')) {
    if (!name) continue
    const rows = poses?.[name]
    if (!rows) throw new Error(`Unknown avatar pose: ${name}`)
    for (const [k, row] of Object.entries(rows)) {
      const line = g[Number(k)]
      if (!line || row.length > N) throw new Error(`Bad avatar pose row: ${name}:${k}`)
      for (let x = 0; x < row.length; x++) if (row[x] !== '?') line[x] = row[x]!
    }
  }
}

/** Composes one frame into a padded grid of palette keys (`.` is empty). */
function composeGrid(preset: AvatarPreset, rig: Rig, spec: FrameSpec): string[][] {
  const g = preset.sprite.map(row => row.padEnd(N, '.').split(''))
  if (!spec.deco) for (const row of g) for (let x = 0; x < N; x++) if (row[x] === 'S' || row[x] === 's') row[x] = '.'
  applyPoses(g, rig.poses, spec.pose)
  if (spec.eye && spec.eye !== 'open') for (const eye of findEyes(g)) applyEye(g, eye, spec.eye)
  if (spec.tint) for (const row of g) for (let x = 0; x < N; x++) row[x] = spec.tint[row[x]!] ?? row[x]!

  const out = Array.from({ length: EXTENT }, () => Array<string>(EXTENT).fill('.'))
  const dx = spec.dx ?? 0, dy = spec.dy ?? 0
  const put = (x: number, y: number, c: string) => {
    if (x >= -BLEED && x < N + BLEED && y >= -BLEED && y < N + BLEED) out[y + BLEED]![x + BLEED] = c
  }
  const members = rig.members ?? []
  const layers: [number, number, string, number][][] = Array.from({ length: members.length + 1 }, () => [])
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = g[y]![x]!
    if (c === '.') continue
    const m = members.findIndex(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
    layers[m + 1]!.push([x, y, c, m])
  }
  for (const layer of layers) for (const [x, y, c, m] of layer) {
    const [ox, oy] = m >= 0 ? spec.parts?.[m] ?? [0, 0] : [0, 0]
    const rect = members[m]
    let nx = x + ox
    if (rect?.[4]) nx = rect[0] + ((((nx - rect[0]) % (rect[2] - rect[0] + 1)) + (rect[2] - rect[0] + 1)) % (rect[2] - rect[0] + 1))
    put(nx + dx, y + oy + dy, c)
  }
  for (const [x, y, c] of spec.fx ?? []) {
    const px = x + dx, py = y + dy
    if (px < 0 || px >= N || py < 0 || py >= N) continue
    if (c === 'W' || out[py + BLEED]![px + BLEED] === '.') put(px, py, c)
  }
  return out
}

function toPaths(grid: string[][], palette: Record<string, string>): ColorPath[] {
  const byColor = new Map<string, string>()
  grid.forEach((row, y) => {
    let x = 0
    while (x < EXTENT) {
      const c = row[x]!
      if (c === '.') { x++; continue }
      let w = 1
      while (x + w < EXTENT && row[x + w] === c) w++
      const color = palette[c] ?? FX_COLORS[c] ?? (c === 'K' ? OUTLINE : '#ff00ff')
      byColor.set(color, `${byColor.get(color) ?? ''}M${x - BLEED} ${y - BLEED}h${w}v1h-${w}z`)
      x += w
    }
  })
  return [...byColor].map(([c, d]) => ({ c, d }))
}

const rigCache = new Map<string, Rig>()
const clipCache = new Map<string, SpriteClip>()

function rigOf(id: string): Rig {
  let rig = rigCache.get(id)
  if (!rig) { rig = rigFor(id); rigCache.set(id, rig) }
  return rig
}

/** Compiled frames for one preset clip; cue clips (`done`/`error`) have an empty loop. */
export function avatarClip(presetId: string, name: AvatarClipName): SpriteClip {
  const key = `${presetId}:${name}`
  const hit = clipCache.get(key)
  if (hit) return hit
  const preset = getPreset(presetId)
  if (!preset) throw new Error(`Unknown avatar preset: ${presetId}`)
  const rig = rigOf(presetId)
  const spec = rig.clips[name]
  const frame = (s: FrameSpec): SpriteFrame => ({ ms: s.ms, paths: toPaths(composeGrid(preset, rig, s), preset.palette) })
  const clip: SpriteClip = { enter: spec.enter.map(frame), loop: spec.loop.map(frame), still: frame(spec.still) }
  clipCache.set(key, clip)
  return clip
}
