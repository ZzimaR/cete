import React from 'react'
import { GROUP_AVATAR_PRESETS } from '../shared/avatars.ts'

/**
 * Pixel-art sea-creature avatars (16×16 sprites) for Cete bots.
 *
 * Sprite legend (shared by every preset):
 *   .  transparent        K  outline
 *   B  body               D  body shade / spots
 *   L  belly              G  belly grooves / detail
 *   H  highlight          W  white (eye highlight / patches / teeth)
 *   E  eye pupil          P  cheek blush
 *   T  tentacles / tusk   S s  spout or bubbles (only visible while thinking)
 *
 * Eye pixels (E, plus a W directly adjacent to an E) get an eyelid overlay so the
 * creature can blink; S/s pixels form the "thinking" spout; T pixels on jellyfish /
 * octopus sway.
 */

export type AvatarState = 'idle' | 'thinking' | 'working'

export interface AvatarPreset {
  id: string
  name: string
  /** Suggested tile background colour when the preset is picked. */
  color: string
  palette: Record<string, string>
  /** Whether T pixels should sway (tentacles) rather than stay still (tusk). */
  sway?: boolean
  /** Whether the creature's body is very dark and needs extra contrast on dark tiles. */
  darkBody?: boolean
  sprite: string[]
}

const OUTLINE = '#0b1020'
const SPOUT = { S: '#9be7ff', s: '#e8fbff' }

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'blue-whale',
    name: '蓝鲸',
    color: '#1e3a8a',
    palette: { K: OUTLINE, B: '#4d6bfe', D: '#3550d8', L: '#c9d6ff', G: '#8fa6ff', W: '#ffffff', E: OUTLINE, P: '#ff9ec7', ...SPOUT },
    sprite: [
      '................',
      '..........s..s..',
      '...........SS...',
      '...........SS...',
      '......KKKKKK....',
      '....KKDDDDDDKK..',
      'K..KDDBBBBBBBDK.',
      'KKKDBBBBBBBBBBBK',
      'KBKBBBBBBBBWEBBK',
      'KBBBBBBBBBBEEBBK',
      '.KBBBBBBBBBBBBPK',
      '..KBLLLLLLLLLLBK',
      '...KLGLGLGLGLLK.',
      '....KKLLLLLLKK..',
      '......KKKKKK....',
      '................',
    ],
  },
  {
    id: 'sperm-whale',
    name: '抹香鲸',
    color: '#334155',
    palette: { K: OUTLINE, B: '#7486a8', D: '#5b6b8a', L: '#b9c4d8', G: '#566685', W: '#ffffff', E: OUTLINE, P: '#f7a8c4', ...SPOUT },
    sprite: [
      '................',
      '...........s.s..',
      '............S...',
      '...........SS...',
      '.....KKKKKKKKKK.',
      'K...KBBBBBBBBBBK',
      'KK.KBBGBGBGBBBBK',
      'KBKBBBBBBBBWEBBK',
      'KBBBBBBBBBBEEBBK',
      '.KBBBBBBBBBBBBBK',
      '..KBBBBBBBBBBBBK',
      '...KLLLLLLKKKKK.',
      '....KLLLLKWKWK..',
      '.....KKKK.KKK...',
      '................',
      '................',
    ],
  },
  {
    id: 'orca',
    name: '虎鲸',
    color: '#0891b2',
    darkBody: true,
    palette: { K: OUTLINE, B: '#1e2638', D: '#3d4f73', W: '#f8fafc', E: '#050810', P: '#ff9ec7', ...SPOUT },
    sprite: [
      '................',
      '.......K....s.s.',
      '......KDK....S..',
      '......KDBK..SS..',
      '.....KKDBKKKK...',
      '...KKDDBBBBBKK..',
      'K.KDBBBBBBBBBBBK',
      'KKBBBBBBBWWBBBBK',
      'KBBBBBBBBWWBEBBK',
      'KBBBBBBBBBBBBBBK',
      '.KBBBBBBBBBBBBBK',
      '..KBWWWWWWWWWWBK',
      '...KWWWWWWWWWWK.',
      '....KKWWWWWWKK..',
      '......KKKKKK....',
      '................',
    ],
  },
  {
    id: 'beluga',
    name: '白鲸',
    color: '#0369a1',
    palette: { K: OUTLINE, B: '#eef4fb', D: '#c6d4e5', W: '#ffffff', E: OUTLINE, P: '#ffb3cf', ...SPOUT },
    sprite: [
      '................',
      '..........s.s...',
      '...........S....',
      '......KKKKKKK...',
      '....KKBBBBBBBKK.',
      '...KBBBBBBBBBBBK',
      'K.KBBBBBBBBWEBBK',
      'KKBBBBBBBBBEEBBK',
      'KBKBBBBBBBBBBPBK',
      'KBBBBBBBBBBBBBK.',
      '.KDBBBBBBBBBBK..',
      '..KDDBBBBBBDK...',
      '...KKDDDDDDK....',
      '.....KKKKKK.....',
      '................',
      '................',
    ],
  },
  {
    id: 'narwhal',
    name: '独角鲸',
    color: '#312e81',
    palette: { K: OUTLINE, B: '#8aa0c2', D: '#62789b', L: '#d5deec', W: '#ffffff', E: OUTLINE, P: '#ffa8c8', T: '#f5e9c8', ...SPOUT },
    sprite: [
      '................',
      '...............T',
      '......s.s.....T.',
      '.......S.....T..',
      '.......SS...T...',
      '....KKKKKKKT....',
      '..KKBBDBBBBKK...',
      'KKBBBBBBBBWEBK..',
      'KBKBBDBBBBEEBBK.',
      'KBBBBBBBBBBBBPK.',
      '.KBBBBBDBBBBBBK.',
      '..KLLLLLLLLLLK..',
      '...KKLLLLLLKK...',
      '.....KKKKKK.....',
      '................',
      '................',
    ],
  },
  {
    id: 'dolphin',
    name: '海豚',
    color: '#0e7490',
    palette: { K: OUTLINE, B: '#7f9cc4', L: '#dde8f6', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '................',
      '........K.......',
      '.......KBK...S..',
      '......KBBK..S.s.',
      '...KKKBBBKKK....',
      'K.KBBBBBBBBBKK..',
      'KKBBBBBBBBWEBBK.',
      'KBKBBBBBBBEEBBBK',
      'KBBBBBBBBBBBLLLK',
      '.KBLLLLLLLLLLKK.',
      '..KKLLLLLLLKK...',
      '....KKKKKKK.....',
      '................',
      '................',
      '................',
    ],
  },
  {
    id: 'jellyfish',
    name: '水母',
    color: '#581c87',
    sway: true,
    palette: { K: OUTLINE, B: '#c084fc', H: '#f1dcff', W: '#ffffff', E: OUTLINE, P: '#ff8fc0', T: '#e9b8ff', ...SPOUT },
    sprite: [
      '................',
      '..s..........s..',
      '.S....KKKK....S.',
      '....KKHHBBKK....',
      '...KBHHBBBBBK...',
      '..KBHBBBBBBBBK..',
      '..KBBBBBBBBBBK..',
      '..KBBEWBBEWBBK..',
      '..KPBEEBBEEBPK..',
      '..KKBBBBBBBBKK..',
      '...KKKKKKKKKK...',
      '...T.T.TT.T.T...',
      '..T..T.T..T..T..',
      '...T.T..T.T.T...',
      '..T...T.T..T....',
      '................',
    ],
  },
  {
    id: 'octopus',
    name: '章鱼',
    color: '#7f1d1d',
    sway: true,
    palette: { K: OUTLINE, B: '#fb7a63', H: '#ffc2b5', W: '#ffffff', E: OUTLINE, P: '#ff4f8b', T: '#fb7a63', ...SPOUT },
    sprite: [
      '................',
      '.s............s.',
      'S....KKKKKK....S',
      '....KBBBBBBK....',
      '...KBHHBBBBBK...',
      '...KBHBBBBBBK...',
      '...KBWEBBWEBK...',
      '...KBEEBBEEBK...',
      '...KPBBBBBBPK...',
      '..KBBBBKKBBBBK..',
      '.KBBKBBBBBBKBBK.',
      '.KBKKBKBBKBKKBK.',
      '.KK.KBKKKKBK.KK.',
      '....KK....KK....',
      '................',
      '................',
    ],
  },
  {
    id: 'pufferfish',
    name: '河豚',
    color: '#92400e',
    palette: { K: OUTLINE, B: '#fcd34d', D: '#d9a521', L: '#fff3c4', W: '#ffffff', E: OUTLINE, P: '#ff9a9a', ...SPOUT },
    sprite: [
      '............s.S.',
      '......K..K....S.',
      '...K.KKKKKK.K...',
      '....KBBBBBBK....',
      '.K.KBBBBBBBBK.K.',
      '..KBBBBBBBWEBK..',
      '.KBBBBBBBBEEBBK.',
      'KKBBBBBBBBBBBPKK',
      '.KBBDBDBDBBBBBK.',
      '..KLLLLLLLLLLK..',
      '.K.KLLLLLLLLK.K.',
      '....KKKKKKKK....',
      '...K..K..K..K...',
      '................',
      '................',
      '................',
    ],
  },
  {
    id: 'humpback',
    name: '座头鲸',
    color: '#164e63',
    palette: { K: OUTLINE, B: '#647eaa', D: '#43597e', L: '#c7e2f7', G: '#98aec8', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '..........s..s..',
      '...........SS...',
      '................',
      '.......KKKKKK...',
      '.....KKDDBBBBK..',
      'K...KDDBBBBBBBK.',
      'KK.KDBBBBBBWEBBK',
      'KBBDBBBBBBBEEBBK',
      '.KBBBBBBBBBBBBBK',
      '..KKBBLLLLLLLLK.',
      '....KBBKLGLLKK..',
      '....KBKKKKKK....',
      '.....KK.........',
      '................',
      '................',
    ],
  },
  {
    id: 'pod',
    name: GROUP_AVATAR_PRESETS['pod'],
    color: '#273b78',
    palette: { B: '#849bff', L: '#dceaff', D: '#47d4dd', G: '#b5f7ee', E: '#15264c', W: '#ffffff', ...SPOUT },
    sprite: [
      '................',
      '.........s......',
      '........S.......',
      '.......BBBBB....',
      '..B...BBBBBBB...',
      '..BB.BBBBBBEBB..',
      '...BBBBBBBBBBB..',
      '....BBLLLLLLL...',
      '......LLLLL.....',
      '.........DDDDD..',
      '....D...DDDDDGD.',
      '....DD.DDDDDEDD.',
      '.....DDDDDDDDDD.',
      '......DDGGGGGG..',
      '........GGGG....',
      '................',
    ],
  },
  {
    id: 'pod-reef',
    name: GROUP_AVATAR_PRESETS['pod-reef'],
    color: '#633451',
    palette: { B: '#f88c85', L: '#ffe3a9', D: '#55d7ce', G: '#d6faf1', H: '#b4a1ff', E: '#43284c', W: '#ffffff' },
    sprite: [
      '................',
      '..............W.',
      '.....BB.........',
      '....BBBBB.......',
      '..B.BBLEBB......',
      '...BBBBBBB......',
      '.....LLL........',
      '............DD..',
      '...........DDGD.',
      '........D.DDEDGD',
      '.........DDDDDD.',
      '....HH.....GG...',
      'H..HHHHH........',
      '.HHHHHEHH.......',
      '...HHHHH........',
      '................',
    ],
  },
  {
    id: 'pod-circle',
    name: GROUP_AVATAR_PRESETS['pod-circle'],
    color: '#18456c',
    palette: { B: '#69dcea', L: '#d6f6ff', D: '#a4a7ff', G: '#ece7ff', H: '#6897f1', E: '#153051', W: '#ffffff' },
    sprite: [
      '................',
      '.....BBBB.......',
      '..BBBBBE.BB.....',
      '...BLLLLLL......',
      '............DD..',
      '...........DDGD.',
      '......W....DDED.',
      '...........DDD..',
      '..H........DD...',
      '.HH......W.D....',
      '.HEH............',
      '.HHHH....DDDD...',
      '..HH...DDDEDDD..',
      '...H....GGGG.D..',
      '.............D..',
      '................',
    ],
  },
  {
    id: 'pod-tide',
    name: GROUP_AVATAR_PRESETS['pod-tide'],
    color: '#184e55',
    palette: { B: '#84e6ce', L: '#d6fff2', D: '#779afa', G: '#d5e2ff', H: '#579baf', E: '#163d54', W: '#ffffff' },
    sprite: [
      '................',
      '..BBBB...BBBB...',
      '.BBBBBB.BBBBBB..',
      '..BBBBBBBBBBB...',
      '...LLBBBBBLL....',
      '.....LBBL.......',
      '......LL........',
      '..........DD....',
      '........DDDD....',
      '.....DDDDDD.....',
      '....DDDDDDD.....',
      '....GG.DDD......',
      '..H.....GG....H.',
      'HH.HHHHH...HHH.H',
      '........HHH.....',
      '................',
    ],
  },
]

