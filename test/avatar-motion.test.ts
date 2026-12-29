import assert from 'node:assert/strict'
import test from 'node:test'
import { AVATAR_CLIP_NAMES } from '../packages/workbench/src/components/avatars/motion.ts'
import { AVATAR_PRESETS, avatarPresetsFor, LETTER_PRESET, resolvePresetId, spriteFor } from '../packages/workbench/src/components/avatars/presets.ts'
import { FRESH_GROUP_PRESETS, GROUP_AVATAR_PRESETS, ORIGINAL_GROUP_PRESETS } from '../packages/contracts/src/avatars.ts'
import { avatarClip, type SpriteFrame } from '../packages/workbench/src/components/avatars/renderer.ts'

test('The butler has its own colours, and no other agent takes them', () => {
  assert.equal(spriteFor('orca', 'bot-researcher'), 'orca')
  const butler = spriteFor('orca', 'bot-assistant')!
  assert.notEqual(butler, 'orca')
  const [own, other] = [butler, 'orca'].map(id => avatarClip(id, 'idle').still.paths)
  assert.deepEqual(own!.map(path => path.d), other!.map(path => path.d))
  assert.notDeepEqual(own!.map(path => path.c), other!.map(path => path.c))
  // Editors and pickers only see the stored preset.
  assert.equal(resolvePresetId('orca', 'bot-assistant'), 'orca')
  assert.ok(!AVATAR_PRESETS.some(preset => preset.id === butler))
  assert.equal(spriteFor('octopus', 'bot-assistant'), 'octopus')
  assert.equal(spriteFor(LETTER_PRESET, 'bot-assistant'), null)
})

test('New room avatars come first and leave rooms without a stored one unchanged', () => {
  const rooms = avatarPresetsFor('room').map(preset => preset.id)
  assert.deepEqual(rooms.slice(-4), ['pod', 'pod-reef', 'pod-circle', 'pod-tide'])
  assert.deepEqual(rooms.slice(0, -4), FRESH_GROUP_PRESETS)
  assert.deepEqual(rooms, Object.keys(GROUP_AVATAR_PRESETS))
  for (let i = 0; i < 40; i++) assert.ok((ORIGINAL_GROUP_PRESETS as readonly string[]).includes(resolvePresetId(undefined, 'room-' + i)!))
  assert.equal(resolvePresetId('pod-reef', 'room-1'), 'pod-reef')
  // Rooms never show a letter, even one saved by an older version.
  assert.equal(resolvePresetId(LETTER_PRESET, 'room-1'), resolvePresetId(undefined, 'room-1'))
})

function pixels(frame: SpriteFrame) {
  const result: string[] = []
  for (const { c, d } of frame.paths) {
    assert.notEqual(c, '#ff00ff', 'Unexpected fallback color')
    for (const [, x, y, width] of d.matchAll(/M(-?\d+) (-?\d+)h(\d+)v1h-\d+z/g)) {
      assert.ok(Number(x) >= -1 && Number(x) + Number(width) <= 17)
      assert.ok(Number(y) >= -1 && Number(y) <= 16)
      result.push(...Array<string>(Number(width)).fill(c))
    }
  }
  assert.ok(result.length > 0)
  return result
}

test('Every avatar has complete stills and distinct animation frames for each state', () => {
  for (const { id } of AVATAR_PRESETS) for (const state of AVATAR_CLIP_NAMES) {
    const clip = avatarClip(id, state)
    const frames = [...clip.enter, ...clip.loop]
    pixels(clip.still)
    assert.equal(clip.still.ms, 0)
    assert.ok(new Set(frames.map(frame => JSON.stringify(frame.paths))).size > 1, id + '/' + state)
    for (const frame of frames) {
      assert.ok(frame.ms > 0)
      pixels(frame)
    }
    if (state === 'done' || state === 'error') {
      assert.equal(clip.loop.length, 0)
      assert.ok(clip.enter.reduce((sum, frame) => sum + frame.ms, 0) <= 1300, id + '/' + state)
      assert.deepEqual(clip.enter.at(-1)?.paths, avatarClip(id, 'idle').loop[0]?.paths)
    } else assert.ok(clip.loop.length > 0)
  }
})

test('A sideways reaction keeps the whale outline on both sides of its original grid', () => {
  const { enter } = avatarClip('blue-whale', 'error')
  assert.ok(enter[0]!.paths.some(path => path.d.includes('M-1 ')))
  assert.ok(enter[1]!.paths.some(path => Array.from(path.d.matchAll(/M(-?\d+) -?\d+h(\d+)v/g)).some(([, x, width]) =>
    Number(x) + Number(width) === 17)))
  const normal = pixels(avatarClip('blue-whale', 'idle').loop[0]!)
  assert.equal(pixels(enter[0]!).length, normal.length)
  assert.equal(pixels(enter[1]!).length, normal.length)
})
