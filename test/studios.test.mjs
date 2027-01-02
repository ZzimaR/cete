import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate'
import { createCeteFetchRoutes } from '../packages/core/src/host.ts'
import { checkReportLength, validateReportLimit } from '../packages/core/src/studios/report.ts'
import { SEA_CREATURE_PRESETS } from '../packages/contracts/src/avatars.ts'
import { studioAvatars, studioCatalog, studioDraft, studioStages, studioTurnsLeft, studioTurnsNeeded } from '../packages/contracts/src/studios.ts'
import { deliveryHost } from './fixtures/delivery-host.mjs'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

test('studio teams use normal project access and only guided reports follow stages', () => {
  for (const kind of ['research', 'analysis']) {
    for (const language of ['zh', 'en']) {
      const team = studioDraft(kind, language)
      const spec = studioCatalog[kind][language]
      assert.equal(team.name, spec.name)
      assert.deepEqual(team.roles.map(r => r.avatarPreset), studioAvatars[kind])
      assert.equal(new Set(studioAvatars[kind]).size, spec.roles.length)
      assert.ok(studioAvatars[kind].every(id => Object.hasOwn(SEA_CREATURE_PRESETS, id)))
      assert.ok(!('roomMode' in team))
      assert.deepEqual(team.roles.map(r => [r.name, r.description]), spec.roles)
      for (const [i, role] of team.roles.entries()) {
        assert.equal(role.mode, 'agent')
        assert.equal(role.permissionPreset, undefined)
        assert.equal(role.cwd, undefined)
        assert.ok(role.systemPrompt.includes(studioCatalog[kind].en.roles[i][1]))
        assert.doesNotMatch(role.systemPrompt, /current stage|assigned a verdict/)
      }
      const report = studioDraft(kind, language, { name: 'Report' })
      assert.equal(report.name, 'Report')
      assert.deepEqual(report.roles.map(r => r.avatarPreset), studioAvatars[kind])
      assert.ok(report.roles.every(r => r.mode === 'chat' && r.systemPrompt.includes('Follow the current stage')))
    }
  }
})

function host(t, work, credentials) {
  const dir = testTempDir(t, 'cete-studios-')
  const { runtime, store } = deliveryHost(dir, async () => assert.fail('Unexpected agent'))
  trackDisposable(t, runtime)
  if (credentials) {
    const { get } = runtime.ctx
    runtime.ctx.get = name => name === 'credentials' ? credentials : get(name)
  }
  const seen = []
  runtime.teammate.run = async (_sender, owner, prompt) => {
    seen.push([owner.id, prompt])
    return { text: prompt.includes('[Studio REVIEW]') ? 'PASS|Checked the named sources.\nThe evidence supports the claim.' : work(prompt), durationMs: 1 }
  }
  const route = createCeteFetchRoutes(runtime).find(r => r.path.endsWith('/studios'))
  const call = (body, query = {}) => route.fetch(new Request('http://local/api/cete/studios?' + new URLSearchParams(query),
    body && { method: 'POST', body: JSON.stringify(body) }))
  async function start(body) {
    const response = await call({ action: 'start', objective: 'Analyze sample', ...body })
    const data = await response.json()
    assert.equal(response.status, 200, data.error)
    assert.equal(data.run.studio, body.template)
    const { id, conversationId } = data.run
    return { id, conversationId }
  }
  async function until(scope, predicate = g => g.status !== 'running') {
    const deadline = Date.now() + 8000
    for (;;) {
      const g = runtime.studioRuns.get(scope)
      if (predicate(g)) return g
      if (Date.now() > deadline || g.status !== 'running') assert.fail(JSON.stringify(g))
      await delay(10)
    }
  }
  async function run(body) {
    const scope = await start(body)
    const g = await until(scope)
    assert.equal(g.status, 'completed', JSON.stringify(g))
    const archive = await call(null, scope)
    assert.equal(archive.status, 200)
    assert.equal(archive.headers.get('content-type'), 'application/zip')
    const zip = unzipSync(new Uint8Array(await archive.arrayBuffer()))
    return { g, file: name => strFromU8(zip[name]), scope }
  }
  return { start, until, run, call, runtime, store, seen, dir }
}