export function avatarPresetsFor(kind: 'bot' | 'room'): AvatarPreset[] {
  return AVATAR_PRESETS.filter(preset => Object.hasOwn(GROUP_AVATAR_PRESETS, preset.id) === (kind === 'room'))
}

const PRESET_MAP = new Map(AVATAR_PRESETS.map(p => [p.id, p]))

/** Sentinel preset id meaning "show the letter badge instead of a sprite". */
export const LETTER_PRESET = 'letter'

function hashSeed(seed: string): number {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return h
}

/** Bots created before avatars existed get a stable preset derived from their id. */
export function resolvePresetId(preset: string | undefined, seed: string): string | null {
  if (preset === LETTER_PRESET) return null
  if (preset && PRESET_MAP.has(preset)) return preset
  const pool = avatarPresetsFor(seed.startsWith('room-') ? 'room' : 'bot')
  return pool[hashSeed(seed) % pool.length]!.id
}

export function getPreset(id: string | null | undefined): AvatarPreset | undefined {
  return id ? PRESET_MAP.get(id) : undefined
}

interface Run { x: number; y: number; w: number; c: string }

interface CompiledSprite {
  body: Run[]
  eyes: Run[]
  lids: Run[]
  spout: Run[]
  tentacles: Run[]
}

const compiled = new Map<string, CompiledSprite>()

