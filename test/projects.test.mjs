import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  CeteRuntime,
  CeteStore,
  createCeteFetchRoutes,
  parseAndValidateQaVerdict,
  ProjectRunner,
  registerCeteTools,
  selectProjectRoles,
  snapshotWorkspace,
} from '../lib/index.js'

function makeTempDir(prefix = 'cete-proj-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

async function waitFor(predicate, timeoutMs = 4000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const val = predicate()
    if (val) return val
    await new Promise(r => setTimeout(r, 10))
  }
  throw new Error('Timed out waiting for condition')
}

function makeRdQaBots(store, opts = {}) {
  const rd = store.saveBot({
    name: opts.rdName || 'RD-Alpha',
    kind: 'bot',
    mode: 'agent',
    systemPrompt: 'You implement code.',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'mock-rd' },
    projectRoles: ['rd'],
    ...(opts.rdMemory ? { roleMemory: opts.rdMemory } : {}),
  })
  const qa = store.saveBot({
    name: opts.qaName || 'QA-Beta',
    kind: 'bot',
    mode: 'agent',
    systemPrompt: 'You review code.',
    modelConfig: { source: 'dsh', provider: 'mock', model: 'mock-qa' },
    projectRoles: ['qa'],
    ...(opts.qaMemory ? { roleMemory: opts.qaMemory } : {}),
  })
  return { rd, qa }
}

function makeQaJson(verdict, reviewedRevision, extras = {}) {
  return '```json\n' + JSON.stringify({
    verdict,
    reviewedRevision,
    summary: extras.summary || (verdict === 'pass' ? 'All criteria verified.' : 'Found defects.'),
    evidence: extras.evidence || ['Checked deliverable file in workspace'],
    ...(extras.issues ? { issues: extras.issues } : {}),
    ...(extras.memorySuggestion ? { memorySuggestion: extras.memorySuggestion } : {}),
  }, null, 2) + '\n```'
}

