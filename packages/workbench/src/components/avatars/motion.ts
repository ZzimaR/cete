/** `failed` plays the error reaction once, then stays slumped until something changes. */
export type AvatarState = 'idle' | 'waiting' | 'thinking' | 'working' | 'failed'
/** One-shot reactions played on top of the current state. */
export type AvatarCue = 'done' | 'error'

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
export type EyeMood = 'open' | 'blink' | 'half' | 'up' | 'happy' | 'x'
/** Row overrides; `?` keeps the underlying pixel, shorter strings only replace a prefix. */
export type Poses = Record<string, Record<number, string>>

export interface FrameSpec {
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
export type AvatarClipName = Exclude<AvatarState, 'failed'> | AvatarCue
type ClipSet = Record<AvatarClipName, ClipSpec>
export interface Rig { poses?: Poses; members?: readonly Rect[]; clips: ClipSet }

export const AVATAR_CLIP_NAMES: readonly AvatarClipName[] = ['idle', 'waiting', 'thinking', 'working', 'done', 'error']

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
      f(150, { eye: 'up', dy: 1, pose: pose(3), parts: parts(3) }),
      f(120, { eye: 'up', pose: pose(3), parts: parts(3) }),
    ],
    loop: Array.from({ length: 12 }, (_, i) => f(i % 6 === 5 ? 400 : i === 9 ? 120 : 180, {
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
      f(90, { eye: 'blink', dx: -1 }), f(110, { eye: 'x', dx: 1 }),
      ...(middle ?? [
        f(200, { ...slump, fx: sweat(o.sweat, 0) }), f(180, { ...slump, fx: sweat(o.sweat, 1) }),
        f(220, slump),
      ]),
      f(110, { eye: 'blink' }), f(100),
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
  // Glide between tail strokes so a long tool call does not vibrate in place.
  const stroke = r.stroke.map((pose, i) => f([190, 130, 150, 130][i]!, {
    pose, dy: [0, 1, 1, 0][i], fx: wake(r.wake, i),
  }))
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
        loop: [...stroke, f(210), ...stroke, ...r.accent, f(240)],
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
          f(220, happy()), f(100),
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
          f(220, happy()), f(100),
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
      waveA: { 12: '.KBKKBKBBKBKKBK.', 13: '..K.KKKKKKKK.K..' },
      waveB: { 11: 'KBKKBBKBBKBBKKBK', 12: 'KK..KBKBBKBK..KK', 13: '....KKKKKKKK....' },
      tuck: { 10: '..KBDBBDDBBDBK..', 11: '..KBKBKBBKBKBK..', 12: '..KKKKKKKKKKKK..', 13: '................' },
      flare: { 10: 'KBBKDBBDDBBDKBBK', 11: 'KKKKBBKBBKBBKKKK', 12: '....KBKBBKBK....', 13: '....KKKKKKKK....' },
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
          f(220, happy()), f(100),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(160, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[0] }),
        f(200, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[1] }),
        f(160, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[2] }),
        f(120, { eye: 'x', pose: 'tuck', dy: 1, fx: ink[3] }),
        f(160, { eye: 'x', pose: 'tuck', dy: 1 }),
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
          f(220, happy()), f(100),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(100, { eye: 'x', pose: 'smooth' }),
        f(180, { eye: 'x', pose: 'puff' }),
        f(120, { eye: 'x', pose: 'smooth' }),
        f(150, { eye: 'x', dy: 1, fx: sweat([15, 2], 0) }),
        f(150, { eye: 'x', dy: 1, fx: sweat([15, 2], 1) }),
        f(150, { eye: 'x', dy: 1 }),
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
  /** Idle move of each member. The default is one pixel up. */
  nudge?: readonly Off[]
  /** Members that share an outline celebrate as one, this high. */
  leap?: number
}

function school(r: SchoolRig): Rig {
  const n = r.members.length
  const offs = (fn: (i: number) => Off): Off[] => Array.from({ length: n }, (_, i) => fn(i))
  const rest = offs(() => [0, 0])
  const ripple = (j: number) => offs(i => (i === j ? r.nudge?.[i] ?? [0, -1] : [0, 0]))
  const jump = [0, -1, -2, -2, -1, 0]
  const leap = (t: number, i: number) => r.leap === undefined ? jump[t - i] ?? 0 : Math.max(jump[t] ?? 0, -r.leap)
  const jumpFrames = jump.length + n - 1
  const spoutFx = r.spout ? spout(r.spout) : []
  const lead = (d: Off) => offs(i => (i === 0 ? d : [0, 0]))
  const m: MoodOpts = {
    ...r,
    sleepy: 'blink',
    thinkParts: i => (i % 6 === 3 || i % 6 === 4 ? lead(r.nudge?.[0] ?? [0, 1]) : undefined),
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
        loop: Array.from({ length: 8 }, (_, t) => f(t % 4 === 3 ? 240 : 150, {
          parts: offs(i => r.swim(t, i)),
          fx: r.wake ? wake(r.wake, t % 4) : undefined,
        })),
        still: f(0, { parts: offs(i => r.swim(1, i)) }),
      },
      done: {
        enter: [
          ...Array.from({ length: jumpFrames }, (_, t) => f(100, happy({
            parts: offs(i => [0, leap(t, i)]),
            fx: cat(spoutFx[t], sparkles(r.sparkles, t - 1)),
          }))),
          ...(spoutFx.length > jumpFrames ? spoutFx.slice(jumpFrames).map(fx => f(140, happy({ fx }))) : []),
          f(220, happy()), f(100),
        ],
        loop: [],
        still: f(0, happy()),
      },
      error: errorClip(m, [
        f(160, { eye: 'x', parts: r.scatter }),
        f(160, { eye: 'x', parts: r.scatter, fx: sweat(r.sweat, 0) }),
        f(150, { eye: 'x', parts: r.scatter, fx: sweat(r.sweat, 1) }),
        f(130, { eye: 'x', parts: r.scatter }),
        f(160, { eye: 'x', parts: half }),
      ]),
    },
  }
}

