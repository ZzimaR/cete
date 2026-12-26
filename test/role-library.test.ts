import assert from 'node:assert/strict'
import test from 'node:test'
import { SEA_CREATURE_PRESETS } from '../src/shared/avatars.ts'
import { ROLE_TEMPLATES } from '../src/shared/roles.ts'
import { installLocaleBridge, t } from '../src/client/i18n.ts'
import { categories, makeRole, makeTeam, specialties, teams } from '../src/client/role-library.ts'

test('Every role library category has usable individual and team templates', () => {
  assert.equal(new Set(ROLE_TEMPLATES.map(item => item.id)).size, ROLE_TEMPLATES.length)
  assert.equal(new Set(teams.map(item => item.id)).size, teams.length)
  for (const category of categories) {
    assert.ok(ROLE_TEMPLATES.some(item => specialties[item.id].category === category.id), category.id)
    assert.ok(teams.some(team => team.category === category.id), category.id)
  }
  for (const team of teams) {
    const draft = makeTeam(team)
    assert.ok(draft.roles.length >= 2 && draft.roles.length <= 8)
    assert.equal(new Set(draft.roles.map(role => role.name)).size, draft.roles.length)
    assert.ok(team.ids.some(id => specialties[id].category === team.category), team.id)
    assert.equal(draft.roomMode, team.mode)
    assert.deepEqual(draft.roles, team.ids.map(makeRole))
  }
  assert.match(makeRole('video-editor').systemPrompt, /时间码.*不声称.*渲染/)
  assert.equal(makeRole('video-editor').mode, 'chat')
})

test('Changing locale translates the draft itself without mutating existing roles', () => {
  const original = makeRole('video-editor')
  const bridge = (locale: string) => installLocaleBridge({ getLocale: () => locale, subscribe: () => () => {} })
  const off = bridge('en')
  const english = (value: string) => {
    assert.ok(value.trim())
    assert.doesNotMatch(value, /\p{Script=Han}/u)
  }
  try {
    for (const { label } of categories) english(t(label))
    for (const item of ROLE_TEMPLATES) {
      const role = makeRole(item.id)
      const specialty = specialties[item.id]
      assert.ok(role.avatarPreset && Object.hasOwn(SEA_CREATURE_PRESETS, role.avatarPreset))
      assert.equal(role.mode, item.mode)
      for (const field of [t(item.title), t(specialty.output), t(specialty.keywords), role.name, role.description, role.systemPrompt]) {
        english(field)
      }
    }
    for (const team of teams) {
      const draft = makeTeam(team)
      for (const field of [draft.name, draft.description, draft.channelMemory ?? '']) english(field)
      assert.deepEqual(draft.roles, team.ids.map(makeRole))
    }
    assert.match(makeRole('video-editor').systemPrompt, /timecodes.*rendered/i)
    assert.equal(original.name, '剪辑鱼')
  } finally {
    off()
    bridge('zh')()
  }
  assert.deepEqual(makeRole('video-editor'), original)
})