test('project routing: explicit role capabilities, distinct RD/QA, team room pool, and unsupported host pause', () => {
  const dir = makeTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })

    // Single bot with both rd and qa cannot fill both distinct roles
    const dual = store.saveBot({
      name: 'DualBot',
      kind: 'bot',
      mode: 'agent',
      modelConfig: { source: 'dsh' },
      projectRoles: ['rd', 'qa'],
    })
    const singleSel = selectProjectRoles(store, {})
    assert.equal(singleSel.ok, false)
    assert.match(singleSel.message, /distinct/i)

    // Chat-only bot with qa role is NOT eligible (requires agent + dsh)
    store.saveBot({
      name: 'ChatQA',
      kind: 'bot',
      mode: 'chat',
      modelConfig: { source: 'dsh' },
      projectRoles: ['qa'],
    })
    assert.equal(selectProjectRoles(store, {}).ok, false)

    // Adding a second eligible agent QA enables distinct pairing (dual -> rd, qa2 -> qa)
    const qa2 = store.saveBot({
      name: 'AgentQA',
      kind: 'bot',
      mode: 'agent',
      modelConfig: { source: 'dsh' },
      projectRoles: ['qa'],
    })
    const okSel = selectProjectRoles(store, {})
    assert.equal(okSel.ok, true)
    assert.equal(okSel.rdBot.id, dual.id)
    assert.equal(okSel.qaBot.id, qa2.id)

    // Team room pool restricts candidates to room members
    const smallRoom = store.saveBot({
      name: 'OnlyDualRoom',
      kind: 'room',
      memberIds: [dual.id],
    })
    const poolFail = selectProjectRoles(store, { teamRoomId: smallRoom.id })
    assert.equal(poolFail.ok, false)

    // Unsupported host pauses clearly on creation
    const runner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: false, reason: 'ctx.agents missing in test host' }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async () => ({ text: 'unused' }),
    }, { autoStart: false })
    const proj = runner.createProject({
      name: 'UnsupportedHostProj',
      goal: 'Build tool',
      acceptance: 'Works',
    })
    assert.equal(proj.status, 'paused')
    assert.equal(proj.pauseReason, 'unsupported_host')
    runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('busy queue: single active worker per bot queues second project and drains automatically', async () => {
  const dir = makeTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })
    const { rd, qa } = makeRdQaBots(store)

    let activeRdCount = 0
    let maxConcurrentRd = 0
    let releaseFirstRd
    const firstRdStarted = new Promise(resolve => { releaseFirstRd = resolve })
    let unblockFirstRd
    const firstRdGate = new Promise(resolve => { unblockFirstRd = resolve })

    const runner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir }) => {
        if (bot.id === rd.id) {
          activeRdCount += 1
          maxConcurrentRd = Math.max(maxConcurrentRd, activeRdCount)
          if (workspaceDir.includes(p1.id)) {
            releaseFirstRd()
            await firstRdGate
          }
          writeFileSync(join(workspaceDir, 'out.txt'), `built-${Date.now()}`, 'utf8')
          activeRdCount -= 1
          return { text: 'Built out.txt' }
        }
        const snap = snapshotWorkspace(workspaceDir)
        return { text: makeQaJson('pass', snap.hash) }
      },
    })

    const p1 = runner.createProject({ name: 'Proj-1', goal: 'G1', acceptance: 'A1' })
    await firstRdStarted

    const p2 = runner.createProject({ name: 'Proj-2', goal: 'G2', acceptance: 'A2' })
    // Wait a tick for queue evaluation to mark p2 waiting on busy rd bot
    await waitFor(() => runner.getProject(p2.id)?.waitingForBotId === rd.id)
    assert.equal(runner.getProject(p2.id)?.status, 'queued')
    assert.equal(maxConcurrentRd, 1)

    unblockFirstRd()
    await waitFor(() =>
      runner.getProject(p1.id)?.status === 'completed'
      && runner.getProject(p2.id)?.status === 'completed',
    )
    assert.equal(maxConcurrentRd, 1)
    assert.equal(runner.getProject(p1.id)?.qaBotId, qa.id)
    assert.equal(runner.getProject(p2.id)?.qaBotId, qa.id)
    runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('RD -> QA return -> RD fix -> QA pass, plus stale verdict, prose-only, workspace mutation, and symlink safety', async () => {
  const dir = makeTempDir()
  const outsideDir = makeTempDir('cete-outside-')
  try {
    // 1. Symlink safety: snapshotWorkspace never follows symlinks outside workspace
    const outsideSecret = join(outsideDir, 'secret.txt')
    writeFileSync(outsideSecret, 'TOP-SECRET-OUTSIDE', 'utf8')
    const safeWs = join(dir, 'ws-check')
    const store = new CeteStore(dir, { seedDefaults: false })
    const { rd, qa } = makeRdQaBots(store)
    const wsCheckDir = store.ensureProjectWorkspaceDir('symlink-check')
    writeFileSync(join(wsCheckDir, 'deliverable.txt'), 'ok', 'utf8')
    symlinkSync(outsideSecret, join(wsCheckDir, 'escape-link.txt'))
    const snap1 = snapshotWorkspace(wsCheckDir)
    assert.equal(snap1.fileCount, 1)
    assert.equal(snap1.symlinksSkipped, 1)
    // Changing outside file MUST NOT change workspace snapshot hash
    writeFileSync(outsideSecret, 'MUTATED-OUTSIDE', 'utf8')
    const snap2 = snapshotWorkspace(wsCheckDir)
    assert.equal(snap2.hash, snap1.hash)
    assert.ok(safeWs)

    // 2. Verdict parser rejects prose-only and stale revision
    assert.equal(parseAndValidateQaVerdict('Looks good to me! LGTM!', 'abc123').ok, false)
    assert.equal(parseAndValidateQaVerdict(makeQaJson('pass', 'wrong-hash'), 'expected-hash').ok, false)

    // 3. Full RD -> QA (fail) -> RD fix -> QA (pass) cycle
    let qaCalls = 0
    let rdCalls = 0
    const runner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 1, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir }) => {
        if (bot.id === rd.id) {
          rdCalls += 1
          writeFileSync(join(workspaceDir, 'app.js'), `export const v = ${rdCalls}\n`, 'utf8')
          return { text: `RD attempt ${rdCalls}` }
        }
        qaCalls += 1
        const snap = snapshotWorkspace(workspaceDir)
        if (qaCalls === 1) {
          return {
            text: makeQaJson('fail', snap.hash, {
              issues: ['Version must be 2'],
              evidence: ['Read app.js: found v = 1'],
            }),
          }
        }
        return {
          text: makeQaJson('pass', snap.hash, {
            evidence: ['Read app.js: verified v = 2'],
          }),
        }
      },
    })

    const proj = runner.createProject({ name: 'LoopProj', goal: 'Build v2', acceptance: 'v === 2', maxQaReturns: 1 })
    await waitFor(() => runner.getProject(proj.id)?.status === 'completed')
    const done = runner.requireProject(proj.id)
    assert.equal(done.qaReturnCount, 1)
    assert.equal(done.timeline.length, 4)
    assert.deepEqual(done.timeline.map(t => t.stage), ['rd_implement', 'qa_review', 'rd_fix', 'qa_review'])
    assert.deepEqual(done.timeline.map(t => t.status), ['passed', 'returned', 'passed', 'passed'])
    runner.dispose()

    // 4. Stale QA response pauses with validation_failed
    const staleRunner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir }) => {
        if (bot.id === rd.id) {
          writeFileSync(join(workspaceDir, 'index.js'), 'export const x = 1\n', 'utf8')
          return { text: 'Created index.js' }
        }
        return { text: makeQaJson('pass', '000000000000stale') }
      },
    })
    const staleProj = staleRunner.createProject({ name: 'StaleProj', goal: 'G', acceptance: 'A' })
    await waitFor(() => staleRunner.getProject(staleProj.id)?.status === 'paused')
    const staleFinal = staleRunner.requireProject(staleProj.id)
    assert.equal(staleFinal.pauseReason, 'validation_failed')
    assert.match(staleFinal.pauseMessage || '', /stale/i)
    staleRunner.dispose()

    // 5. Workspace mutation during QA review pauses with validation_failed
    const mutRunner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir }) => {
        if (bot.id === rd.id) {
          writeFileSync(join(workspaceDir, 'index.js'), 'export const x = 1\n', 'utf8')
          return { text: 'Created index.js' }
        }
        const before = snapshotWorkspace(workspaceDir)
        writeFileSync(join(workspaceDir, 'tampered.txt'), 'oops', 'utf8')
        return { text: makeQaJson('pass', before.hash) }
      },
    })
    const mutProj = mutRunner.createProject({ name: 'MutProj', goal: 'G', acceptance: 'A' })
    await waitFor(() => mutRunner.getProject(mutProj.id)?.status === 'paused')
    assert.equal(mutRunner.requireProject(mutProj.id).pauseReason, 'validation_failed')
    assert.match(mutRunner.requireProject(mutProj.id).pauseMessage || '', /mutated/i)
    mutRunner.dispose()
    assert.ok(qa.id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outsideDir, { recursive: true, force: true })
  }
})

