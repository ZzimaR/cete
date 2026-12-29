import { BUTLER_ID } from '@cete/contracts/butler.ts'
import { avatarPresetForDisplay, GROUP_AVATAR_PRESETS, isPhoto, LETTER_PRESET, SEA_CREATURE_PRESETS } from '@cete/contracts/avatars.ts'
import { cetePaths } from '@cete/contracts/route.ts'
export { LETTER_PRESET } from '@cete/contracts/avatars.ts'
import { localize } from '../../i18n/index.ts'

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
  /** Stored with the agent and used when it switches to the letter badge. The creature itself has no background. */
  color: string
  palette: Record<string, string>
  sprite: string[]
}

export const OUTLINE = '#0b1020'
export const SPOUT = { S: 'var(--cete-spout, #b1bfff)', s: 'var(--cete-foam, #f2efff)' }

export const AVATAR_PRESETS = localize<AvatarPreset[]>([
  {
    id: 'blue-whale',
    name: SEA_CREATURE_PRESETS['blue-whale'],
    color: '#1e3a8a',
    palette: { K: OUTLINE, B: '#3973ed', H: '#84a9ff', D: '#244ac4', L: '#d3e4fa', G: '#9bb8e1', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '........s...s...',
      '.........S.S....',
      '..........S.....',
      '......KKKKKKKK..',
      '....KKBHHHHHBBK.',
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
    name: SEA_CREATURE_PRESETS['sperm-whale'],
    color: '#334155',
    palette: { K: OUTLINE, B: '#337ce2', D: '#2563b6', H: '#7fb4ff', L: '#c7eeff', W: '#ffffff', E: OUTLINE, P: '#f7a8c4', ...SPOUT },
    sprite: [
      '................',
      '...........s.s..',
      '............S...',
      '...........SS...',
      '.....KKKKKKKKKK.',
      'K...KBHHHHHHHBBK',
      'KK.KBBBBBBBBBBBK',
      'KBKBBBBBBWEBBBBK',
      'KBBBBBBBBEEBBBBK',
      '.KBBBBBBBBBBBBBK',
      '..KBBBDDBBBBBBDK',
      '...KLLLLLKKKKKKK',
      '....KLLLLKWKWK..',
      '.....KKKK.KKK...',
      '................',
      '................',
    ],
  },
  {
    id: 'orca',
    name: SEA_CREATURE_PRESETS.orca,
    color: '#5146a6',
    palette: { K: OUTLINE, B: 'var(--cete-orca, #1e2638)', D: 'var(--cete-orca-fin, #3f65a4)', W: '#f8fafc', E: '#050810', P: '#ff9ec7', ...SPOUT },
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
    name: SEA_CREATURE_PRESETS.beluga,
    color: '#0369a1',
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
    name: SEA_CREATURE_PRESETS.narwhal,
    color: '#312e81',
    palette: { K: OUTLINE, B: '#946ae1', H: '#c3a4ff', D: '#7154b6', L: '#ecebfa', P: '#f5aec6', T: 'var(--cete-tusk, #ffe7ad)', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '...............T',
      '..............T.',
      '.............TT.',
      '......KKKKKKTT..',
      '....KKBHHHBBKK..',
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
    name: SEA_CREATURE_PRESETS.dolphin,
    color: '#495485',
    palette: { K: OUTLINE, B: '#269ab2', H: '#7fd3e2', D: '#54859e', L: '#e0f1f7', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '...........s.s..',
      '....KKK.....S...',
      '.....KBK........',
      '.....KBBKKK.....',
      '....KBHHHBBK....',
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
    name: SEA_CREATURE_PRESETS.jellyfish,
    color: '#581c87',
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
    name: SEA_CREATURE_PRESETS.octopus,
    color: '#7f1d1d',
    palette: { K: OUTLINE, B: '#fb7a63', D: '#d9543f', H: '#ffc2b5', W: '#ffffff', E: OUTLINE, P: '#ff4f8b', ...SPOUT },
    sprite: [
      '................',
      '.s............s.',
      'S...KKKKKKKK...S',
      '...KBHHBBBBBK...',
      '..KBHBBBBBBBBK..',
      '..KBBBBBBBBBBK..',
      '..KBBWEBBWEBBK..',
      '..KBBEEBBEEBBK..',
      '..KPBBBKKBBBPK..',
      '..KBBBBBBBBBBK..',
      '.KBBDBBDDBBDBBK.',
      'KBBKBBKBBKBBKBBK',
      'KBK.KBKBBKBK.KBK',
      '.K..KKKKKKKK..K.',
      '................',
      '................',
    ],
  },
  {
    id: 'pufferfish',
    name: SEA_CREATURE_PRESETS.pufferfish,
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
    name: SEA_CREATURE_PRESETS.humpback,
    color: '#38315e',
    palette: { K: OUTLINE, B: '#5262ce', H: '#8e9bf2', D: '#313d96', L: '#c7e2f7', G: '#98aec8', W: '#ffffff', E: OUTLINE, ...SPOUT },
    sprite: [
      '................',
      '..........s..s..',
      '...........SS...',
      '................',
      '.......KKKKKK...',
      '.....KKDDHHHBK..',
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
    id: 'pod-crew',
    name: GROUP_AVATAR_PRESETS['pod-crew'],
    color: '#2f5fd0',
    palette: { B: '#4a86f2', D: '#f27f59', G: '#d9603c', H: '#9a7af0', T: '#7657cf', L: '#a9cbff', A: '#ffc2a6', C: '#cdbcff', F: '#2f5fd0', K: OUTLINE, E: OUTLINE, P: '#f7a8c4', ...SPOUT },
    sprite: [
      '......s..s......',
      '.......SS.......',
      '.....KKKKKK.....',
      '....KBLBBBBK....',
      '...KBBBBBBBBK...',
      '...KBBEBBEBBK...',
      '...KBPBBBBPBK...',
      '...KFBBBBBBFK...',
      '..KKKKKKKKKKKK..',
      '.KDADDKKKKHCHHK.',
      'KDDDDDDKKHHHHHHK',
      'KDEDDEDKKHEHHEHK',
      'KPDDDDPKKPHHHHPK',
      'KDDGDGDKKTHHHHTK',
      '.KKKKKK..KKKKKK.',
      '................',
    ],
  },
  {
    id: 'pod-calf',
    name: GROUP_AVATAR_PRESETS['pod-calf'],
    color: '#1f7f86',
    palette: { B: '#4a86f2', D: '#2f5fd0', L: '#d3e4fa', H: '#3fc0b4', G: '#d6f6f0', K: OUTLINE, E: OUTLINE, W: '#ffffff', ...SPOUT },
    sprite: [
      '.........s.s....',
      '..........S.....',
      '.....KKKKKKKK...',
      'K.K.KBBBBBBBBK..',
      'KBKKBBBBBBBBBBK.',
      'KBBBBBBBBBWEBBK.',
      '.KBBBBBBBBEEBBK.',
      '.KDDBBLLLLLLLLK.',
      '..KKDLLLLLLLLK..',
      '....KKKKKKKKK...',
      '.......KHHHHHK..',
      '....K.KHHHHHHHK.',
      '....KHKHHHHHEHK.',
      '....KHHGGGGGGGK.',
      '.....KKKKKKKKK..',
      '................',
    ],
  },
  {
    id: 'pod-boat',
    name: GROUP_AVATAR_PRESETS['pod-boat'],
    color: '#a34a3f',
    palette: { R: '#ef6a5b', D: '#cf4b41', H: '#d39a5d', G: '#a56d36', B: '#fff4dc', L: '#e7d3ac', T: '#5fa8f5', A: '#f3b13f', K: OUTLINE },
    sprite: [
      '........KKK.....',
      '........KAAK....',
      '.......KKKK.....',
      '......KKKRK.....',
      '.....KBKKRRK....',
      '....KBBKKRRRK...',
      '...KBBBKKRRRRK..',
      '..KBBBBKKRRRRRK.',
      '.KLLLLLKKDDDDDDK',
      '.KKKKKKKKKKKKKKK',
      '.KKKKKKKKKKKKKK.',
      'KHHHHHHHHHHHHHHK',
      '.KHHKHHKHHKHHHK.',
      '..KGGGGGGGGGGK..',
      'TT.KKKKKKKKKK.TT',
      '..TTTT.TTTT.TT..',
    ],
  },
  {
    id: 'pod-submarine',
    name: GROUP_AVATAR_PRESETS['pod-submarine'],
    color: '#8a5a14',
    palette: { R: '#f2b33d', D: '#d08a24', G: '#a9ddff', C: '#eaf7ff', L: '#ffdf8f', A: '#6f7b91', K: OUTLINE },
    sprite: [
      '................',
      '........KKKK....',
      '........KGGK....',
      '........KAKK....',
      '.....KKKKAKKK...',
      '.....KLRRRRRK...',
      '...KKKKKKKKKKK..',
      'K.KLLLLLLLLLLLK.',
      'KKRRRRRRRRRRRRRK',
      'KARRCGRRCGRRCGRK',
      'KARRGGRRGGRRGGRK',
      'KKRRRRRRRRRRRRRK',
      'K.KDDDDDDDDDDDK.',
      '...KKKKKKKKKKK..',
      '................',
      '................',
    ],
  },
  {
    id: 'pod-lighthouse',
    name: GROUP_AVATAR_PRESETS['pod-lighthouse'],
    color: '#4f5a70',
    palette: { R: '#ef6a5b', D: '#cf4b41', Y: '#ffd84d', G: '#ffe88a', H: '#8793a8', T: '#5fa8f5', B: '#cfd9ea', A: '#68748b', K: OUTLINE, W: '#ffffff' },
    sprite: [
      '.......KK.......',
      '......KRRK......',
      '.....KRRRDK.....',
      'G....KKKKKK....G',
      'GGG..KYWYYK..GGG',
      'GGG..KYYYYK..GGG',
      'G...KKKKKKKK...G',
      '.....KWWBK......',
      '.....KRRDDK.....',
      '.....KRRRDK.....',
      '.....KWWWBK.....',
      '....KRRRRDDK....',
      '....KRRRRDDK....',
      '..KKKKKKKKKKKK..',
      '.KHHHHHHAAHHAAK.',
      'TTKKKKKKKKKKKKTT',
    ],
  },
  {
    id: 'pod',
    name: GROUP_AVATAR_PRESETS['pod'],
    color: '#273b78',
    palette: { B: '#4a86f2', D: '#2f5fd0', H: '#8db8ff', L: '#d3e4fa', R: '#f58a5f', O: '#d9603c', A: '#ffc2a6', C: '#ffe6d6', P: '#f7a8c4', K: OUTLINE, E: OUTLINE, W: '#ffffff', ...SPOUT },
    sprite: [
      '.........s.s....',
      '..........S.....',
      '.....KKKKKKK....',
      'K..KKBHHHBBBKK..',
      'KKKBBBBBBBBBBBK.',
      'KBBBBBBBBBWEBBK.',
      '.KBBBBBBBBEEBPK.',
      '..KDDLLLLLLLLK..',
      '...KKKKKKKKKK...',
      '..KRRRAAARRKK..K',
      '.KRRRRRRRRRRRKKK',
      '.KRREWRRRRRRRRRK',
      '.KPREERRRRRRRRK.',
      '..KCCCCCCCCOOK..',
      '...KKKKKKKKKK...',
      '................',
    ],
  },
  {
    id: 'pod-reef',
    name: GROUP_AVATAR_PRESETS['pod-reef'],
    color: '#633451',
    palette: { C: '#ff7f8f', D: '#d9566c', H: '#ffc0c6', Y: '#ffd257', Z: '#e0a22e', N: '#f3dcae', M: '#cfae74', K: OUTLINE, E: OUTLINE, W: '#ffffff' },
    sprite: [
      '.....KKK........',
      '....KHCCK.......',
      '.KK.KHCDK..KKK..',
      'KHCKKHCDK.KHCDK.',
      'KHCKKHCDKKKHCDK.',
      'KCCKKHCCCCCCCDK.',
      'KDCCCCCDDDDDDK..',
      '.KKDCCCDKKKKK...',
      '...KKHCDKYYYYK.K',
      '....KHCKYEYWYYKK',
      '....KHCKYYYWYYYK',
      '....KHCDKZZZZK.K',
      '.KKKHCCDKKKKK...',
      'KNNNNNNNNNNNNNK.',
      'KNNNNMNNNNMNNNNK',
      '.KKKKKKKKKKKKKK.',
    ],
  },
  {
    id: 'pod-circle',
    name: GROUP_AVATAR_PRESETS['pod-circle'],
    color: '#18456c',
    palette: { R: '#ef6a5b', D: '#c9473e', H: '#ffa798', W: '#ffffff', V: '#cfd9ea', T: '#5fa8f5', K: OUTLINE },
    sprite: [
      '.....KKKKKK.....',
      '...KKRWWWWRKK...',
      '..KHRRWWWWRRRK..',
      '.KHRRRWWWWRRRRK.',
      '.KRRRKKKKKKRRRK.',
      'KWWWKK....KKWWWK',
      'KWWWK......KWWWK',
      'KWWWK......KWWWK',
      'KWWWK......KVVVK',
      'KWWVKK....KKVVVK',
      '.KRRRKKKKKKRRDK.',
      '.KRRRRWWWVRRDDK.',
      '..KRRRWWWVDDDK..',
      '...KKRWWVVDKK...',
      'TT...KKKKKK...TT',
      '..TTTT.TTTT.TT..',
    ],
  },
  {
    id: 'pod-tide',
    name: GROUP_AVATAR_PRESETS['pod-tide'],
    color: '#55334f',
    palette: { B: '#4a86f2', D: '#2f5fd0', H: '#8db8ff', T: '#5fa8f5', U: '#3b7fd6', W: '#e8f3ff', K: OUTLINE },
    sprite: [
      '................',
      '.KKK........KKK.',
      'KHHBKK....KKBBBK',
      'KBBBBBKKKKBBBBDK',
      '.KBBBBBBBBBBBDK.',
      '..KKBBBBBBBBKK..',
      '....KKHBBDKK....',
      '.....KHBBDK.....',
      '.....KHBBDK.....',
      '.....KHBBDK.....',
      '....KHBBBBDK....',
      '.WW.KHBBBBDK.WW.',
      'WTTWWWBBBBWWWTTW',
      'TTTTTTWWWWTTTTTT',
      'UTTUUTTTTTTUUTTU',
      '.UUUUUUUUUUUUUU.',
    ],
  },
])

// The butler and the starter agent Orca share a silhouette, so the butler wears its own colours.
// It is not listed in AVATAR_PRESETS: nobody can pick it for another agent.
const BUTLER_PRESET = 'orca-butler'
const orca = AVATAR_PRESETS.find(preset => preset.id === 'orca')!
const butler: AvatarPreset = {
  ...orca,
  id: BUTLER_PRESET,
  palette: { ...orca.palette, B: '#e8894a', D: '#bd5f2b', W: '#fff4e2' },
}

export function avatarPresetsFor(kind: 'bot' | 'room'): AvatarPreset[] {
  return AVATAR_PRESETS.filter(preset => Object.hasOwn(GROUP_AVATAR_PRESETS, preset.id) === (kind === 'room'))
}

const PRESET_MAP = new Map([...AVATAR_PRESETS, butler].map(p => [p.id, p]))

/** Where to load an uploaded photo from. A photo that is not saved yet is a data URL. */
export function photoSource(preset: string | undefined): string | undefined {
  return isPhoto(preset) ? `${cetePaths.avatar}?id=${preset}` : preset?.startsWith('data:image/') ? preset : undefined
}

/** Bots created before avatars existed get a stable preset derived from their id. */
export function resolvePresetId(preset: string | undefined, seed: string): string | null {
  if (photoSource(preset)) return null
  // Rooms always show a picture. A letter chosen in an older version becomes the default one.
  if (preset === LETTER_PRESET && !seed.startsWith('room-')) return null
  if (preset && PRESET_MAP.has(preset)) return preset
  return avatarPresetForDisplay(seed)
}

/** The sprite to draw. Editors keep the stored preset id. */
export function spriteFor(preset: string | undefined, seed: string): string | null {
  const id = resolvePresetId(preset, seed)
  return id === orca.id && seed === BUTLER_ID ? BUTLER_PRESET : id
}

export function getPreset(id: string | null | undefined): AvatarPreset | undefined {
  return id ? PRESET_MAP.get(id) : undefined
}