function compile(preset: AvatarPreset): CompiledSprite {
  const hit = compiled.get(preset.id)
  if (hit) return hit
  const out: CompiledSprite = { body: [], eyes: [], lids: [], spout: [], tentacles: [] }
  const lidColor = preset.palette.B ?? OUTLINE
  preset.sprite.forEach((row, y) => {
    const isEyeAt = (x: number) => row[x] === 'E' || (row[x] === 'W' && (row[x - 1] === 'E' || row[x + 1] === 'E' || preset.sprite[y + 1]?.[x] === 'E'))
    let x = 0
    while (x < row.length) {
      const ch = row[x]!
      if (ch === '.') { x++; continue }
      const eye = isEyeAt(x)
      let w = 1
      while (x + w < row.length && row[x + w] === ch && isEyeAt(x + w) === eye) w++
      const run: Run = { x, y, w, c: preset.palette[ch] ?? '#ff00ff' }
      if (ch === 'S' || ch === 's') out.spout.push(run)
      else if (ch === 'T' && preset.sway) out.tentacles.push(run)
      else if (eye) {
        out.eyes.push(run)
        out.lids.push({ ...run, c: lidColor })
      } else out.body.push(run)
      x += w
    }
  })
  compiled.set(preset.id, out)
  return out
}

function Rects({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />)}
    </>
  )
}

