import type { PublicBotRecord } from '@cete/contracts/types.ts'
import React from 'react'
import { prefersLessMotion, subscribeWorkbenchPreferences } from '../../preferences/workbenchPreferences.ts'
import { hashAvatarSeed } from '@cete/contracts/avatars.ts'
import { AVATAR_PRESETS, avatarPresetsFor, getPreset, LETTER_PRESET, photoSource, resolvePresetId, spriteFor } from './presets.ts'
import { avatarClip, type SpriteFrame } from './renderer.ts'
import type { AvatarCue, AvatarState } from './motion.ts'

export { AVATAR_PRESETS, avatarPresetsFor, getPreset, LETTER_PRESET, photoSource, resolvePresetId }
export type { AvatarPreset } from './presets.ts'
export type { AvatarCue, AvatarState }

// ── Cue bus: one-shot reactions (done / error) addressed by avatar seed ──────

const cueListeners = new Map<string, Set<(cue: AvatarCue) => void>>()

/** Plays a one-shot reaction on every mounted, animated or reactive avatar with this seed. */
export function playAvatarCue(seed: string, cue: AvatarCue) {
  cueListeners.get(seed)?.forEach(listener => listener(cue))
}

// A single media query covers every avatar. Static history never subscribes.
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const motionListeners = new Set<() => void>()
const notifyMotion = () => motionListeners.forEach(listener => listener())
const readMotion = () => prefersLessMotion() || !!reducedMotion?.matches
const noMotion = () => true
const noSubscription = () => () => {}
function subscribeMotion(listener: () => void) {
  const unsubscribe = subscribeWorkbenchPreferences(listener)
  motionListeners.add(listener)
  if (motionListeners.size === 1) reducedMotion?.addEventListener('change', notifyMotion)
  return () => {
    unsubscribe()
    motionListeners.delete(listener)
    if (!motionListeners.size) reducedMotion?.removeEventListener('change', notifyMotion)
  }
}

