import React from 'react'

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
    color: '#0f766e',
    palette: { K: OUTLINE, B: '#232a3d', W: '#f4f7fb', E: '#000000', P: '#ff9ec7', ...SPOUT },
    sprite: [
      '................',
      '.......K....s.s.',
      '......KBK....S..',
      '......KBBK..SS..',
      '.....KKBBKKKK...',
      '...KKBBBBBBBBKK.',
      'K.KBBBBBBBBBBBBK',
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
    id: 'pod',
    name: '鲸群',
    color: '#4c1d95',
    palette: { K: OUTLINE, B: '#5b8def', L: '#d3e2ff', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '.........s.s....',
      '..........S.....',
      '.....KKKKKK.....',
      '...KKBBBBBBKK...',
      'K.KBBBBBBBWEBK..',
      'KKBBBBBBBBEEBBK.',
      'KBKBBBBBBBBBBBK.',
      'KBBLLLLLLLLLLK..',
      '.KKKLLLLLLLKK...',
      '....KKKKKKK.....',
      '........KKKK....',
      '.....K.KBBBBK...',
      '.....KKBBBWEBK..',
      '.....KBLLLLLK...',
      '......KKKKKK....',
    ],
  },
]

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
  const pool = AVATAR_PRESETS.filter(p => p.id !== 'pod')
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

/** Rounded pixel tile with the bot's sea creature (or a letter badge fallback). */
export function BotAvatar({ preset, seed, color, letter, size = 32, state = 'idle', animate = true, className }: BotAvatarProps) {
  const presetId = resolvePresetId(preset, seed)
  const radius = Math.max(4, Math.round(size * 0.26))
  // Desynchronise idle loops so a roster of creatures doesn't blink in unison.
  const delay = `-${(hashSeed(seed) % 4000) / 1000}s`
  return (
    <span
      className={`cete_av${className ? ` ${className}` : ''}`}
      data-state={state}
      data-plain={color === 'transparent' ? 'true' : undefined}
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
