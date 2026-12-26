import { GROUP_AVATAR_PRESETS } from '../../shared/avatars.ts'
import { localize } from '../i18n.ts'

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

export interface AvatarPreset {
  id: string
  name: string
  /** Suggested tile background colour when the preset is picked. */
  color: string
  /** Theme-specific display colour, independent of the stored swatch. */
  tile: string
  palette: Record<string, string>
  /** Whether the creature's body is very dark and needs extra contrast on dark tiles. */
  darkBody?: boolean
  sprite: string[]
}

export const OUTLINE = '#0b1020'
export const SPOUT = { S: 'var(--cete-spout, #b1bfff)', s: 'var(--cete-foam, #f2efff)' }

export const AVATAR_PRESETS = localize([
  {
    id: 'blue-whale',
    name: '蓝鲸',
    color: '#1e3a8a',
    tile: 'light-dark(#94d3ff, #28559e)',
    palette: { K: OUTLINE, B: '#3973ed', D: '#244ac4', L: '#d3e4fa', G: '#9bb8e1', W: '#ffffff', E: OUTLINE, ...SPOUT },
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
    tile: 'light-dark(#94dafa, #235a88)',
    palette: { K: OUTLINE, B: '#337ce2', D: '#2563b6', L: '#c7eeff', G: '#1655a4', W: '#ffffff', E: OUTLINE, P: '#f7a8c4', ...SPOUT },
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
    color: '#5146a6',
    tile: 'light-dark(#71decb, #45ad9c)',
    darkBody: true,
    palette: { K: OUTLINE, B: '#1e2638', D: '#3f65a4', W: '#f8fafc', E: '#050810', P: '#ff9ec7', ...SPOUT },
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
    tile: 'light-dark(#72b9fe, #2867a3)',
    palette: { K: OUTLINE, B: '#eef4fb', D: '#96c3ee', W: '#ffffff', E: OUTLINE, P: '#ffb3cf', ...SPOUT },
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
    tile: 'light-dark(#c7b9ff, #5d4099)',
    palette: { K: OUTLINE, B: '#946ae1', D: '#7154b6', L: '#ecebfa', P: '#f5aec6', T: '#ffe7ad', W: '#ffffff', E: OUTLINE, ...SPOUT },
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
    color: '#495485',
    tile: 'light-dark(#86dfec, #246380)',
    palette: { K: OUTLINE, B: '#269ab2', D: '#54859e', L: '#e0f1f7', W: '#ffffff', E: OUTLINE, ...SPOUT },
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
    tile: 'light-dark(#e7caff, #64429c)',
    palette: { K: OUTLINE, B: '#c084fc', H: '#f1dcff', W: '#ffffff', E: OUTLINE, P: '#ff8fc0', T: 'var(--cete-tentacle, #e9b8ff)', ...SPOUT },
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
    tile: 'light-dark(#ffcfbb, #893441)',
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
    tile: 'light-dark(#ffe2a2, #975318)',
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
    color: '#38315e',
    tile: 'light-dark(#a2c4ff, #494f97)',
    palette: { K: OUTLINE, B: '#5262ce', D: '#313d96', L: '#c7e2f7', G: '#98aec8', W: '#ffffff', E: OUTLINE, ...SPOUT },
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
    tile: 'light-dark(#d9c6ff, #462f82)',
    palette: { B: '#4269e1', L: '#dceaff', D: '#f6864e', G: '#ffead9', E: '#15264c', W: '#ffffff', ...SPOUT },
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
    tile: 'light-dark(#bceae9, #20525e)',
    palette: { B: '#f66c57', L: '#ffe3a9', D: '#7858d3', G: '#eee8ff', H: '#b4a1ff', E: '#43284c', W: '#ffffff' },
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
    tile: 'light-dark(#bce7ff, #20345c)',
    palette: { B: '#eca673', L: '#ffecdb', D: '#7563e2', G: '#ece7ff', H: '#6897f1', E: '#153051', W: '#ffffff' },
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
    color: '#55334f',
    tile: 'light-dark(#ffd8ed, #512853)',
    palette: { B: '#ffa9bf', L: '#fff0f6', D: '#3c6be6', G: '#d5e2ff', H: '#a271b0', E: '#3c2841', W: '#ffffff' },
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
]) as AvatarPreset[]

// Match the original identity as well as the swatch so a custom colour on
// another avatar never picks up a starter's theme.
const starters: Record<string, { preset: string; color: string; tile?: string }> = {
  'bot-assistant': { preset: 'orca', color: '#4d6bfe', tile: 'light-dark(#ffbc83, #ce8359)' },
  'bot-architect': { preset: 'sperm-whale', color: '#3b5bdb' },
  'bot-researcher': { preset: 'orca', color: '#0891b2' },
  'bot-scribe': { preset: 'beluga', color: '#0ea5e9' },
  'room-council': { preset: 'pod', color: '#7c3aed' },
}

export function presetTileColor(preset: AvatarPreset | undefined, seed: string, color: string): string | undefined {
  if (!preset) return
  const swatch = color.toLowerCase()
  const starter = starters[seed]
  if (starter?.preset === preset.id && swatch === starter.color) return starter.tile ?? preset.tile
  if (swatch === preset.color) return preset.tile
}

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
