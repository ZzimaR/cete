import assert from 'node:assert/strict'
import test from 'node:test'
import { SEA_CREATURE_PRESETS } from '../packages/contracts/src/avatars.ts'
import { ROLE_TEMPLATES } from '../packages/contracts/src/roles.ts'
import { studioCatalog, studioDraft } from '../packages/contracts/src/studios.ts'
import { teamAliases } from '../packages/contracts/src/teams.ts'
import { installLocaleBridge, t } from '../packages/workbench/src/i18n/index.ts'
import { categories, makeRole, makeTeam, specialties, teams } from '../packages/workbench/src/features/teams/role-library.ts'

function standaloneRoles(team: typeof teams[number]) {
  const roles = team.ids.map(makeRole)
  if (team.id === 'software-delivery') roles[0]!.mode = 'agent'
  return roles
}

test('Every role library category has usable individual and team templates', () => {
  assert.equal(new Set(ROLE_TEMPLATES.map(item => item.id)).size, ROLE_TEMPLATES.length)
  assert.equal(new Set(teams.map(item => item.id)).size, teams.length)
  for (const category of categories) {
    assert.ok(ROLE_TEMPLATES.some(item => specialties[item.id].category === category.id), category.id)
    if (category.id === 'research') {
      assert.deepEqual(Object.keys(studioCatalog).sort(), ['analysis', 'research'])
    } else {
      assert.equal(teams.filter(team => team.category === category.id).length, category.id === 'daily' ? 2 : 1)
    }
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
    } else assert.deepEqual(draft.roles, standaloneRoles(team))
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
      } else assert.deepEqual(draft.roles, standaloneRoles(team))
    }
    assert.match(makeRole('video-editor').systemPrompt, /timecodes.*rendered/i)
    assert.equal(original.name, '剪辑鱼')
  } finally {
    off()
    bridge('zh')()
  }
  assert.deepEqual(makeRole('video-editor'), original)
})

test('Consolidated teams preserve bilingual names and keep studio examples out of saved rooms', () => {
  const off = installLocaleBridge({ getLocale: () => 'en', subscribe: () => () => {} })
  try {
    for (const aliases of Object.values(teamAliases)) {
      for (const [zh, en] of Object.entries(aliases)) assert.equal(t(zh), en)
    }
    for (const kind of ['research', 'analysis'] as const) {
      for (const lang of ['zh', 'en'] as const) {
        const { example } = studioCatalog[kind][lang]
        assert.ok(example && !JSON.stringify(studioDraft(kind, lang)).includes(example))
      }
    }
  } finally { off() }
})

test('Guided checks run chat roles in order and keep examples out of long-term instructions', () => {
  const guided = teams.filter(team => 'example' in team)
  assert.deepEqual(guided.map(team => team.id).sort(), ['logic-challenge'])
  for (const team of guided) {
    const draft = makeTeam(team)
    assert.equal(draft.roomMode, 'once')
    assert.deepEqual(draft.roles.map(role => role.mode), team.ids.map(() => 'chat'))
    assert.ok(!JSON.stringify(draft).includes(team.example))
  }
})

test('Logic challenge assigns three localized roles without binding their names or the puzzle to the prompts', () => {
  const team = teams.find(item => item.id === 'logic-challenge')!
  assert.deepEqual(team.ids, ['daily-qa', 'researcher', 'editor'])
  for (const language of ['zh', 'en']) {
    const off = installLocaleBridge({ getLocale: () => language, subscribe: () => () => {} })
    try {
      const draft = makeTeam(team)
      const briefs = team.ids.map(id => language === 'en' ? team.briefs[id].en : team.briefs[id])
      assert.deepEqual(draft.roles.map(role => role.name), briefs.map(brief => brief.name))
      assert.deepEqual(draft.roles.map(role => role.systemPrompt), briefs.map(brief => brief.prompt))
      const instructions = [draft.channelMemory, ...draft.roles.map(role => role.systemPrompt)].join(' ')
      for (const role of draft.roles) assert.ok(!instructions.includes(role.name))
      assert.doesNotMatch(instructions, /金币|盒子|gold coin|boxes/i)
      assert.match(t(team.example), language === 'en' ? /gold coin/ : /金币/)
    } finally { off() }
  }
})
