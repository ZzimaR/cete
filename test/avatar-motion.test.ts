import assert from 'node:assert/strict'
import test from 'node:test'
import { AVATAR_CLIP_NAMES } from '../src/client/avatars/motion.ts'
import { AVATAR_PRESETS, getPreset, presetTileColor } from '../src/client/avatars/presets.ts'
import { avatarClip, type SpriteFrame } from '../src/client/avatars/renderer.ts'

test('Themed avatar tiles cover every preset without recolouring custom swatches', () => {
  for (const preset of AVATAR_PRESETS) {
    assert.match(preset.tile, /^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/)
    assert.equal(presetTileColor(preset, 'new', preset.color.toUpperCase()), preset.tile)
    assert.equal(presetTileColor(preset, 'new', 'transparent'), undefined)
    assert.equal(presetTileColor(preset, 'new', '#123456'), undefined)
  }
  const orca = getPreset('orca')!
  const butler = presetTileColor(orca, 'bot-assistant', '#4D6BFE')
  assert.ok(butler)
  assert.notEqual(butler, presetTileColor(orca, 'bot-researcher', '#0891b2'))
  assert.equal(presetTileColor(orca, 'bot-researcher', '#4d6bfe'), undefined)
  assert.equal(presetTileColor(getPreset('octopus'), 'bot-assistant', '#4d6bfe'), undefined)
  assert.equal(presetTileColor(undefined, 'bot-assistant', '#4d6bfe'), undefined)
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
