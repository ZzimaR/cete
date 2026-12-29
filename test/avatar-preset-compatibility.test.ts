import assert from 'node:assert/strict'
import test from 'node:test'
import { avatarPresetForAllocation, avatarPresetForDisplay, pickFreshAvatarPreset } from '../packages/contracts/src/avatars.ts'
import { AvatarPhotos } from '../packages/core/src/avatars.ts'
import { applyBotInput, createButler } from '../packages/core/src/storage/roster.ts'
import { resolvePresetId } from '../packages/workbench/src/components/avatars/presets.ts'

test('Legacy avatar display and allocation keep their respective presets', () => {
  assert.equal(avatarPresetForDisplay('bot-alpha'), 'orca')
  assert.equal(avatarPresetForAllocation('bot-alpha', 'bot'), 'beluga')
  assert.equal(avatarPresetForDisplay('room-alpha'), 'pod')
  assert.equal(avatarPresetForAllocation('room-alpha', 'room'), 'pod-reef')
  assert.equal(avatarPresetForDisplay('bot-鲸'), 'blue-whale')
  assert.equal(avatarPresetForAllocation('bot-鲸', 'bot'), 'octopus')
})

test('Fresh preset assignment accounts for legacy avatars on each surface', () => {
  const store = { photos: new AvatarPhotos('unused'), listSkills: () => [] }
  const legacy = { ...createButler(0, false), id: 'bot-5', avatarPreset: undefined }
  assert.equal(pickFreshAvatarPreset('bot', [legacy], resolvePresetId), 'blue-whale')
  assert.equal(applyBotInput(store, [legacy], { name: 'New agent' }).avatarPreset, 'sperm-whale')

  const retired = { ...legacy, id: 'bot-2', avatarPreset: 'old-avatar' }
  assert.equal(pickFreshAvatarPreset('bot', [retired], resolvePresetId), 'sperm-whale')
  assert.equal(applyBotInput(store, [retired], { name: 'New agent' }).avatarPreset, 'blue-whale')
})

test('A room is always saved with a picture', () => {
  const store = { photos: new AvatarPhotos('unused'), listSkills: () => [] }
  const member = createButler(0, false)
  const room = applyBotInput(store, [member], { name: 'Team', kind: 'room', memberIds: [member.id], avatarPreset: 'letter' })
  assert.match(room.avatarPreset!, /^pod-/)
  // One saved with a letter keeps the picture it is shown with.
  const old = { ...room, avatarPreset: 'letter' }
  assert.equal(applyBotInput(store, [member, old], { id: old.id, name: 'Team' }).avatarPreset, resolvePresetId('letter', old.id))
  assert.equal(applyBotInput(store, [member], { name: 'Letters', avatarPreset: 'letter' }).avatarPreset, 'letter')
})