test('memory scopes & transcript isolation: project notes, opt-in private role memory, zero DM/room leakage', async () => {
  const dir = makeTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })
    const { rd, qa } = makeRdQaBots(store, {
      rdMemory: { enabled: true, content: 'RD-PRIVATE-RULE-XYZ' },
      qaMemory: { enabled: false, content: 'QA-DISABLED-SECRET-999' },
    })

    // Seed standalone DM history and a room transcript to prove zero leakage
    store.appendMessage(rd.id, { role: 'user', text: 'STANDALONE-DM-SECRET', status: 'done' })
    const room = store.saveBot({ name: 'TeamRoom', kind: 'room', memberIds: [rd.id, qa.id] })
    store.appendMessage(room.id, { role: 'user', text: 'ROOM-TRANSCRIPT-SECRET', status: 'done' })

    const observedPrompts = new Map()
    const runner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir, systemPrompt, promptText }) => {
        const list = observedPrompts.get(bot.id) || []
        list.push({ systemPrompt, promptText })
        observedPrompts.set(bot.id, list)
        if (bot.id === rd.id) {
          writeFileSync(join(workspaceDir, 'deliverable.md'), '# Done\n', 'utf8')
          return { text: 'Created deliverable.md' }
        }
        const snap = snapshotWorkspace(workspaceDir)
        return { text: makeQaJson('pass', snap.hash, { memorySuggestion: 'Recheck the required heading in deliverable.md.' }) }
      },
    })

    const p1 = runner.createProject({
      name: 'MemProj1',
      goal: 'G1',
      acceptance: 'A1',
      projectMemory: 'PROJECT-1-NOTES-ONLY',
      suggestMemory: true,
    })
    await waitFor(() => runner.getProject(p1.id)?.status === 'completed')

    const p2 = runner.createProject({
      name: 'MemProj2',
      goal: 'G2',
      acceptance: 'A2',
      projectMemory: 'PROJECT-2-NOTES-ONLY',
      useRoleMemory: false,
    })
    await waitFor(() => runner.getProject(p2.id)?.status === 'completed')

    const rdCalls = observedPrompts.get(rd.id) || []
    const qaCalls = observedPrompts.get(qa.id) || []
    assert.equal(rdCalls.length, 2)
    assert.equal(qaCalls.length, 2)

    // RD gets its own enabled private memory; QA does NOT get RD's private memory or its own disabled memory
    assert.match(rdCalls[0].systemPrompt, /RD-PRIVATE-RULE-XYZ/)
    assert.doesNotMatch(rdCalls[0].systemPrompt, /QA-DISABLED-SECRET-999/)
    assert.doesNotMatch(qaCalls[0].systemPrompt, /RD-PRIVATE-RULE-XYZ/)
    assert.doesNotMatch(qaCalls[0].systemPrompt, /QA-DISABLED-SECRET-999/)

    // Project notes stay strictly scoped per project (no cross-project learning/leakage)
    assert.match(rdCalls[0].systemPrompt, /PROJECT-1-NOTES-ONLY/)
    assert.doesNotMatch(rdCalls[0].systemPrompt, /PROJECT-2-NOTES-ONLY/)
    assert.match(rdCalls[1].systemPrompt, /PROJECT-2-NOTES-ONLY/)
    assert.doesNotMatch(rdCalls[1].systemPrompt, /PROJECT-1-NOTES-ONLY/)
    assert.doesNotMatch(rdCalls[1].systemPrompt, /RD-PRIVATE-RULE-XYZ/)
    assert.equal(runner.getProject(p1.id).projectMemory, 'PROJECT-1-NOTES-ONLY')
    assert.match(runner.getProject(p1.id).timeline.at(-1).verdict.memorySuggestion, /deliverable/)
    assert.equal(runner.getProject(p2.id).timeline.at(-1).verdict.memorySuggestion, undefined)

    // Zero standalone DM or room transcript leakage in prompts or written back to histories
    for (const call of [...rdCalls, ...qaCalls]) {
      assert.doesNotMatch(call.systemPrompt, /STANDALONE-DM-SECRET|ROOM-TRANSCRIPT-SECRET/)
      assert.doesNotMatch(call.promptText, /STANDALONE-DM-SECRET|ROOM-TRANSCRIPT-SECRET/)
    }
    assert.equal(store.getMessageCount(rd.id), 1)
    assert.equal(store.getMessageCount(qa.id), 0)
    assert.equal(store.getMessageCount(room.id), 1)

    runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('restart recovery: queued stage auto-resumes; in-flight execution becomes interrupted requiring explicit resume', async () => {
  const dir = makeTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })
    const { rd, qa } = makeRdQaBots(store)

    // Case A: Restart between queued stages (RD finished, QA queued, no activeAttempt)
    const wsQueued = store.ensureProjectWorkspaceDir('proj-queued-restart')
    writeFileSync(join(wsQueued, 'result.txt'), 'ready-for-qa', 'utf8')
    const queuedSnap = snapshotWorkspace(wsQueued)
    const now = Date.now()
    store.saveProject({
      id: 'proj-queued-restart',
      name: 'QueuedRestart',
      goal: 'Ship feature',
      acceptance: 'QA passes',
      plan: '',
      workspaceDir: wsQueued,
      status: 'queued',
      nextStage: 'qa_review',
      rdBotId: rd.id,
      rdBotName: rd.name,
      qaBotId: qa.id,
      qaBotName: qa.name,
      deliverableRevisionHash: queuedSnap.hash,
      qaReturnCount: 0,
      maxQaReturns: 2,
      totalStagesExecuted: 1,
      maxTotalStages: 8,
      projectMemory: '',
      activeAttempt: null,
      timeline: [],
      createdAtMs: now - 2000,
      updatedAtMs: now - 2000,
    })

    // Case B: Restart in middle of execution (status === 'running' + durable activeAttempt marker)
    const wsInFlight = store.ensureProjectWorkspaceDir('proj-inflight-restart')
    const inFlightSnap = snapshotWorkspace(wsInFlight)
    store.saveProject({
      id: 'proj-inflight-restart',
      name: 'InFlightRestart',
      goal: 'Build feature',
      acceptance: 'QA passes',
      plan: '',
      workspaceDir: wsInFlight,
      status: 'running',
      nextStage: 'rd_implement',
      rdBotId: rd.id,
      rdBotName: rd.name,
      qaBotId: qa.id,
      qaBotName: qa.name,
      qaReturnCount: 0,
      maxQaReturns: 2,
      totalStagesExecuted: 0,
      maxTotalStages: 8,
      projectMemory: '',
      activeAttempt: {
        attemptId: 'att-crash-1',
        stageId: 'stg-crash-1',
        stage: 'rd_implement',
        role: 'rd',
        botId: rd.id,
        botName: rd.name,
        startedAtMs: now - 1000,
        workspaceBeforeHash: inFlightSnap.hash,
      },
      timeline: [
        {
          id: 'stg-crash-1',
          attempt: 1,
          stage: 'rd_implement',
          role: 'rd',
          botId: rd.id,
          botName: rd.name,
          status: 'running',
          startedAtMs: now - 1000,
          workspaceBeforeHash: inFlightSnap.hash,
        },
      ],
      createdAtMs: now - 1000,
      updatedAtMs: now - 1000,
    })

    const executed = []
    const runner = new ProjectRunner(store, {
      isHostSupported: () => ({ ok: true }),
      getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
      runStageTurn: async ({ bot, workspaceDir }) => {
        executed.push({ botId: bot.id, workspaceDir })
        if (bot.id === rd.id) {
          writeFileSync(join(workspaceDir, 'recovered.txt'), 'fixed-after-resume', 'utf8')
          return { text: 'Wrote recovered.txt' }
        }
        const snap = snapshotWorkspace(workspaceDir)
        return { text: makeQaJson('pass', snap.hash) }
      },
    })

    // Queued project automatically runs QA and completes on startup
    await waitFor(() => runner.getProject('proj-queued-restart')?.status === 'completed')

    // In-flight project MUST stay interrupted and NOT auto-run
    const interrupted = runner.requireProject('proj-inflight-restart')
    assert.equal(interrupted.status, 'interrupted')
    assert.equal(interrupted.pauseReason, 'interrupted')
    assert.equal(interrupted.activeAttempt, null)
    assert.equal(interrupted.timeline[0]?.status, 'interrupted')
    assert.equal(executed.some(e => e.workspaceDir === wsInFlight), false)

    // Explicit user resume runs RD -> QA and completes
    runner.resumeProject('proj-inflight-restart')
    await waitFor(() => runner.getProject('proj-inflight-restart')?.status === 'completed')
    assert.equal(executed.some(e => e.workspaceDir === wsInFlight), true)
    runner.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('only one coordinator can change a project directory at a time', () => {
  const dir = makeTempDir()
  const executor = {
    isHostSupported: () => ({ ok: false }),
    getProjectDefaults: () => ({ maxQaReturns: 2, maxTotalStages: 8 }),
    runStageTurn: async () => ({ text: 'unused' }),
  }
  const store = new CeteStore(dir, { seedDefaults: false })
  const first = new ProjectRunner(store, executor)
  try {
    const project = first.createProject({ name: 'Owner test', goal: 'Test ownership', acceptance: 'Single writer' })
    const second = new ProjectRunner(store, executor)
    try {
      assert.throws(() => second.updateProject({ id: project.id, projectMemory: 'second writer' }), { code: 'CETE_RUN_ACTIVE' })
      assert.equal(second.getProject(project.id).projectMemory, '')
      first.dispose()
      assert.equal(second.updateProject({ id: project.id, projectMemory: 'new owner' }).projectMemory, 'new owner')
    } finally {
      second.dispose()
    }
  } finally {
    first.dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('project HTTP routes and no broad scheduler-settings model tool', async () => {
  const dir = makeTempDir()
  try {
    const store = new CeteStore(dir, { seedDefaults: false })
    makeRdQaBots(store)

    const registeredTools = []
    const ctx = {
      get: () => undefined,
      tools: {
        register: (tool) => {
          registeredTools.push(tool.name)
          return () => {}
        },
      },
    }
    const runtime = new CeteRuntime(ctx, store)
    registerCeteTools(ctx, runtime)

    // Ensure no broad scheduler-config mutation tool is exposed to models
    assert.equal(registeredTools.some(n => /project|scheduler/i.test(n)), false)

    const routes = createCeteFetchRoutes(runtime)
    const callRoute = async (path, method = 'GET', body) => {
      const route = routes.find(r => r.path === path)
      assert.ok(route, `Missing route ${path}`)
      const req = new Request(`http://local${path}`, {
        method,
        ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      return await route.fetch(req)
    }

    const createRes = await callRoute('/api/cete/projects-create', 'POST', {
      name: 'RouteProj',
      goal: 'Test route',
      acceptance: 'Route responds',
      projectMemory: 'Initial note',
    })
    assert.equal(createRes.status, 200)
    const created = (await createRes.json()).project
    assert.equal(created.name, 'RouteProj')
    assert.equal(created.pauseReason, 'unsupported_host')

    const updateRes = await callRoute('/api/cete/projects-update', 'POST', {
      id: created.id,
      projectMemory: 'Updated note',
      maxQaReturns: 4,
    })
    assert.equal(updateRes.status, 200)
    const updated = (await updateRes.json()).project
    assert.equal(updated.projectMemory, 'Updated note')
    assert.equal(updated.maxQaReturns, 4)

    const listRes = await callRoute('/api/cete/projects', 'GET')
    assert.equal((await listRes.json()).projects.length, 1)

    const stopRes = await callRoute('/api/cete/projects-action', 'POST', { id: created.id, action: 'stop' })
    assert.equal((await stopRes.json()).project.status, 'stopped')

    const delRes = await callRoute('/api/cete/projects-delete', 'POST', { id: created.id })
    assert.equal(delRes.status, 200)
    assert.equal(runtime.getProjectRunner().listProjects().length, 0)
    runtime.dispose()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