/** Play a sequence once or loop a suffix, pausing when the page is hidden. */
function playFrames(
  frames: readonly SpriteFrame[],
  start: number,
  loopFrom: number,
  onFrame: (frame: SpriteFrame | null) => void,
) {
  let index = start
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = () => {
    const frame = frames[index]
    onFrame(frame ?? null)
    if (!frame) {
      document.removeEventListener('visibilitychange', onVisibility)
      return
    }
    if (document.hidden) return
    timer = setTimeout(() => {
      index++
      if (index === frames.length && loopFrom >= 0) index = loopFrom
      show()
    }, frame.ms)
  }
  const onVisibility = () => {
    clearTimeout(timer)
    if (loopFrom < 0) {
      // Do not replay a stale completion after returning from another tab.
      document.removeEventListener('visibilitychange', onVisibility)
      onFrame(null)
    } else if (!document.hidden) show()
  }
  document.addEventListener('visibilitychange', onVisibility)
  show()
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

function useSpriteFrame(presetId: string | null, state: AvatarState, animate: boolean, reactive: boolean, seed: string): SpriteFrame | null {
  const enabled = Boolean(presetId) && (animate || reactive)
  const reduced = React.useSyncExternalStore(enabled ? subscribeMotion : noSubscription, enabled ? readMotion : noMotion, noMotion)
  const canReact = enabled && !reduced
  const clip = presetId ? avatarClip(presetId, state === 'failed' ? 'error' : state) : null
  const [base, setBase] = React.useState<{ clip: typeof clip; frame: SpriteFrame } | null>(null)
  const [reaction, setReaction] = React.useState<{ seed: string; presetId: string; frame: SpriteFrame } | null>(null)

  React.useEffect(() => {
    if (!clip || !animate || reduced) {
      setBase(null)
      return
    }
    const frames = [...clip.enter, ...clip.loop]
    const loopFrom = clip.loop.length ? clip.enter.length : -1
    const offset = state === 'idle' && loopFrom >= 0 ? loopFrom + hashAvatarSeed(seed) % clip.loop.length : 0
    return playFrames(frames, offset, loopFrom, frame => setBase(frame ? { clip, frame } : null))
  }, [clip, animate, reduced, seed, state])

  // The turn may finish in the same chunk that changes the base state.
  // Keep reactions independent and coalesce repeated completion events.
  React.useEffect(() => {
    setReaction(null)
    if (!canReact || !presetId) return
    let stop: (() => void) | undefined
    let playing: AvatarCue | undefined
    const listener = (cue: AvatarCue) => {
      if (document.hidden || playing === cue) return
      stop?.()
      playing = cue
      stop = playFrames(avatarClip(presetId, cue).enter, 0, -1, frame => {
        if (!frame) playing = undefined
        setReaction(frame ? { seed, presetId, frame } : null)
      })
    }
    let set = cueListeners.get(seed)
    if (!set) { set = new Set(); cueListeners.set(seed, set) }
    set.add(listener)
    return () => {
      stop?.()
      set.delete(listener)
      if (!set.size) cueListeners.delete(seed)
    }
  }, [presetId, seed, canReact])

  if (!clip || reduced) return clip?.still ?? null
  if (reaction?.seed === seed && reaction.presetId === presetId) return reaction.frame
  return animate && base?.clip === clip ? base.frame : clip.still
}

function SpriteSvg({ frame, size }: { frame: SpriteFrame; size: number }) {
  return (
    <svg className="cete_px" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {frame.paths.map(p => <path key={p.c} d={p.d} fill={p.c} />)}
    </svg>
  )
}

/** Static or animated sprite for a preset (used by pickers and previews). */
export function PixelSprite({ presetId, size = 32, state = 'idle', animate = false }: {
  presetId: string
  size?: number
  state?: AvatarState
  animate?: boolean
}) {
  const frame = useSpriteFrame(getPreset(presetId) ? presetId : null, state, animate, false, presetId)
  return frame ? <SpriteSvg frame={frame} size={size} /> : null
}

export interface BotAvatarProps {
  preset?: string
  seed: string
  /** Behind a letter. Pictures do not use it. */
  color?: string
  letter: string
  size?: number
  state?: AvatarState
  /** Loop the state's animation (reserve for the active speaker and hero avatars). */
  animate?: boolean
  /** Stay still but play one-shot done/error cues addressed to this seed. */
  reactive?: boolean
  className?: string
}

// Pale letter badges need dark text.
function tileLuminance(color: string): number {
  const hex = color.trim()
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return 0.1
  const linear = (start: number) => {
    const v = Number.parseInt(hex.slice(start, start + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5)
}

function StatusGlyph({ state }: { state: AvatarState }) {
  return (
    <span className="cete_av_status" aria-hidden="true">
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges">
        <path fill="currentColor" d={state === 'failed' ? 'M1 1h1v1h1v1h1v-1h1v-1h1v1h-1v1h-1v1h1v1h1v1h-1v-1h-1v-1h-1v1h-1v1h-1v-1h1v-1h1v-1h-1v-1h-1z' : state === 'working' ? 'M2 1h1v1h1v1h1v1h-1v1h-1v1h-1z' : 'M1 3h1v1h-1zM3 3h1v1h-1zM5 3h1v1h-1z'} />
      </svg>
    </span>
  )
}

// Small creatures inside text and the large ones on empty pages stand by themselves.
const DISC_SIZES = [22, 56] as const

/** The bot's sea creature on a faint grey disc, a photo, or a coloured letter badge. */
export function BotAvatar({ preset, seed, color = '#334155', letter, size = 32, state = 'idle', animate = false, reactive = false, className }: BotAvatarProps) {
  const source = photoSource(preset)
  const [missing, setMissing] = React.useState<string>()
  const photo = source !== missing ? source : undefined
  // A photo that is gone falls back to the default picture.
  const presetId = spriteFor(source && !photo ? undefined : preset, seed)
  const tile = React.useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = React.useState(true)
  React.useEffect(() => {
    if (!animate || !tile.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => setVisible(!!entries.at(-1)?.isIntersecting))
    observer.observe(tile.current)
    return () => observer.disconnect()
  }, [animate])
  const frame = useSpriteFrame(presetId, state, animate && visible, reactive, seed)
  const disc = !!frame && size >= DISC_SIZES[0] && size < DISC_SIZES[1]
  return (
    <span
      ref={tile}
      className={`cete_av${className ? ` ${className}` : ''}`}
      data-photo={photo ? true : undefined}
      data-letter={frame || photo ? undefined : 'true'}
      data-disc={disc || undefined}
      data-state={state}
      data-contrast={!frame && !photo && tileLuminance(color) > 0.18 ? 'light' : undefined}
      style={{
        width: size, height: size, borderRadius: disc || photo ? '50%' : Math.max(4, Math.round(size * 0.26)),
        ...(!frame && !photo && { ['--cete-av-bg' as string]: color }),
      }}
    >
      {frame ? (
        <SpriteSvg frame={frame} size={disc ? Math.round(size * 0.76) : size} />
      ) : (
        <>
          {photo ? <img src={photo} alt="" draggable={false} onError={() => setMissing(photo)} />
            : <span className="cete_av_letter" data-text={letter} style={{ fontSize: Math.max(10, Math.round(size * 0.42)) }} />}
          {state === 'thinking' || state === 'working' || state === 'failed' ? <StatusGlyph state={state} /> : null}
        </>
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

  const W1 = ['#b1a4ff', '#3b82f6', '#4d6bfe', '#6366f1', '#818cf8']
  const W2 = ['#a78bfa', '#818cf8', '#b1a4ff', '#d4aafb', '#f6b897']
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
        grid[py]![px] = isBelly ? (sx > 68 ? '#f3efff' : '#e2dbff') : pickGrad(W1, sx)
        grid[N - 1 - py]![N - 1 - px] = isBelly ? (sx > 68 ? '#f0f9ff' : '#ffebdc') : pickGrad(W2, sx)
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
    [23, 20, '#c4b5fd'], [24, 20, '#c4b5fd'],
    [23, 21, '#e2dbff'], [24, 21, '#e2dbff'],
    [22, 22, '#e2dbff'], [23, 22, '#f3efff'], [24, 22, '#f3efff'], [25, 22, '#e2dbff'],
    [20, 23, '#c4b5fd'], [21, 23, '#e2dbff'], [22, 23, '#f3efff'], [23, 23, '#ffffff'], [24, 23, '#ffffff'], [25, 23, '#f3efff'], [26, 23, '#e2dbff'], [27, 23, '#c4b5fd'],
    [20, 24, '#c4b5fd'], [21, 24, '#e2dbff'], [22, 24, '#f3efff'], [23, 24, '#ffffff'], [24, 24, '#ffffff'], [25, 24, '#f3efff'], [26, 24, '#e2dbff'], [27, 24, '#c4b5fd'],
    [22, 25, '#e2dbff'], [23, 25, '#f3efff'], [24, 25, '#f3efff'], [25, 25, '#e2dbff'],
    [23, 26, '#e2dbff'], [24, 26, '#e2dbff'],
    [23, 27, '#c4b5fd'], [24, 27, '#c4b5fd'],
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
    { c: '#b1a4ff', o: 0.22, d: outerSegs.join('') },
    { c: '#c4b5fd', o: 0.24, d: innerSegs.join('') },
    { c: '#c4b5fd', o: 0.85, d: 'M39 10h1v1h-1zM8 37h1v1h-1z' },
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
          <stop offset="0" stopColor="#b1a4ff" stopOpacity="0.38" />
          <stop offset="0.55" stopColor="#4d6bfe" stopOpacity="0.14" />
          <stop offset="1" stopColor="#09102b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={core} cx="0.5" cy="0.5" r="0.16">
          <stop offset="0" stopColor="#f3efff" stopOpacity="0.65" />
          <stop offset="0.5" stopColor="#b1a4ff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#b1a4ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="48" height="48" rx="11" fill={`url(#${bg})`} />
      <rect width="48" height="48" rx="11" fill={`url(#${aura})`} />
      <rect width="48" height="48" rx="11" fill={`url(#${core})`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="10.5" fill="none" stroke="#c4b5fd" strokeOpacity="0.24" strokeWidth="1" />
      <g shapeRendering="crispEdges">
        {paths.map((p, i) => <path key={i} fill={p.c} opacity={p.o} d={p.d} />)}
      </g>
    </svg>
  )
}

/** Reactions stay legible from 24px, which includes the sidebar and header. Smaller chips keep still. */
export const avatarFor = (b: PublicBotRecord, size: number, state: AvatarState = 'idle', animate = false) => (
  <BotAvatar preset={b.avatarPreset} seed={b.id} color={b.avatarColor} letter={b.avatarEmoji} size={size} state={state} animate={animate} reactive={size >= 24} />
)