export function PixelSprite({ presetId, size = 32, state = 'idle', animate = true }: {
  presetId: string
  size?: number
  state?: AvatarState
  animate?: boolean
}) {
  const preset = getPreset(presetId)
  if (!preset) return null
  const sp = compile(preset)
  return (
    <svg
      className="cete_px"
      data-state={state}
      data-animate={animate ? 'true' : 'false'}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      <g className="cete_px_spout"><Rects runs={sp.spout} /></g>
      <g className="cete_px_bob">
        <Rects runs={sp.body} />
        <g className="cete_px_tent"><Rects runs={sp.tentacles} /></g>
        <Rects runs={sp.eyes} />
        <g className="cete_px_lid"><Rects runs={sp.lids} /></g>
      </g>
    </svg>
  )
}

export interface BotAvatarProps {
  preset?: string
  seed: string
  color: string
  letter: string
  size?: number
  state?: AvatarState
  animate?: boolean
  className?: string
}

/** Rough relative luminance for hex colors so dark sprites can lift dark tiles. */
function isVeryDarkHex(color: string): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return false
  const n = parseInt(m[1]!, 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.14
}

/** Rounded pixel tile with the bot's sea creature (or a letter badge fallback). */
export function BotAvatar({ preset, seed, color, letter, size = 32, state = 'idle', animate = true, className }: BotAvatarProps) {
  const presetId = resolvePresetId(preset, seed)
  const presetObj = getPreset(presetId)
  const needsContrastLift = Boolean(presetObj?.darkBody && color !== 'transparent' && isVeryDarkHex(color))
  const radius = Math.max(4, Math.round(size * 0.26))
  // Desynchronise idle loops so a roster of creatures doesn't blink in unison.
  const delay = `-${(hashSeed(seed) % 4000) / 1000}s`
  return (
    <span
      className={`cete_av${className ? ` ${className}` : ''}`}
      data-state={state}
      data-plain={color === 'transparent' ? 'true' : undefined}
      data-contrast={needsContrastLift ? 'lift' : undefined}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        ['--cete-av-bg' as string]: color,
        ['--cete-av-delay' as string]: delay,
      }}
    >
      {presetId ? (
        <PixelSprite presetId={presetId} size={Math.round(size * 0.86)} state={state} animate={animate} />
      ) : (
        <span className="cete_av_letter" style={{ fontSize: Math.max(10, Math.round(size * 0.42)) }}>{letter}</span>
      )}
    </span>
  )
}