const wave8 = [0, 1, 1, 0, 0, -1, -1, 0] as const
const at8 = (t: number) => wave8[((t % 8) + 8) % 8]!

const SCHOOLS: Record<string, SchoolRig> = {
  'pod-crew': {
    members: [[0, 0, 15, 8], [0, 9, 7, 15], [8, 9, 15, 15]],
    nudge: [[0, 1], [-1, 0], [1, 0]], leap: 2,
    swim: (t, i) => [[0, Math.max(0, at8(t))], [Math.min(0, at8(t + 3)), 0], [Math.max(0, at8(t + 6)), 0]][i] as unknown as Off,
    scatter: [[0, 1], [-1, 0], [1, 0]],
    bubble: [13, 6, 1], z: [13, 2], sweat: [13, 3], spout: [7, 1],
    sparkles: [[1, 4], [14, 5]],
  },
  'pod-calf': {
    members: [[0, 0, 15, 9], [0, 10, 15, 15]],
    nudge: [[0, 1], [-1, 0]], leap: 1,
    swim: (t, i) => i === 0 ? [0, Math.max(0, at8(t))] : [at8(t + 3), 0],
    scatter: [[0, 1], [1, 0]],
    bubble: [14, 2, 1], z: [13, 0], sweat: [15, 3], spout: [10, 1], wake: [3, 13],
    sparkles: [[2, 1], [2, 12]],
  },
  'pod-boat': {
    members: [[0, 0, 15, 14], [0, 15, 15, 15, true]],
    nudge: [[0, -1], [1, 0]], leap: 1,
    swim: (t, i) => i === 0 ? [0, Math.min(0, at8(t))] : [t % 8, 0],
    scatter: [[1, 0], [-1, 0]],
    bubble: [13, 4, 1], z: [13, 0], sweat: [14, 3],
    sparkles: [[2, 3], [14, 4]],
  },
  'pod-submarine': {
    members: [[8, 1, 11, 3], [0, 4, 15, 15]],
    nudge: [[0, 1], [0, -1]], leap: 1,
    swim: t => [0, Math.max(0, at8(t))],
    scatter: [[0, 2], [0, 1]],
    bubble: [3, 4, 1], z: [13, 0], sweat: [14, 3], wake: [4, 15],
    sparkles: [[2, 3], [14, 3]],
  },
  'pod-lighthouse': {
    members: [[0, 3, 3, 6], [12, 3, 15, 6], [0, 0, 15, 15]],
    nudge: [[1, 0], [-1, 0], [0, 0]], leap: 0,
    swim: (t, i) => i === 2 ? [0, 0] : [(i === 0 ? 1 : -1) * Math.max(0, at8(t + i * 4)), 0],
    scatter: [[1, 0], [-1, 0], [0, 0]],
    bubble: [13, 11, 1], z: [12, 8], sweat: [11, 0],
    sparkles: [[2, 1], [13, 9]],
  },
  pod: {
    members: [[0, 0, 15, 8], [0, 9, 15, 15]],
    nudge: [[1, 0], [-1, 0]], leap: 1,
    swim: (t, i) => [i === 0 ? Math.max(0, at8(t)) : Math.min(0, at8(t + 4)), 0],
    scatter: [[1, 0], [-1, 0]],
    bubble: [14, 3, 1], z: [13, 0], sweat: [15, 4], spout: [10, 1],
    sparkles: [[1, 1], [0, 13]],
  },
  // The coral stays put and only the fish swims.
  'pod-reef': {
    members: [[8, 7, 15, 12]],
    nudge: [[0, -1]], leap: 1,
    swim: t => [0, Math.min(0, at8(t))],
    scatter: [[0, -1]],
    bubble: [14, 6, 1], z: [14, -1], sweat: [15, 5],
    sparkles: [[2, 0], [2, 9]],
  },
  'pod-circle': {
    members: [[0, 0, 15, 14], [0, 15, 15, 15, true]],
    nudge: [[0, -1], [1, 0]], leap: 1,
    swim: (t, i) => i === 0 ? [0, Math.min(0, at8(t))] : [t % 8, 0],
    scatter: [[1, 0], [-1, 0]],
    bubble: [14, 3, 1], z: [14, -1], sweat: [14, 1],
    sparkles: [[1, 1], [14, 12]],
  },
  // The tail sinks behind the row of foam, which hides the seam.
  'pod-tide': {
    members: [[0, 0, 15, 10], [0, 14, 15, 14, true]],
    nudge: [[0, 1], [1, 0]], leap: 0,
    swim: (t, i) => i === 0 ? [0, Math.max(0, at8(t))] : [t % 8, 0],
    scatter: [[0, 1], [-1, 0]],
    bubble: [13, 9, 1], z: [13, 6], sweat: [14, 6], spout: [8, 1],
    sparkles: [[2, 8], [13, 8]],
  },
}

export function rigFor(id: string): Rig {
  const swim = SWIMMERS[id === 'orca-butler' ? 'orca' : id]
  if (swim) return swimmer(swim)
  const pod = SCHOOLS[id]
  if (pod) return school(pod)
  if (id === 'jellyfish') return jellyfish()
  if (id === 'octopus') return octopus()
  if (id === 'pufferfish') return pufferfish()
  return { clips: Object.fromEntries(AVATAR_CLIP_NAMES.map(name => [name, { enter: [], loop: [], still: f(0, { deco: true }) }])) as unknown as ClipSet }
}