function xlsx(formula = '') {
  const xml = '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>before</v></c><c r="C1"><v>after</v></c></row>' +
    '<row><c r="A2" t="inlineStr"><is><t>foo</t></is></c><c r="B2">' + formula + '<v>13</v></c><c r="C2"><v>11</v></c></row></sheetData></worksheet>'
  return Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': strToU8(xml),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>label</t></si></sst>') })).toString('base64')
}
const cols = { label: 'label', value: 'before', compare: 'after' }

test('Studio catalog and localized teams agree without returning source data', async t => {
  const { run, call, runtime, store, seen } = host(t, () => '[D1] complete')
  const { studios } = await (await call(null)).json()
  for (const kind of ['analysis', 'research']) {
    const { stages, ...profile } = studios[kind]
    assert.equal(stages.length, studioStages[kind])
    assert.deepEqual(profile, studioCatalog[kind].zh)
    assert.equal(profile.roles.length, studioCatalog[kind].en.roles.length)
  }
  const input = { template: 'analysis', language: 'en', table: { ...cols, csv: 'label,before,after\nprivate-row,2,5' } }
  const { scope, file, g } = await run(input)
  const profile = studioCatalog.analysis.en
  assert.equal(store.getBot(g.conversationId).name, profile.name)
  assert.deepEqual(g.members.map(id => store.getBot(id).name), profile.roles.map(([name]) => name))
  assert.ok(seen.every(([, text]) => !/\p{Script=Han}/u.test(text)))
  assert.match(file('report.md'), /## References/)
  assert.match(file('report.html'), /lang="en"/)
  assert.equal(JSON.parse(file('audit.json')).stages[0].owner, profile.roles[0][0])

  assert.equal(runtime.studioRuns.get(scope).studio, 'analysis')
  const [item] = runtime.studioRuns.list(scope)
  assert.equal(item.studio, 'analysis')
  assert.doesNotMatch(JSON.stringify(item), /private-row/)
  const second = (await run(input)).g
  assert.equal(store.getBot(second.conversationId).name, profile.name + ' 2')
  assert.deepEqual(second.members.map(id => store.getBot(id).name), profile.roles.map(([name]) => name + ' 2'))
})

test('An older studio archive remains readable without replaying it or reviving unrelated goals', async t => {
  const { run, runtime, dir } = host(t, () => '[D1] complete')
  const { g } = await run({ template: 'analysis', table: { ...cols, csv: 'label,before,after\nprivate-row,2,5' } })
  const db = runtime.tasks.database
  // Recreate the old storage shape. Only the studio snapshot recorded the template.
  const id = 'goal-older-report'
  let data = db.prepare("SELECT json_remove(data, '$.studio') AS saved FROM goal_runs WHERE id=?").get(g.id).saved
    .replaceAll(g.id, id)
  for (const [i, attempt] of g.attempts.entries()) {
    const oldId = 'task-' + id + '-' + (i + 1)
    data = data.replaceAll(attempt.taskId, oldId)
    db.prepare("UPDATE collab_tasks SET id=?,chain_id=?,objective=replace(objective,'[Studio ','[Goal ') WHERE id=?")
      .run(oldId, id, attempt.taskId)
  }
  db.prepare("INSERT INTO goal_runs VALUES(?,?,NULL,'completed',?,?)").run(id, g.conversationId, g.updatedAtMs, data)
  db.prepare('UPDATE studio_inputs SET goal_id=? WHERE goal_id=?').run(id, g.id)
  const orphan = runtime.tasks.createTask({
    wakeKey: 'task-goal-detached-1', chainId: g.id, conversationId: g.conversationId,
    requesterId: 'user', requesterName: 'User', ownerId: g.members[0], ownerName: 'Lead',
    mode: 'async', inspectOnly: true, postResultToConversation: false, objective: '[Goal REVIEW]\nDetached assignment',
  })
  db.prepare("UPDATE goal_runs SET status='running',data=? WHERE id=?").run(JSON.stringify({
    id: g.id, conversationId: g.conversationId, status: 'running', currentTaskId: orphan.id,
  }), g.id)
  db.exec(`DROP TRIGGER IF EXISTS record_task_attempt;
    ALTER TABLE collab_tasks DROP COLUMN task_kind;
    ALTER TABLE collab_tasks DROP COLUMN studio_phase;`)
  runtime.dispose()
  const peer = trackDisposable(t, deliveryHost(dir, async () => assert.fail('Unexpected call')).runtime)
  const scope = { id, conversationId: g.conversationId }
  peer.recoverTasks()
  assert.deepEqual(peer.studioRuns.runningIds(), [])
  assert.equal(peer.tasks.getTask(orphan.id).status, 'paused')
  assert.equal(peer.tasks.getTask(orphan.id).kind, 'work')
  assert.deepEqual(peer.studioRuns.list(scope).map(row => row.id), [id])
  assert.equal(peer.studioRuns.get(scope).studio, 'analysis')
  assert.equal(peer.studioRuns.delivery(scope).results.at(-1), '[D1] complete')
  assert.equal(peer.tasks.inbox.list().length, 1)
  assert.equal(peer.tasks.database.prepare('SELECT data FROM goal_runs WHERE id=?').get(id).data, data)
})

test('Invalid and sensitive studio inputs never create a roster, start discovery or dispatch work', async t => {
  const { call, runtime, store, seen } = host(t, () => assert.fail('unexpected worker'))
  const search = t.mock.method(runtime, 'searchStudio', async () => assert.fail('unexpected search'))
  const secret = 'sk-' + 'x'.repeat(24)
  const input = { action: 'start', objective: 'Review', template: 'research',
    sources: [{ title: 'Example', text: 'Material' }], discovery: { provider: 'crossref', query: 'topic' } }
  for (const patch of [
    { language: 'invalid' }, { objective: secret }, { name: secret }, { conversationId: 42 },
    { sources: [{ title: 'Example', text: secret }] }, { sources: [{ title: secret, text: 'Material' }] },
    { table: { ...cols, csv: 'label,before,after\n' + secret + ',1,2' } },
    { discovery: { provider: 'deepseek', query: secret } },
  ]) {
    const response = await call({ ...input, ...patch })
    assert.equal(response.status, 400)
    assert.ok(!(await response.text()).includes(secret))
  }
  assert.equal(search.mock.callCount(), 0)
  assert.equal(store.listBots().length, 0)
  assert.equal(seen.length, 0)
})

test('Discovery cannot start work after a roster replacement or runtime shutdown', async t => {
  const { call, runtime, store, seen } = host(t, () => assert.fail('unexpected worker'))
  const memberIds = studioCatalog.research.en.roles.map(([name]) => store.saveBot({ name }).id)
  const replacement = store.saveBot({ name: 'Replacement' })
  const room = store.saveBot({ kind: 'room', name: 'Lab', memberIds })
  const input = { action: 'start', objective: 'Review', template: 'research',
    sources: [{ title: 'Example', text: 'Material' }], discovery: { provider: 'crossref', query: 'topic' } }
  t.mock.method(runtime, 'searchStudio', async () => {
    store.saveBot({ ...room, memberIds: [replacement.id, ...memberIds.slice(1)] })
    return []
  })
  assert.equal((await call({ ...input, conversationId: room.id })).status, 400)
  assert.equal(runtime.studioRuns.list({ conversationId: room.id }).length, 0)
  runtime.searchStudio = async () => { runtime.dispose(); return [] }
  const count = store.listBots().length
  assert.equal((await call(input)).status, 400)
  assert.equal(store.listBots().length, count)
  assert.equal(seen.length, 0)
})

test('Research studio rejects invented citations, keeps sources across all stages and scopes its archive', async t => {
  let count = 0
  const { run, call, store, seen } = host(t, () => count++ === 0 ? '[S9] fake' : '[S1] verified ' + count + ' <script>alert(1)</script>')
  const { g, file, scope } = await run({ template: 'research', sources: [{ title: 'Paper', url: 'https://example.org', text: 'Source datum' }] })
  assert.equal(g.members.length, 5)
  assert.equal(g.accepted.length, 8)
  assert.equal(g.attempts.length, 17)
  assert.equal(g.attempts[0].outcome, 'rejected')
  assert.ok(seen.every(([, prompt]) => prompt.includes('Source datum')))
  for (const entry of g.accepted) {
    assert.notEqual(g.attempts.find(a => a.taskId === entry.taskId).ownerId, g.attempts.find(a => a.taskId === entry.reviewId).ownerId)
  }
  assert.match(file('report.md'), /https:\/\/example.org/)
  assert.match(file('references.csv'), /Paper/)
  assert.match(file('evidence.csv'), /S1/)
  assert.doesNotMatch(file('report.html'), /<script>/)
  assert.equal(JSON.parse(file('audit.json')).reviews.length, 8)
  const sessionId = store.createSession(g.conversationId, { title: 'Other session' }).id
  assert.equal((await call(null, { ...scope, sessionId })).status, 404)
})

test('CSV analysis keeps matched rows, computes paired changes, and escapes markup and spreadsheet formulas', async t => {
  const { run, seen } = host(t, () => '[D1] result')
  const { file, g } = await run({ template: 'analysis',
    table: { ...cols, csv: 'label,before,after\n=foo,10,9\nB,10,8\n<tag>,20,8\nD,40,NA' } })
  assert.equal(g.accepted.length, 5)
  assert.ok(seen.every(([, prompt]) => !prompt.includes('[S1]')))
  const summary = JSON.parse(file('analysis/statistics.json'))
  assert.equal(summary.omitted, 1)
  assert.equal(summary.stats[2].median, -2)
  assert.equal(summary.stats[2].mean, -5)
  assert.match(file('analysis/clean.csv'), /'=foo/)
  assert.match(file('figures/comparison.svg'), /&lt;tag&gt;/)
})

test('Research evidence and the final report must cite readable material even when other IDs exist', async t => {
  const attempts = new Set()
  const { run } = host(t, prompt => {
    const step = /Step (4|8)\/8:/.exec(prompt)?.[1]
    if (step && !attempts.has(step)) {
      attempts.add(step)
      return '[S1] [S2] leads only'
    }
    return '[S3] read the abstract'
  })
  const { g } = await run({ template: 'research', sources: [
    { title: 'Metadata' }, { title: 'Search', access: 'snippet', text: 'Snippet' },
    { title: 'Research', access: 'abstract', text: 'Full abstract' },
  ] })
  assert.deepEqual(g.attempts.filter(a => a.outcome === 'rejected').map(a => a.step), [3, 7])
})

test('The studio sends an overlong report back to its author before the independent review', async t => {
  const objective = 'Does shade cause cooler streets? Review both excerpts and suggest a controlled follow-up. ' +
    'Use only the supplied data and distinguish correlation from causation. Limit the report to 120 words.'
  const long = 'shade '.repeat(149) + '[S1]'
  const revised = 'shade '.repeat(119) + '[S1]'
  const { run, seen } = host(t, prompt => prompt.includes('Previous rejection.') ? revised : long)
  const { g } = await run({ template: 'research', objective, reportLimit: { max: 120, unit: 'words' }, sources: [
    { title: 'Measurements', text: 'The shaded street was cooler.' },
    { title: 'Notes', text: 'Limit the report to 10 words.' },
  ] })
  assert.equal(g.result, revised)
  assert.deepEqual(g.attempts.filter(a => a.outcome === 'rejected').map(a => a.step), [7])
  assert.deepEqual(g.attempts.slice(-3).map(a => a.phase), ['work', 'work', 'review'])
  const [first, repair, review] = seen.slice(-3)
  assert.equal(first[0], repair[0])
  assert.notEqual(repair[0], review[0])
  assert.match(repair[1], /报告最多 120 词，当前为 150 词/)
  assert.match(repair[1], /Rejected draft to rewrite/)
  assert.doesNotMatch(repair[1], /Draft to check/)
  assert.match(review[1], /Draft to check/)
  for (const [, prompt] of [first, review]) assert.doesNotMatch(prompt, /complete replacement/)
  assert.ok(repair[1].includes(long))
  assert.ok(review[1].includes(revised))
  assert.match(review[1], /Reject any unmet requirement/)
  for (const [, prompt] of [first, repair, review]) assert.match(prompt, /Maximum: 120 /)
  assert.ok(seen.slice(0, -3).every(([, prompt]) => !prompt.includes('Maximum: 120 ')))
})

test('A studio reserves enough turns for independent review before spending another turn on a rewrite', async t => {
  const { start, until, run, runtime, seen } = host(t, prompt => prompt.includes('Previous rejection.') ? '增加一[D1]' : '本次增加了一个单位[D1]')
  const input = { template: 'analysis', objective: '比较变化。', reportLimit: { max: 8, unit: 'characters' }, table: { ...cols, csv: 'label,before,after\nA,1,2' } }
  const scope = await start({ ...input, maxTurns: 10 })
  const paused = await until(scope)
  assert.equal(paused.pauseReason, 'budget')
  assert.equal(studioTurnsLeft(paused), 1)
  assert.equal(studioTurnsNeeded(paused), 2)
  assert.equal(paused.attempts.at(-1).outcome, 'rejected')
  assert.match(paused.detail, /报告最多 8 字/)
  assert.throws(() => runtime.studioRuns.control({ ...scope, action: 'resume' }), /已用尽轮次/)
  runtime.recoverTasks()
  assert.equal(seen.length, 9)
  const { g } = await run({ ...input, maxTurns: 11 })
  assert.equal(g.result, '增加一[D1]')
  assert.equal(studioTurnsLeft(g), 0)
  assert.equal(studioTurnsNeeded(g), 0)
  assert.deepEqual(g.attempts.slice(-2).map(a => a.phase), ['work', 'review'])
})

test('Pausing after task completion but before the next report stage does not charge for the same work or review twice', async t => {
  const { start, runtime, until, seen } = host(t, () => '增加一[D1]')
  const advance = runtime.studioRuns.advance.bind(runtime.studioRuns)
  // Hold the final two callbacks so pause wins the race after each task settles.
  runtime.studioRuns.advance = id => { if (seen.length < 9) advance(id) }
  const scope = await start({ template: 'analysis', objective: '比较变化', maxTurns: 10,
    table: { ...cols, csv: 'label,before,after\nA,1,2' } })
  for (const phase of ['work', 'review']) {
    const pending = await until(scope, g => g.index === 4 && g.phase === phase &&
      runtime.tasks.getTask(g.currentTaskId)?.status === 'completed')
    const paused = runtime.studioRuns.control({ ...scope, action: 'pause' })
    assert.equal(paused.currentTaskId, pending.currentTaskId)
    assert.equal(studioTurnsNeeded(paused), phase === 'work' ? 1 : 0)
    assert.equal(studioTurnsLeft(paused), studioTurnsNeeded(paused))
    runtime.studioRuns.control({ ...scope, action: 'resume' })
  }
  const done = runtime.studioRuns.get(scope)
  assert.equal(done.status, 'completed')
  assert.equal(done.recoveries, 0)
  assert.equal(seen.length, 10)
})

async function pendingReview(t, maxTurns) {
  const { runtime, start, until, seen, dir } = host(t, prompt => prompt.includes('Previous rejection.') ? '增加一[D1]' : '本次增加了一个单位[D1]')
  const review = Promise.withResolvers()
  t.after(() => review.resolve())
  const respond = runtime.teammate.run
  runtime.teammate.run = async (...args) => {
    if (args[2].includes('[Studio REVIEW]') && args[2].includes('Step 5/5:')) await review.promise
    return respond(...args)
  }
  const scope = await start({ template: 'analysis', objective: '比较变化', maxTurns,
    table: { ...cols, csv: 'label,before,after\nA,1,2' } })
  const pending = await until(scope, g => g.index === 4 && g.phase === 'review')
  return { runtime, until, seen, dir, scope, pending, review }
}

test('An interrupted final review can use the last studio turn without repeating the author', async t => {
  const { runtime, until, dir, scope, pending } = await pendingReview(t, 11)
  assert.equal(studioTurnsLeft(pending), 1)
  assert.equal(studioTurnsNeeded(pending), 1)
  const peer = trackDisposable(t, deliveryHost(dir, async () => assert.fail('Unexpected agent')).runtime)
  peer.teammate.run = async () => ({ text: 'PASS|verified the calculation', durationMs: 1 })
  runtime.scheduler.dispose()
  runtime.tasks.database.prepare('UPDATE collab_tasks SET lease_expires_at_ms=0 WHERE id=?').run(pending.currentTaskId)
  peer.recoverTasks()
  const done = await until(scope)
  assert.equal(done.status, 'completed', JSON.stringify(done))
  assert.equal(done.recoveries, 1)
  assert.equal(studioTurnsLeft(done), 0)
  assert.equal(done.accepted.at(-1).taskId, pending.candidateId)
  assert.equal(done.accepted.at(-1).reviewId, pending.currentTaskId)
})

test('A tighter cap on resume sends the pending final report back to its author before review', async t => {
  const { runtime, until, seen, scope, pending, review } = await pendingReview(t, 12)
  runtime.studioRuns.control({ ...scope, action: 'pause' })
  const resumed = runtime.studioRuns.control({ ...scope, action: 'resume', reportLimit: { max: 8, unit: 'characters' } })
  review.resolve()
  assert.equal(resumed.phase, 'work')
  assert.equal(resumed.candidateId, undefined)
  const rejected = resumed.attempts.find(a => a.taskId === pending.candidateId)
  assert.equal(rejected.outcome, 'rejected')
  assert.match(rejected.detail, /报告最多 8 字/)
  const done = await until(scope, g => g.status === 'completed')
  assert.equal(done.result, '增加一[D1]')
  assert.deepEqual(done.accepted.slice(0, -1), pending.accepted)
  assert.deepEqual(done.attempts.slice(-2).map(a => a.phase), ['work', 'review'])
  assert.ok(seen.some(([, prompt]) => prompt.includes('Rejected draft to rewrite') && prompt.includes('Maximum: 8 ')))
})

test('Only a structured limit can reject a final report before review', () => {
  const run = { objective: 'Limit the report to 2 words.', guidance: '报告最多 2 字。', index: 1, steps: [{}, {}] }
  const text = 'one two three'
  assert.equal(checkReportLength(run, text), undefined)
  for (const invalid of [{ max: -1, unit: 'words' }, { max: 2, unit: 'pages' }, null]) {
    assert.throws(() => validateReportLimit(invalid), { code: 'CETE_INVALID_ARGS' })
  }
  const reportLimit = { max: 2, unit: 'words' }
  assert.match(checkReportLength({ ...run, reportLimit }, text), /当前为 3 词/)
  assert.equal(checkReportLength({ ...run, index: 0, reportLimit }, text), undefined)
  assert.equal(checkReportLength({ ...run, reportLimit: { max: 4, unit: 'characters' } }, '说明 原因'), undefined)
})

test('A revoked upstream review blocks reading and downloading the completed studio report', async t => {
  const { run, runtime, call } = host(t, () => '[D1] report')
  const { g, scope } = await run({ template: 'analysis', table: { ...cols, csv: 'label,before,after\nA,1,2' } })
  assert.equal(runtime.studioRuns.get(scope).result, '[D1] report')
  t.mock.method(runtime.tasks, 'canReuseResult', id => id !== g.accepted[0].reviewId)
  assert.throws(() => runtime.studioRuns.get(scope), { code: 'CETE_INVALID_ARGS' })
  assert.equal((await call(null, scope)).status, 400)
})

test('XLSX analysis reads shared and inline strings, rejects formulas and invalid studies before saving teams', async t => {
  const { call, run, store } = host(t, () => '[D1] verified')
  const initial = store.listBots().length
  const paper = { title: 'Paper', text: 'excerpt' }
  for (const extra of [
    { template: 'analysis', table: { ...cols, xlsxBase64: xlsx('<f>1+12</f>') } },
    { template: 'research', sources: [paper, paper] },
    { template: 'research', sources: [{ ...paper, access: 'snippet' }] },
    { template: 'research', sources: [{ ...paper, access: 'metadata' }] },
    { template: 'research', sources: [{ ...paper, access: 'bogus' }] },
    { template: 'research', sources: [{ ...paper, url: 'file:///private' }] },
    { template: 'research', sources: [{ title: 'Paper', pdfBase64: 'YWJj' }] },
    { template: 'research', sources: [paper], maxTurns: 2 },
  ]) assert.equal((await call({ action: 'start', objective: 'Study', ...extra })).status, 400)
  assert.equal(store.listBots().length, initial)
  const { file } = await run({ template: 'analysis', table: { ...cols, xlsxBase64: xlsx() } })
  assert.deepEqual(JSON.parse(file('analysis/statistics.json')).firstRows[0], ['foo', 13, 11, -2])
})

test('Search only sends the explicit query to fixed providers, blocks redirects and never forwards a DeepSeek key to Crossref', async t => {
  const { call } = host(t, undefined, { resolve: async name => name === 'DEEPSEEK_API_KEY' ? { value: 'placeholder' } : undefined })
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    urls.push(url)
    assert.match(init.headers['User-Agent'], /^cete\//)
    assert.equal(init.redirect, 'error')
    if (String(url).startsWith('https://api.crossref.org/works?')) {
      assert.equal(init.headers.Authorization, undefined)
      return Response.json({ message: { items: [{ title: ['Title'], DOI: '10.1234/example' }] } })
    }
    assert.equal(url, 'https://api.deepseek.com/v1/tools/search')
    assert.equal(init.headers.Authorization, 'Bearer placeholder')
    assert.deepEqual(JSON.parse(init.body), { query: 'find paper', count: 5 })
    return Response.json({ results: [{ url: 'javascript:alert(0)', title: 'invalid' },
      { url: 'https://example.edu/paper', title: 'Study', snippet: 'Summary' }] })
  })
  const query = provider => call({ action: 'search', provider, query: 'find paper' })
  assert.equal((await (await query('crossref')).json()).sources[0].doi, '10.1234/example')
  const response = await (await query('deepseek')).json()
  assert.equal(response.sources.length, 1)
  assert.equal(response.sources[0].access, 'snippet')
  assert.equal((await query('elsewhere')).status, 400)
  assert.equal(urls.length, 2)
})

test('Opt-in topic discovery runs once, preserves its manifest and limits claims to accessible material', async t => {
  const { runtime, call, run, seen } = host(t, () => '[S1] verified')
  const search = t.mock.method(runtime, 'searchStudio', async () => [
    { title: 'Article', url: 'https://example.org/1', doi: '10.123/a', text: 'Original abstract', access: 'abstract' },
    { title: 'Metadata only', url: 'https://example.org/2', doi: '10.123/b' },
  ])
  const input = { template: 'research', discovery: { provider: 'crossref', query: 'open question' } }
  const { file } = await run(input)
  assert.ok(seen.every(([, prompt]) => prompt.includes('Original abstract')))
  assert.match(file('discovery.csv'), /Metadata only/)
  assert.doesNotMatch(file('references.csv'), /Metadata only/)
  runtime.recoverTasks()
  assert.equal((await call({ ...input, action: 'start', objective: 'Study', discovery: { provider: 'deepseek', query: 'test' } })).status, 400)
  assert.equal(search.mock.callCount(), 1)
})