interface ColorPath { c: string; d: string; o?: number }

let ceteLogoPaths: ColorPath[] | null = null

function getCeteLogoPaths(): ColorPath[] {
  if (ceteLogoPaths) return ceteLogoPaths
  const N = 48
  const ZOOM = 1.15
  const cubic = (p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], t: number): [number, number] => {
    const u = 1 - t
    return [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]
  }
  const addC = (arr: Array<[number, number]>, p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], steps = 28) => {
    for (let i = 0; i < steps; i++) arr.push(cubic(p0, p1, p2, p3, i / steps))
  }

  const bodyPts: Array<[number, number]> = []
  addC(bodyPts, [97, 46], [95, 33], [83, 24], [65, 24])
  addC(bodyPts, [65, 24], [49, 24], [38, 33], [32, 46])
  bodyPts.push([32, 46], [19, 41])
  addC(bodyPts, [19, 41], [21, 48], [25, 52], [27, 53])
  addC(bodyPts, [27, 53], [23, 56], [21, 61], [21, 66])
  addC(bodyPts, [21, 66], [28, 63], [34, 58], [37, 54])
  addC(bodyPts, [37, 54], [46, 46], [58, 43], [72, 46])
  addC(bodyPts, [72, 46], [81, 48], [89, 51], [95, 49])
  addC(bodyPts, [95, 49], [96.5, 48.5], [97.3, 47.4], [97, 46], 10)

  const bellyPts: Array<[number, number]> = []
  addC(bellyPts, [40, 51], [49, 44], [61, 42], [74, 45])
  addC(bellyPts, [74, 45], [82, 47], [89, 49.5], [94, 48.2])
  addC(bellyPts, [94, 48.2], [89, 51.8], [79, 52], [68, 49.5])
  addC(bellyPts, [68, 49.5], [57, 47], [47, 48.5], [40, 51])

  const inPoly = (x: number, y: number, poly: Array<[number, number]>) => {
    let inside = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]!
      const [xj, yj] = poly[j]!
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside
    }
    return inside
  }

  const W1 = ['#38bdf8', '#3b82f6', '#4d6bfe', '#6366f1', '#818cf8']
  const W2 = ['#a78bfa', '#818cf8', '#38bdf8', '#22d3ee', '#06b6d4']
  const pickGrad = (arr: string[], cx: number) => arr[Math.floor(Math.max(0, Math.min(0.999, (cx - 20) / 77)) * arr.length)]!

  const outerSegs: string[] = []
  const innerSegs: string[] = []
  const grid: Array<Array<string | null>> = Array.from({ length: N }, () => Array<string | null>(N).fill(null))

  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const dx = px + 0.5 - N / 2
      const dy = py + 0.5 - N / 2
      const r = Math.hypot(dx, dy)
      if (Math.abs(r - 18.6) < 0.48) {
        const ang = Math.atan2(dy, dx)
        if (Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 28) % 2 === 0) outerSegs.push(`M${px} ${py}h1v1h-1z`)
      } else if (Math.abs(r - 9.3) < 0.45) {
        innerSegs.push(`M${px} ${py}h1v1h-1z`)
      }
      const sx = (dx / ZOOM) * (128 / N) + 64
      const sy = (dy / ZOOM) * (128 / N) + 64
      if (inPoly(sx, sy, bodyPts)) {
        const isBelly = inPoly(sx, sy, bellyPts)
        grid[py]![px] = isBelly ? (sx > 68 ? '#e0f2fe' : '#bae6fd') : pickGrad(W1, sx)
        grid[N - 1 - py]![N - 1 - px] = isBelly ? (sx > 68 ? '#f0f9ff' : '#cffafe') : pickGrad(W2, sx)
      }
    }
  }

  const ex1 = Math.round(((84.5 - 64) * ZOOM) * (N / 128) + N / 2 - 0.5)
  const ey1 = Math.round(((39 - 64) * ZOOM) * (N / 128) + N / 2 - 0.5)
  for (const [ex, ey] of [[ex1, ey1], [N - 2 - ex1, N - 2 - ey1]] as Array<[number, number]>) {
    grid[ey]![ex] = '#ffffff'
    grid[ey]![ex + 1] = '#0b1538'
    grid[ey + 1]![ex] = '#0b1538'
    grid[ey + 1]![ex + 1] = '#0b1538'
  }

  const starPts: Array<[number, number, string]> = [
    [23, 20, '#7dd3fc'], [24, 20, '#7dd3fc'],
    [23, 21, '#bae6fd'], [24, 21, '#bae6fd'],
    [22, 22, '#bae6fd'], [23, 22, '#e0f2fe'], [24, 22, '#e0f2fe'], [25, 22, '#bae6fd'],
    [20, 23, '#7dd3fc'], [21, 23, '#bae6fd'], [22, 23, '#e0f2fe'], [23, 23, '#ffffff'], [24, 23, '#ffffff'], [25, 23, '#e0f2fe'], [26, 23, '#bae6fd'], [27, 23, '#7dd3fc'],
    [20, 24, '#7dd3fc'], [21, 24, '#bae6fd'], [22, 24, '#e0f2fe'], [23, 24, '#ffffff'], [24, 24, '#ffffff'], [25, 24, '#e0f2fe'], [26, 24, '#bae6fd'], [27, 24, '#7dd3fc'],
    [22, 25, '#bae6fd'], [23, 25, '#e0f2fe'], [24, 25, '#e0f2fe'], [25, 25, '#bae6fd'],
    [23, 26, '#bae6fd'], [24, 26, '#bae6fd'],
    [23, 27, '#7dd3fc'], [24, 27, '#7dd3fc'],
  ]
  for (const [x, y, c] of starPts) grid[y]![x] = c

  const byColor = new Map<string, string[]>()
  for (let y = 0; y < N; y++) {
    let x = 0
    while (x < N) {
      const c = grid[y]![x]
      if (!c) { x++; continue }
      let w = 1
      while (x + w < N && grid[y]![x + w] === c) w++
      let arr = byColor.get(c)
      if (!arr) { arr = []; byColor.set(c, arr) }
      arr.push(`M${x} ${y}h${w}v1h-${w}z`)
      x += w
    }
  }

  ceteLogoPaths = [
    { c: '#38bdf8', o: 0.22, d: outerSegs.join('') },
    { c: '#7dd3fc', o: 0.24, d: innerSegs.join('') },
    { c: '#7dd3fc', o: 0.85, d: 'M39 10h1v1h-1zM8 37h1v1h-1z' },
    { c: '#c4b5fd', o: 0.6, d: 'M41 13h1v1h-1z' },
    { c: '#67e8f9', o: 0.6, d: 'M6 34h1v1h-1z' },
    ...Array.from(byColor.entries()).map(([c, segs]) => ({ c, d: segs.join('') })),
  ]
  return ceteLogoPaths
}

