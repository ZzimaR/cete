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
 *   T  tentacles / tusk   S s  spout or bubbles
 *
 * S/s pixels are separate effects, not part of the creature's silhouette.
 */

export type AvatarState = 'idle' | 'waiting' | 'thinking' | 'working'
/** One-shot reactions played on top of the current state. */
export type AvatarCue = 'done' | 'error'

export interface AvatarPreset {
  id: string
  name: string
  /** Suggested tile background colour when the preset is picked. */
  color: string
  palette: Record<string, string>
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
    palette: { K: OUTLINE, B: '#668cdb', D: '#4d6eb4', L: '#d3e4fa', G: '#9bb8e1', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '........s...s...',
      '.........S.S....',
      '..........S.....',
      '......KKKKKKKK..',
      '....KKBBBBBBBBK.',
      'K..KBBBBBBBBBBBK',
      'KKKBBBBBBBBWEBBK',
      'KBBBBBBBBBBEEBBK',
      'KBBBBBBBBBBBBBBK',
      '.KDDBBBBBBBBBBDK',
      '..KDDDLLLLLLLLLK',
      '...KKLGLGLGLGLK.',
      '.....KKLLLLLKK..',
      '.......KKKKK....',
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
    palette: { K: OUTLINE, B: '#b2afd9', D: '#8b89b7', L: '#ecebfa', P: '#f5aec6', T: '#ffe7ad', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '...............T',
      '..............T.',
      '.............TT.',
      '......KKKKKKTT..',
      '....KKBBBBBBKK..',
      'K..KBBBBBBBBBBK.',
      'KKKBBDBBDBWEBBK.',
      'KBBBBBBBBBEEBBK.',
      'KBBDBBBBBBBBPBK.',
      '.KBBBBBBBBBBBBK.',
      '..KDDLLLLLLLLK..',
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
    palette: { K: OUTLINE, B: '#76afc6', D: '#54859e', L: '#e0f1f7', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '...........s.s..',
      '....KKK.....S...',
      '.....KBK........',
      '.....KBBKKK.....',
      '....KBBBBBBK....',
      'K..KBBBBBBBBK...',
      'KKKBBBBBBWEBK...',
      'KBBBBBBBBEEBBKKK',
      'KBBBBBBBBLLLLLLK',
      'KKKDBBLLLLLLKKK.',
      'K..KKBBLLLKK....',
      '....KKBBKK......',
      '......KK........',
      '................',
      '................',
    ],
  },
  {
    id: 'jellyfish',
    name: '水母',
    color: '#581c87',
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

export function hashSeed(seed: string): number {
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
// ── Frame engine ─────────────────────────────────────────────────────────────
//
// Every avatar state is a short frame-by-frame clip composed from the 16×16
// sprite: pose rows replace parts of the silhouette, eye moods redraw the
// pupils, member offsets move individual creatures of a school, and effect
// pixels (bubbles, spouts, sparkles…) are layered behind the body.

type Cell = readonly [number, number, string]
type Off = readonly [number, number]
type A2 = readonly [number, number]
type A3 = readonly [number, number, 1 | -1]
/** Member rectangle `[x0, y0, x1, y1, wrapX?]`; pixels match the first rect containing them. */
type Rect = readonly [number, number, number, number, boolean?]
type EyeMood = 'open' | 'blink' | 'half' | 'up' | 'happy' | 'x'
/** Row overrides; `?` keeps the underlying pixel, shorter strings only replace a prefix. */
type Poses = Record<string, Record<number, string>>

interface FrameSpec {
  ms: number
  /** Pose names joined with `+`. */
  pose?: string
  eye?: EyeMood
  dx?: number
  dy?: number
  parts?: readonly Off[]
  fx?: readonly Cell[]
  tint?: Record<string, string>
  /** Keep the sprite's own S/s decoration pixels (static frames only). */
  deco?: boolean
}

interface ClipSpec { enter: FrameSpec[]; loop: FrameSpec[]; still: FrameSpec }
export type AvatarClipName = AvatarState | AvatarCue
type ClipSet = Record<AvatarClipName, ClipSpec>
interface Rig { poses?: Poses; members?: readonly Rect[]; clips: ClipSet }

export interface ColorPath { c: string; d: string }
export interface SpriteFrame { ms: number; paths: ColorPath[] }
export interface SpriteClip { enter: SpriteFrame[]; loop: SpriteFrame[]; still: SpriteFrame }

export const AVATAR_CLIP_NAMES: readonly AvatarClipName[] = ['idle', 'waiting', 'thinking', 'working', 'done', 'error']

const N = 16
const FX_COLORS: Record<string, string> = { ...SPOUT, Y: '#ffe680', I: '#3b3054', W: '#ffffff' }

const f = (ms: number, o: Omit<FrameSpec, 'ms'> = {}): FrameSpec => ({ ms, ...o })
const cat = (...lists: (readonly Cell[] | undefined)[]): Cell[] => lists.flatMap(l => l ?? [])
const rel = (ax: number, ay: number, cells: readonly Cell[]): Cell[] => cells.map(([x, y, c]) => [ax + x, ay + y, c] as const)
const repeat = <T>(n: number, make: (i: number) => T[]): T[] => Array.from({ length: n }, (_, i) => make(i)).flat()

// ── Effects ──────────────────────────────────────────────────────────────────

/** Two bubbles rising in turn over 12 frames. */
function bubbles([x, y, dir]: A3, i: number): Cell[] {
  const bx = i < 6 ? x : x - dir
  switch (i % 6) {
    case 0: return [[bx, y, 's']]
    case 1: return [[bx, y - 1, 'S']]
    case 2: return [[bx, y - 2, 'S'], [bx + dir, y - 2, 'S'], [bx, y - 3, 's'], [bx + dir, y - 3, 'S']]
    case 3: return [[bx + dir, y - 3, 's']]
    default: return []
  }
}
const wake = ([x, y]: A2, p: number): Cell[] => [[x - p, y, 's'], [x - 3 - p, y, 'S'], [x - 4 - p, y - 1, 's'], [x - 1 - p, y - 1, 's']]
const splash = ([x, y]: A2, n: number): Cell[] => n === 0
  ? [[x, y - 1, 'S'], [x - 1, y, 's'], [x + 1, y + 1, 'S']]
  : [[x - 1, y - 1, 's'], [x - 2, y, 's'], [x, y + 1, 's']]
const SPOUT_FRAMES: readonly Cell[][] = [
  [[0, 0, 'S']],
  [[0, -1, 'S'], [0, 0, 'S']],
  [[-2, -2, 's'], [2, -2, 's'], [-1, -1, 'S'], [1, -1, 'S'], [0, 0, 'S']],
  [[-3, -2, 's'], [3, -2, 's'], [-2, -1, 'S'], [2, -1, 'S'], [0, -1, 's']],
  [[-4, -1, 's'], [4, -1, 's'], [-2, 0, 's'], [2, 0, 's']],
  [[-4, 0, 's'], [4, 0, 's']],
]
const spout = ([x, y]: A2): Cell[][] => SPOUT_FRAMES.map(c => rel(x, y, c))
const zzz = ([x, y]: A2): Cell[] => rel(x, y, [[0, 0, 's'], [1, 0, 's'], [2, 0, 's'], [2, 1, 's'], [1, 2, 's'], [0, 3, 's'], [1, 3, 's'], [2, 3, 's']])
const dot = ([x, y]: A2): Cell[] => [[x + 1, y + 3, 's']]
const sweat = ([x, y]: A2, n: number): Cell[] => n === 0 ? [[x, y, 's'], [x, y + 1, 'S']] : [[x, y + 1, 's'], [x, y + 2, 'S']]
function sparkle([x, y]: A2, stage: number): Cell[] {
  switch (stage) {
    case 0: return [[x, y, 'Y']]
    case 1: return [[x, y, 'W'], [x - 1, y, 'Y'], [x + 1, y, 'Y'], [x, y - 1, 'Y'], [x, y + 1, 'Y']]
    case 2: return [[x - 1, y - 1, 'Y'], [x + 1, y - 1, 'Y'], [x - 1, y + 1, 'Y'], [x + 1, y + 1, 'Y']]
    default: return []
  }
}
const sparkles = (at: readonly A2[], stage: number, lag = 1): Cell[] => at.flatMap((a, i) => sparkle(a, stage - i * lag))

// ── Shared state clips ───────────────────────────────────────────────────────

interface MoodOpts {
  z: A2
  bubble: A3
  sweat: A2
  /** Eye used while waiting (1px eyes have no half-lid, so schools close them). */
  sleepy?: EyeMood
  waitPose?: (i: number) => string | undefined
  thinkPose?: (i: number) => string | undefined
  thinkParts?: (i: number) => readonly Off[] | undefined
  errorPose?: string
  errorParts?: readonly Off[]
}

function waitingClip(o: MoodOpts): ClipSpec {
  const eye = o.sleepy ?? 'half'
  const pose = o.waitPose ?? (() => undefined)
  return {
    enter: [f(120, { eye: 'blink' })],
    loop: [
      f(900, { eye, pose: pose(0) }),
      f(500, { eye, pose: pose(1), fx: dot(o.z) }),
      f(900, { eye, pose: pose(2), fx: zzz(o.z) }),
      f(700, { eye, pose: pose(3), dy: 1 }),
    ],
    still: f(0, { eye, fx: zzz(o.z) }),
  }
}

function thinkingClip(o: MoodOpts): ClipSpec {
  const pose = o.thinkPose ?? (() => undefined)
  const parts = o.thinkParts ?? (() => undefined)
  return {
    enter: [
      f(140, { eye: 'up', dy: 1 }),
      f(160, { eye: 'up', dy: 1, pose: pose(3), parts: parts(3) }),
      f(120, { eye: 'up', pose: pose(3), parts: parts(3) }),
    ],
    loop: Array.from({ length: 12 }, (_, i) => f(200, {
      eye: i === 9 ? 'blink' : 'up',
      pose: pose(i),
      parts: parts(i),
      fx: bubbles(o.bubble, i),
    })),
    still: f(0, { eye: 'up', fx: [[o.bubble[0], o.bubble[1] - 1, 'S'], [o.bubble[0] + o.bubble[2], o.bubble[1] - 3, 's']] }),
  }
}

function errorClip(o: MoodOpts, middle?: FrameSpec[]): ClipSpec {
  const slump = { eye: 'x' as const, pose: o.errorPose, parts: o.errorParts, dy: 1 }
  return {
    enter: [
      f(60, { eye: 'x', dx: -1 }), f(60, { eye: 'x', dx: 1 }), f(60, { eye: 'x', dx: -1 }), f(80, { eye: 'x' }),
      ...(middle ?? [
        f(500, { ...slump, fx: sweat(o.sweat, 0) }), f(320, { ...slump, fx: sweat(o.sweat, 1) }),
        f(500, { ...slump, fx: sweat(o.sweat, 0) }), f(320, { ...slump, fx: sweat(o.sweat, 1) }),
        f(900, slump),
      ]),
      f(140, { eye: 'blink' }),
    ],
    loop: [],
    still: f(0, slump),
  }
}

const happy = (o: Omit<FrameSpec, 'ms' | 'eye'> = {}) => ({ eye: 'happy' as const, ...o })

// ── Swimmers (whales & dolphin) ──────────────────────────────────────────────

interface SwimRig extends MoodOpts {
  poses: Poses
  /** Four working stroke poses (`''` is the base sprite). */
  stroke: readonly [string, string, string, string]
  /** Mid & down tail poses used by flicks and the celebration bounce. */
  mid: string
  down: string
  wake: A2
  splash: A2
  /** Six celebration effect frames (defaults to a spout). */
  doneFx?: Cell[][]
  spout?: A2
  accent: FrameSpec[]
  idleAccent?: FrameSpec[]
}

function swimmer(r: SwimRig): Rig {
  const fx = r.doneFx ?? (r.spout ? spout(r.spout) : [])
  const stroke = (cycle: number) => r.stroke.map((pose, i) => f(110, { pose, dy: [0, 1, 1, 0][i], fx: wake(r.wake, (cycle * 4 + i) % 4) }))
  return {
    poses: r.poses,
    clips: {
      idle: {
        enter: [],
        loop: [
          f(1500), f(1500, { dy: 1 }),
          f(140, { pose: r.mid }), f(140, { pose: r.down }), f(140, { pose: r.mid }),
          f(1100), f(110, { eye: 'blink' }), f(1300),
          ...(r.idleAccent ?? []),
          f(1500, { dy: 1 }),
        ],
        still: f(0, { deco: true }),
      },
      waiting: waitingClip(r),
      thinking: thinkingClip({ ...r, thinkPose: r.thinkPose ?? (i => (i % 6 === 3 ? r.mid : undefined)) }),
      working: {
        enter: [
          f(90, { pose: r.stroke[0], dy: 1 }),
          f(110, { pose: r.down, dy: -1, fx: splash(r.splash, 0) }),
          f(90, { pose: r.mid, fx: splash(r.splash, 1) }),
        ],
        loop: [...stroke(0), ...stroke(1), ...r.accent],
        still: f(0, { pose: r.mid, fx: wake(r.wake, 0) }),
      },
      done: {
        enter: [
          f(100, happy({ pose: r.down })),
          f(100, happy({ pose: r.mid, dy: -1, fx: fx[0] })),
          f(110, happy({ dy: -1, fx: fx[1] })),
          f(160, happy({ dy: -1, fx: fx[2] })),
          f(160, happy({ pose: r.mid, dy: -1, fx: fx[3] })),
          f(160, happy({ pose: r.down, fx: fx[4] })),
          f(140, happy({ pose: r.mid, fx: fx[5] })),
          f(700, happy()),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip({ ...r, errorPose: r.errorPose ?? r.down }),
    },
  }
}

const NOTE: readonly Cell[] = [[1, 0, 's'], [2, 0, 's'], [1, 1, 's'], [1, 2, 's'], [0, 3, 's'], [1, 3, 's']]

function narwhalGlint(): Cell[][] {
  return [
    [[12, 4, 'W'], [13, 4, 'W']],
    [[13, 3, 'W'], [14, 3, 'W']],
    [[14, 2, 'W']],
    [[15, 1, 'W'], [14, 0, 'Y']],
    [[14, 0, 'W'], [13, 0, 'Y'], [15, 0, 'Y'], [14, 1, 'Y']],
    [[13, 1, 'Y'], [15, 0, 'Y']],
  ]
}

const SWIMMERS: Record<string, SwimRig> = {
  'blue-whale': {
    poses: {
      mid: { 6: '...K', 7: '..KB', 8: 'KKBB', 9: 'KBBB', 10: 'KKDD', 11: '..KD' },
      down: { 6: '...K', 7: '..KB', 8: '.KBB', 9: 'KKBB', 10: 'KBKD', 11: 'K.KD' },
    },
    stroke: ['', 'mid', 'down', 'mid'], mid: 'mid', down: 'down',
    bubble: [14, 3, 1], z: [12, 0], sweat: [14, 1], wake: [6, 14], splash: [2, 13], spout: [10, 3],
    accent: [
      f(120, { fx: [[10, 3, 'S']] }),
      f(130, { pose: 'mid', fx: [[10, 2, 'S'], [10, 3, 's']] }),
      f(130, { pose: 'down', fx: [[9, 1, 's'], [11, 1, 's'], [10, 2, 's']] }),
      f(120, { pose: 'mid', fx: [[8, 1, 's'], [12, 1, 's']] }),
    ],
    idleAccent: [f(150, { fx: [[10, 3, 'S']] }), f(170, { fx: [[9, 2, 's'], [11, 2, 's']] }), f(900)],
  },
  'sperm-whale': {
    poses: {
      mid: { 5: '....K', 6: '...KB', 7: 'K.KBB', 8: 'KBBBB', 9: 'K.KBB' },
      down: { 5: '....K', 6: '...KB', 7: '..KBB', 8: '.KBBB', 9: 'KKBBB', 10: 'KBKBB', 11: 'K..KL' },
      jaw: { 12: '....KLLLLKPPPK..', 13: '.....KKKKKWKWK..', 14: '..........KKK...' },
    },
    stroke: ['', 'mid', 'down', 'mid'], mid: 'mid', down: 'down',
    bubble: [14, 3, 1], z: [11, 0], sweat: [15, 1], wake: [7, 14], splash: [2, 12], spout: [12, 3],
    accent: [
      f(140, { pose: 'jaw' }), f(90), f(140, { pose: 'jaw', dy: 1 }), f(90, { dy: 1 }), f(160),
    ],
    idleAccent: [f(180, { pose: 'jaw' }), f(900)],
  },
  orca: {
    poses: {
      mid: { 6: '..KD', 7: '.KBB', 8: 'KKBB', 9: 'KBBB', 10: 'KKBB', 11: '..KB' },
      down: { 6: '..KD', 7: '.KBB', 8: '.KBB', 9: 'KKBB', 10: 'KBKB', 11: 'K.KB' },
    },
    stroke: ['', 'mid', 'down', 'mid'], mid: 'mid', down: 'down',
    bubble: [14, 4, 1], z: [11, 0], sweat: [14, 2], wake: [5, 14], splash: [1, 13], spout: [12, 3],
    accent: [
      f(100, { pose: 'down', dy: 1 }),
      f(80, { pose: 'mid', dy: 1 }),
      f(110, { dy: -1, fx: cat(splash([1, 13], 0), [[3, 15, 's']]) }),
      f(130, { fx: cat(splash([1, 13], 1), [[0, 10, 's']]) }),
      f(120, { pose: 'mid', fx: [[0, 11, 's']] }),
    ],
    idleAccent: [f(130, { pose: 'down' }), f(120, { fx: splash([1, 13], 0) }), f(120, { fx: splash([1, 13], 1) }), f(800)],
  },
  beluga: {
    poses: {
      mid: { 6: '..KB', 7: '.KBB', 8: 'KKBB', 9: 'KBBB', 10: 'KKDB', 11: '..KD' },
      down: { 6: '..KB', 7: '.KBB', 8: '.KBB', 9: 'KKBB', 10: 'KBKD', 11: 'K.KD' },
    },
    stroke: ['', 'mid', 'down', 'mid'], mid: 'mid', down: 'down',
    bubble: [14, 3, 1], z: [13, 0], sweat: [15, 1], wake: [5, 14], splash: [1, 13], spout: [11, 2],
    accent: [f(160, { fx: rel(13, 1, NOTE) }), f(200, { fx: rel(13, 0, NOTE) }), f(160, { fx: rel(13, -1, NOTE) }), f(100)],
    idleAccent: [f(220, { fx: rel(13, 1, NOTE) }), f(260, { fx: rel(13, 0, NOTE) }), f(160, { fx: rel(13, -1, NOTE) }), f(700)],
  },
  narwhal: {
    poses: {
      mid: { 6: '...K', 7: '..KB', 8: 'KKBB', 9: 'KBBD', 10: 'KKBB', 11: '..KD' },
      down: { 6: '...K', 7: '..KB', 8: '.KBB', 9: 'KKBD', 10: 'KBKB', 11: 'K.KD' },
    },
    stroke: ['', 'mid', 'down', 'mid'], mid: 'mid', down: 'down',
    bubble: [9, 3, 1], z: [6, 0], sweat: [9, 0], wake: [5, 14], splash: [1, 13],
    doneFx: narwhalGlint().slice(0, 4).concat([cat(sparkle([14, 0], 1), sparkle([10, 1], 0)), cat(sparkle([14, 0], 2), sparkle([10, 1], 1))]),
    accent: narwhalGlint().map((fx, i) => f(i < 4 ? 80 : 140, { fx })),
    idleAccent: [f(90, { fx: narwhalGlint()[0] }), f(90, { fx: narwhalGlint()[2] }), f(140, { fx: narwhalGlint()[4] }), f(140, { fx: narwhalGlint()[5] }), f(800)],
  },
  dolphin: {
    poses: {
      up: { 5: 'K...K', 6: 'KK.KB', 7: 'KBKBB', 8: 'KBBBB', 9: '.KBBB', 10: '..KDB', 11: '...KK' },
      down: { 5: '....K', 6: '...KB', 7: '..KBB', 8: '.KBBB', 9: 'KBBBB', 10: 'KBKDB', 11: 'KK.KK', 12: 'K...K' },
    },
    stroke: ['up', '', 'down', ''], mid: '', down: 'down',
    bubble: [12, 4, 1], z: [11, 0], sweat: [13, 4], wake: [6, 14], splash: [2, 13], spout: [11, 3],
    thinkPose: i => (i % 6 === 3 ? 'up' : undefined),
    idleAccent: [
      f(100, { pose: 'down', dy: 1 }),
      f(130, { pose: 'up', dy: -1 }),
      f(160, { dy: -1 }),
      f(130, { fx: splash([2, 13], 0) }),
      f(900),
    ],
    accent: [
      f(90, { pose: 'down', dy: 1 }),
      f(100, { pose: 'up', dy: -1 }),
      f(120, { pose: 'up', dy: -2 }),
      f(140, { dy: -2 }),
      f(120, { pose: 'down', dy: -1 }),
      f(100, { pose: 'down', fx: cat(splash([9, 14], 0), [[5, 14, 's'], [12, 14, 's']]) }),
      f(120, { fx: cat(splash([9, 14], 1), [[4, 13, 's'], [13, 13, 's']]) }),
    ],
  },
  humpback: {
    poses: {
      mid: { 6: '....K', 7: 'K..KD', 8: 'KBBDB', 9: 'K.KBB', 10: '..KKB' },
      down: { 6: '....K', 7: '...KD', 8: '.KBDB', 9: 'KKBBB', 10: 'KBKKB', 11: 'K...K' },
      flap: { 11: '??KKBBBKLGLLKK..', 12: '?KBBKKKKKKKK....', 13: '?KK.............' },
    },
    stroke: ['', 'mid', 'down+flap', 'mid'], mid: 'mid', down: 'down',
    bubble: [14, 4, 1], z: [10, 0], sweat: [15, 3], wake: [8, 14], splash: [2, 12], spout: [11, 3],
    accent: [
      f(130, { pose: 'flap' }),
      f(120, { fx: [[3, 14, 's']] }),
      f(130, { pose: 'flap', fx: [[2, 14, 'S'], [4, 15, 's']] }),
      f(150, { fx: [[2, 13, 's'], [4, 14, 's']] }),
    ],
    idleAccent: [f(160, { pose: 'flap' }), f(140, { fx: [[3, 14, 's']] }), f(800)],
  },
}

// ── Jellyfish ────────────────────────────────────────────────────────────────

function jellyfish(): Rig {
  const glow = { B: 'H' }
  const jet = (n: number): Cell[] => (n === 0 ? [[7, 16, 'S'], [9, 16, 's']] : [[6, 16, 's'], [10, 16, 's']])
  const pulse = [
    f(120, { pose: 'squash' }),
    f(110, { pose: 'squash', dy: -1, fx: jet(0) }),
    f(140, { pose: 'flare', dy: -1, fx: jet(1) }),
    f(150),
  ]
  const m: MoodOpts = {
    bubble: [13, 3, 1], z: [12, 0], sweat: [14, 4],
    thinkPose: i => (i % 6 < 3 ? 'swayL' : 'swayR'),
    waitPose: i => (['swayL', undefined, 'swayR', undefined] as const)[i],
    errorPose: 'droop',
  }
  const sp: A2[] = [[1, 4], [14, 4]]
  return {
    poses: {
      squash: {
        2: '................', 3: '.....KKKKKK.....', 4: '...KKHHBBBBKK...', 5: '..KBHBBBBBBBBK..',
        11: '....T.TT.T.T....', 12: '....T.T..T.T....', 13: '.....T.TT.T.....', 14: '.....T....T.....',
      },
      flare: { 11: '..T..T.TT.T..T..', 12: '.T...T.T..T...T.', 13: '.T..T...T..T..T.', 14: 'T...T...T...T...' },
      swayL: { 12: '.T..T.T..T..T...', 13: '..T.T..T.T.T....', 14: '.T...T.T..T.....' },
      swayR: { 12: '...T..T.T..T..T.', 13: '....T.T..T.T.T..', 14: '...T...T.T..T...' },
      droop: { 11: '...T.T.TT.T.T...', 12: '...T.T.T..T.T...', 13: '...T.T..T.T.T...', 14: '...T.T..T.T.T...' },
    },
    clips: {
      idle: {
        enter: [],
        loop: [
          f(1000), f(500, { pose: 'swayL' }), f(700, { dy: 1 }), f(110, { eye: 'blink', dy: 1 }),
          f(600, { dy: 1, pose: 'swayR' }), f(800),
          f(140, { pose: 'squash' }), f(160, { dy: -1, pose: 'flare' }), f(900, { dy: -1 }), f(600),
        ],
        still: f(0, { deco: true }),
      },
      waiting: waitingClip(m),
      thinking: thinkingClip(m),
      working: {
        enter: [f(100, { pose: 'squash' }), f(120, { pose: 'flare', dy: -1, fx: jet(0) })],
        loop: [
          ...pulse, ...pulse,
          f(140, { tint: glow }), f(100), f(160, { tint: glow, pose: 'swayL' }), f(120, { pose: 'swayR' }),
        ],
        still: f(0, { pose: 'flare', dy: -1, fx: jet(1) }),
      },
      done: {
        enter: [
          f(100, happy({ pose: 'squash' })),
          f(120, happy({ pose: 'flare', dy: -1, tint: glow, fx: sparkles(sp, 0, 0) })),
          f(140, happy({ dy: -2, tint: glow, fx: sparkles(sp, 1, 0) })),
          f(160, happy({ dy: -1, fx: cat(sparkles(sp, 2, 0), sparkle([8, 1], 0)) })),
          f(160, happy({ pose: 'swayL', fx: sparkle([8, 1], 1) })),
          f(160, happy({ pose: 'swayR', fx: sparkle([8, 1], 2) })),
          f(700, happy()),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m),
    },
  }
}

// ── Octopus ──────────────────────────────────────────────────────────────────

function octopus(): Rig {
  const sp: A2[] = [[1, 5], [14, 5]]
  const m: MoodOpts = {
    bubble: [13, 3, 1], z: [12, 0], sweat: [13, 3],
    thinkPose: i => (i % 6 === 3 ? 'waveA' : i % 6 === 4 ? 'waveB' : undefined),
    waitPose: i => (i === 3 ? 'tuck' : undefined),
  }
  const ink: Cell[][] = [
    [[2, 13, 'I'], [1, 14, 'I'], [2, 14, 'I']],
    [[1, 12, 'I'], [2, 12, 'I'], [0, 13, 'I'], [1, 13, 'I'], [2, 13, 'I'], [3, 13, 'I'], [0, 14, 'I'], [1, 14, 'I'], [2, 14, 'I'], [3, 14, 'I']],
    [[0, 11, 'I'], [1, 11, 'I'], [0, 12, 'I'], [1, 12, 'I'], [3, 12, 'I'], [0, 13, 'I'], [2, 13, 'I'], [4, 13, 'I'], [1, 14, 'I'], [3, 14, 'I']],
    [[0, 10, 'I'], [0, 12, 'I'], [2, 12, 'I'], [4, 14, 'I']],
  ]
  return {
    poses: {
      waveA: { 12: '..KK.KBKKKKBK.KK', 13: '...KK....KK.....' },
      waveB: { 12: 'KK.KBKKKKBK.KK..', 13: '.....KK....KK...' },
      tuck: { 10: '..KBKBBBBBBKBK..', 11: '..KBKBKBBKBKBK..', 12: '...KK.KKKK.KK...', 13: '................' },
      flare: { 10: 'KBBKKBBBBBBKKBBK', 11: 'KKK.KBKBBKBK.KKK', 12: '....KBKKKKBK....', 13: '....KK....KK....' },
    },
    clips: {
      idle: {
        enter: [],
        loop: [
          f(1200), f(400, { pose: 'waveA' }), f(400, { pose: 'waveB' }), f(400, { pose: 'waveA' }),
          f(900), f(110, { eye: 'blink' }), f(1000, { pose: 'tuck', dy: 1 }), f(1200),
        ],
        still: f(0, { deco: true }),
      },
      waiting: waitingClip(m),
      thinking: thinkingClip(m),
      working: {
        enter: [f(100, { pose: 'tuck', dy: 1 }), f(120, { pose: 'flare', dy: -1 })],
        loop: [
          ...repeat(3, i => [f(100, { pose: 'waveA', dy: i === 1 ? 1 : 0 }), f(100, { pose: 'waveB', dy: i === 1 ? 1 : 0 })]),
          f(120, { pose: 'tuck', dy: 1 }),
          f(130, { pose: 'flare', dy: -1, fx: [[7, 15, 'S'], [8, 16, 's']] }),
          f(120, { fx: [[6, 15, 's'], [9, 15, 's']] }),
        ],
        still: f(0, { pose: 'waveA' }),
      },
      done: {
        enter: [
          f(100, happy({ pose: 'tuck', dy: 1 })),
          f(110, happy({ pose: 'flare', dy: -2, fx: sparkles(sp, 0, 0) })),
          f(120, happy({ pose: 'waveA', dy: -2, fx: sparkles(sp, 1, 0) })),
          f(140, happy({ pose: 'waveB', dy: -1, fx: sparkles(sp, 2, 0) })),
          f(140, happy({ pose: 'waveA' })),
          f(140, happy({ pose: 'waveB' })),
          f(700, happy()),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(160, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[0] }),
        f(200, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[1] }),
        f(320, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[2] }),
        f(320, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[3] }),
        f(800, { eye: 'x', pose: 'tuck', dy: 1 }),
      ]),
    },
  }
}

// ── Pufferfish ───────────────────────────────────────────────────────────────

function pufferfish(): Rig {
  const puff = [
    '.....K....K.....', '..K..KKKKKK..K..', '...KKBBBBBBKK...', 'K.KBBBBBBBBBBK.K',
    '.KBBBBBBBBBBBBK.', '.KBBBBBBBBBWEBK.', 'KBBBBBBBBBBEEBBK', 'KBBBBBBBBBBBBBPK',
    'KBBDBDBDBDBBBBBK', '.KLLLLLLLLLLLLK.', '.KLLLLLLLLLLLLK.', 'K.KLLLLLLLLLLK.K',
    '...KKLLLLLLKK...', '..K..KKKKKK..K..', '.....K....K.....',
  ]
  // Same inflated body with the spikes pulled in.
  const smooth = puff.map((row, y) => {
    if (y === 0 || y === 14) return '................'
    if (y === 1 || y === 13) return '.....KKKKKK.....'
    return y === 3 || y === 11 ? `..${row.slice(2, 14)}..` : row
  })
  const pop: Cell[][] = [
    [[1, 1, 'S'], [14, 1, 'S'], [0, 9, 'S'], [15, 9, 'S'], [7, 14, 'S']],
    [[0, 0, 's'], [15, 0, 's'], [0, 11, 's'], [15, 11, 's'], [6, 15, 's'], [9, 15, 's']],
    [[1, 0, 's'], [14, 0, 's']],
  ]
  const m: MoodOpts = { bubble: [14, 3, 1], z: [13, 0], sweat: [15, 2] }
  return {
    poses: {
      puff: Object.fromEntries(puff.map((row, y) => [y, row])),
      smooth: Object.fromEntries(smooth.map((row, y) => [y, row])),
    },
    clips: {
      idle: {
        enter: [],
        loop: [
          f(1400), f(1200, { dy: 1 }),
          f(90, { pose: 'puff' }), f(110, { pose: 'smooth' }), f(80),
          f(1100), f(110, { eye: 'blink' }), f(1300), f(1200, { dy: 1 }),
        ],
        still: f(0, { deco: true }),
      },
      waiting: waitingClip(m),
      thinking: thinkingClip(m),
      working: {
        enter: [f(80, { pose: 'smooth' }), f(120, { pose: 'puff' })],
        loop: [
          ...repeat(2, () => [
            f(140, { pose: 'puff' }), f(140, { pose: 'puff', dy: 1 }),
            f(140, { pose: 'smooth', dy: 1 }), f(140, { pose: 'puff' }),
          ]),
          f(100, { fx: pop[0] }), f(110, { fx: pop[1] }), f(90, { pose: 'smooth' }), f(110, { pose: 'puff' }),
        ],
        still: f(0, { pose: 'puff' }),
      },
      done: {
        enter: [
          f(100, happy({ pose: 'puff' })),
          f(140, happy({ pose: 'puff', dy: -1 })),
          f(100, happy({ pose: 'smooth' })),
          f(110, happy({ fx: pop[0] })),
          f(150, happy({ dy: -1, fx: pop[1] })),
          f(160, happy({ fx: pop[2] })),
          f(700, happy()),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(100, { eye: 'x', pose: 'smooth' }),
        f(900, { eye: 'x', pose: 'puff' }),
        f(120, { eye: 'x', pose: 'smooth' }),
        f(500, { eye: 'x', dy: 1, fx: sweat([15, 2], 0) }),
        f(320, { eye: 'x', dy: 1, fx: sweat([15, 2], 1) }),
        f(600, { eye: 'x', dy: 1 }),
      ]),
    },
  }
}

// ── Schools (group avatars) ──────────────────────────────────────────────────

interface SchoolRig extends MoodOpts {
  members: readonly Rect[]
  /** Working formation: offsets per frame (8 frames) per member. */
  swim: (t: number, i: number) => Off
  scatter: readonly Off[]
  sparkles: readonly A2[]
  spout?: A2
  wake?: A2
}

function school(r: SchoolRig): Rig {
  const n = r.members.length
  const offs = (fn: (i: number) => Off): Off[] => Array.from({ length: n }, (_, i) => fn(i))
  const rest = offs(() => [0, 0])
  const ripple = (j: number) => offs(i => (i === j ? [0, -1] : [0, 0]))
  const jump = [0, -1, -2, -2, -1, 0]
  const jumpFrames = jump.length + n - 1
  const spoutFx = r.spout ? spout(r.spout) : []
  const lead = (d: Off) => offs(i => (i === 0 ? d : [0, 0]))
  const m: MoodOpts = {
    ...r,
    sleepy: 'blink',
    thinkParts: i => (i % 6 === 3 || i % 6 === 4 ? lead([0, 1]) : undefined),
    errorParts: r.scatter,
  }
  const half = r.scatter.map(([x]) => [Math.sign(x), 0] as const)
  return {
    members: r.members,
    clips: {
      idle: {
        enter: [],
        loop: [
          f(1400), ...rest.map((_, j) => f(240, { parts: ripple(j) })),
          f(1200), f(110, { eye: 'blink' }), f(1500),
          ...rest.map((_, j) => f(240, { parts: ripple(n - 1 - j) })), f(1100),
        ],
        still: f(0, { deco: true }),
      },
      waiting: waitingClip(m),
      thinking: thinkingClip(m),
      working: {
        enter: [f(100, { parts: offs(i => r.swim(7, i)) })],
        loop: Array.from({ length: 8 }, (_, t) => f(120, {
          parts: offs(i => r.swim(t, i)),
          fx: r.wake ? wake(r.wake, t % 4) : undefined,
        })),
        still: f(0, { parts: offs(i => r.swim(1, i)) }),
      },
      done: {
        enter: [
          ...Array.from({ length: jumpFrames }, (_, t) => f(120, happy({
            parts: offs(i => [0, jump[t - i] ?? 0]),
            fx: cat(spoutFx[t], sparkles(r.sparkles, t - 1)),
          }))),
          ...(spoutFx.length > jumpFrames ? spoutFx.slice(jumpFrames).map(fx => f(140, happy({ fx }))) : []),
          f(700, happy()),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(160, { eye: 'x', parts: r.scatter }),
        f(500, { eye: 'x', parts: r.scatter, fx: sweat(r.sweat, 0) }),
        f(320, { eye: 'x', parts: r.scatter, fx: sweat(r.sweat, 1) }),
        f(700, { eye: 'x', parts: r.scatter }),
        f(160, { eye: 'x', parts: half }),
      ]),
    },
  }
}

const wave8 = [0, 1, 1, 0, 0, -1, -1, 0] as const
const at8 = (t: number) => wave8[((t % 8) + 8) % 8]!

const SCHOOLS: Record<string, SchoolRig> = {
  pod: {
    members: [[0, 0, 15, 8], [0, 9, 15, 15]],
    swim: (t, i) => [0, -at8(t + i * 2)],
    scatter: [[-1, -1], [1, 1]],
    bubble: [13, 3, 1], z: [12, 0], sweat: [14, 3], spout: [9, 2], wake: [6, 15],
    sparkles: [[1, 1], [14, 8]],
  },
  'pod-reef': {
    members: [[0, 0, 10, 6], [8, 7, 15, 11], [0, 11, 8, 15]],
    swim: (t, i) => [Math.max(0, at8(t + i * 3)), i === 1 ? -Math.min(0, at8(t + 2)) : 0],
    scatter: [[-1, -1], [1, 0], [-1, 1]],
    bubble: [12, 3, 1], z: [11, 0], sweat: [10, 2],
    sparkles: [[1, 8], [14, 13]],
  },
  'pod-circle': {
    members: [[0, 0, 10, 3], [11, 4, 15, 9], [0, 8, 4, 13], [5, 10, 15, 15]],
    swim: (t, i) => {
      const dir = ([[1, 0], [0, 1], [0, -1], [-1, 0]] as const)[i]!
      const s = Math.max(0, at8(t + [0, 2, 6, 4][i]!))
      return [dir[0] * s, dir[1] * s]
    },
    scatter: [[0, -1], [1, 0], [-1, 0], [0, 1]],
    bubble: [14, 3, 1], z: [12, 0], sweat: [1, 0],
    sparkles: [[8, 7], [1, 4]],
  },
  'pod-tide': {
    members: [[0, 0, 15, 6], [4, 7, 11, 12], [0, 12, 15, 14, true]],
    swim: (t, i) => (i === 0 ? [0, -Math.max(0, at8(t))] : i === 1 ? [at8(t + 2), 0] : [at8(t + 4), 0]),
    scatter: [[0, -1], [1, 0], [0, 1]],
    bubble: [14, 3, 1], z: [13, 7], sweat: [14, 7],
    sparkles: [[1, 9], [14, 9]],
  },
}

function rigFor(id: string): Rig {
  const swim = SWIMMERS[id]
  if (swim) return swimmer(swim)
  const pod = SCHOOLS[id]
  if (pod) return school(pod)
  if (id === 'jellyfish') return jellyfish()
  if (id === 'octopus') return octopus()
  if (id === 'pufferfish') return pufferfish()
  return { clips: Object.fromEntries(AVATAR_CLIP_NAMES.map(name => [name, { enter: [], loop: [], still: f(0, { deco: true }) }])) as unknown as ClipSet }
}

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

/** Composes one frame into a 16×16 grid of palette keys (`.` is empty). */
function composeGrid(preset: AvatarPreset, rig: Rig, spec: FrameSpec): string[][] {
  const g = preset.sprite.map(row => row.padEnd(N, '.').split(''))
  if (!spec.deco) for (const row of g) for (let x = 0; x < N; x++) if (row[x] === 'S' || row[x] === 's') row[x] = '.'
  applyPoses(g, rig.poses, spec.pose)
  if (spec.eye && spec.eye !== 'open') for (const eye of findEyes(g)) applyEye(g, eye, spec.eye)
  if (spec.tint) for (const row of g) for (let x = 0; x < N; x++) row[x] = spec.tint[row[x]!] ?? row[x]!

  const out = Array.from({ length: N }, () => Array<string>(N).fill('.'))
  const dx = spec.dx ?? 0, dy = spec.dy ?? 0
  const put = (x: number, y: number, c: string) => { if (x >= 0 && x < N && y >= 0 && y < N) out[y]![x] = c }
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
    if (c === 'W' || out[py]![px] === '.') out[py]![px] = c
  }
  return out
}

function toPaths(grid: string[][], palette: Record<string, string>): ColorPath[] {
  const byColor = new Map<string, string>()
  grid.forEach((row, y) => {
    let x = 0
    while (x < N) {
      const c = row[x]!
      if (c === '.') { x++; continue }
      let w = 1
      while (x + w < N && row[x + w] === c) w++
      const color = palette[c] ?? FX_COLORS[c] ?? (c === 'K' ? OUTLINE : '#ff00ff')
      byColor.set(color, `${byColor.get(color) ?? ''}M${x} ${y}h${w}v1h-${w}z`)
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

/** Debug view of a clip frame as text rows (`part` is `enter`, `loop` or `still`). */
export function avatarFrameRows(presetId: string, name: AvatarClipName, part: 'enter' | 'loop' | 'still', index = 0): string[] {
  const preset = getPreset(presetId)
  if (!preset) throw new Error(`Unknown avatar preset: ${presetId}`)
  const rig = rigOf(presetId)
  const spec = part === 'still' ? rig.clips[name].still : rig.clips[name][part][index]
  if (!spec) throw new Error(`No frame ${part}[${index}] in ${presetId}:${name}`)
  return composeGrid(preset, rig, spec).map(row => row.join(''))
}

/** Number of frames in each part of a clip, for previews and tests. */
export function avatarClipShape(presetId: string, name: AvatarClipName): { enter: number[]; loop: number[] } {
  const spec = rigOf(presetId).clips[name]
  return { enter: spec.enter.map(s => s.ms), loop: spec.loop.map(s => s.ms) }
}
