import assert from 'node:assert/strict'
import test from 'node:test'
import { SEA_CREATURE_PRESETS } from '../packages/contracts/src/avatars.ts'
import { ROLE_TEMPLATES } from '../packages/contracts/src/roles.ts'
import { installLocaleBridge, t } from '../packages/workbench/src/i18n/index.ts'
import { categories, makeRole, makeTeam, specialties, teams } from '../packages/workbench/src/features/teams/role-library.ts'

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
    if ('briefs' in team) {
      assert.deepEqual(Object.keys(team.briefs), [...team.ids])
      assert.deepEqual(draft.roles.map(role => role.systemPrompt), Object.values(team.briefs).map(b => b.prompt))
      assert.deepEqual(draft.roles.map(role => role.description), Object.values(team.briefs).map(b => b.description))
    } else assert.deepEqual(draft.roles, team.ids.map(makeRole))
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
      if ('example' in team) english(t(team.example))
      if ('briefs' in team) {
        for (const role of draft.roles) {
          english(role.systemPrompt)
          english(role.description)
        }
      } else assert.deepEqual(draft.roles, team.ids.map(makeRole))
    }
    assert.match(makeRole('video-editor').systemPrompt, /timecodes.*rendered/i)
    assert.equal(original.name, '剪辑鱼')
  } finally {
    off()
    bridge('zh')()
  }
  assert.deepEqual(makeRole('video-editor'), original)
})

test('Guided checks run two chat roles in order and keep the example out of long-term instructions', () => {
  const guided = teams.filter(team => 'example' in team)
  assert.deepEqual(guided.map(team => team.id).sort(), ['evidence-check', 'metric-check'])
  for (const team of guided) {
    const draft = makeTeam(team)
    assert.equal(draft.roomMode, 'once')
    assert.deepEqual(draft.roles.map(role => role.mode), ['chat', 'chat'])
    assert.ok(!JSON.stringify(draft).includes(team.example))
  }
})