/** Luminous 48×48 outline-free pixel-art brand mark matching `icon.svg`. */
export function CeteLogo({ size = 26, active = false }: { size?: number; active?: boolean }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const bg = `cl-bg-${uid}`
  const aura = `cl-au-${uid}`
  const core = `cl-co-${uid}`
  const paths = getCeteLogoPaths()
  return (
    <svg
      className="cete_logo_svg"
      data-active={active ? 'true' : undefined}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b1538" />
          <stop offset="0.52" stopColor="#142866" />
          <stop offset="1" stopColor="#09102b" />
        </linearGradient>
        <radialGradient id={aura} cx="0.5" cy="0.5" r="0.48">
          <stop offset="0" stopColor="#38bdf8" stopOpacity="0.38" />
          <stop offset="0.55" stopColor="#4d6bfe" stopOpacity="0.14" />
          <stop offset="1" stopColor="#09102b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={core} cx="0.5" cy="0.5" r="0.16">
          <stop offset="0" stopColor="#e0f2fe" stopOpacity="0.65" />
          <stop offset="0.5" stopColor="#38bdf8" stopOpacity="0.22" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="11" fill={`url(#${bg})`} />
      <rect width="48" height="48" rx="11" fill={`url(#${aura})`} />
      <rect width="48" height="48" rx="11" fill={`url(#${core})`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="10.5" fill="none" stroke="#7dd3fc" strokeOpacity="0.24" strokeWidth="1" />
      <g shapeRendering="crispEdges">
        {paths.map((p, i) => <path key={i} fill={p.c} opacity={p.o} d={p.d} />)}
      </g>
    </svg>
  )
}
