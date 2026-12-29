import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { truncateSync, mkdirSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { ShellJobTracker } from '../packages/core/src/turns/shell.ts'
import { DeliveryAudit, parseChecks } from '../packages/core/src/tasks/delivery-audit.ts'
import { previewDelivery, previewWorkspaceFile } from '../packages/core/src/tasks/file-preview.ts'
import { suggestReview } from '../packages/contracts/src/mentions.ts'
import { testTempDir } from './fixtures/cleanup.ts'

test('Suggestions recognize explicit review requests without converting ordinary mentions', () => {
  const members = ['开发', '测试', '测试主管'].map(name => ({ id: name, name }))
  const result = suggestReview('@开发 修复登录问题，做完让 @测试主管 验收，不通过就返工两次。', members)
  assert.equal(result?.text, '@开发 @测试主管 修复登录问题')
  assert.equal(result?.limit, 2)
  for (const input of ['@开发 @测试 修复登录', '@开发 不要让 @测试 验收', '@开发 讨论 @测试 验收', '@开发 做完，让 @开发 验收', '@开发 修改，让 @测试 验收，返工五次']) {
    assert.equal(suggestReview(input, members), undefined)
  }
})

test('Chat previews read only bounded source and document files in the primary directory', async t => {
  const root = testTempDir(t, 'cete-chat-preview-')
  const cwd = join(root, 'work')
  mkdirSync(cwd)
  writeFileSync(join(root, 'outside.js'), 'outside')
  writeFileSync(join(cwd, 'index.d.ts'), 'export type Item = string')
  assert.equal(await previewWorkspaceFile(cwd, 'index.d.ts'), 'export type Item = string')
  assert.equal(await previewWorkspaceFile(realpathSync.native(cwd), 'index.d.ts'), 'export type Item = string')
  const alias = join(root, 'linked-workspace')
  symlinkSync(cwd, alias, process.platform === 'win32' ? 'junction' : 'dir')
  assert.equal(await previewWorkspaceFile(alias, 'index.d.ts'), undefined)
  for (const file of ['../outside.js', '..\\outside.js', join(root, 'outside.js'), 'missing.md']) {
    assert.equal(await previewWorkspaceFile(cwd, file), undefined)
  }
  for (const [name, value] of [['.hidden.md', 'hidden'], ['binary.txt', 'a\0b'], ['big.js', 'a'.repeat(262145)]] as const) {
    writeFileSync(join(cwd, name), value)
    assert.equal(await previewWorkspaceFile(cwd, name), undefined)
  }
})

test('Delivery previews require the reviewed root and bounded UTF-8 text, and mask suspected secrets', async t => {
  const cwd = testTempDir(t, 'cete-preview-')
  const checks = { files: ['note.txt'] }
  for (const value of ['line\n'.repeat(4000) + 'sk-' + 'z'.repeat(24), 'a\0b', Buffer.from([0xff]), 'a'.repeat(256 * 1024 + 1)]) {
    writeFileSync(join(cwd, 'note.txt'), value)
    const audit = new DeliveryAudit(cwd, checks)
    const { proofs } = await audit.verify()
    const acceptance = {
      checks, criteria: [], maxReworks: 1, reworks: [],
      workspace: audit.root,
      reviews: [{ outcome: 'accepted' as const, proofs, atMs: 1, reason: '', preview: '' }],
    }
    const result = await previewDelivery(cwd, acceptance, 'note.txt')
    if (typeof value === 'string' && value.startsWith('line')) assert.equal(result, 'line\n'.repeat(4000) + '[REDACTED_API_KEY]')
    else assert.equal(result, undefined)
    acceptance.workspace = join(cwd, 'other')
    assert.equal(await previewDelivery(cwd, acceptance, 'note.txt'), undefined)
  }
})

test('File proof refuses traversal, aliases, empty, oversized and missing files', async t => {
  const root = testTempDir(t, 'cete-proof-path-')
  const dir = join(root, 'work')
  mkdirSync(dir)
  writeFileSync(join(root, 'private'), 'private')
  symlinkSync(root, join(dir, 'alias'), process.platform === 'win32' ? 'junction' : 'dir')
  writeFileSync(join(dir, 'empty'), '')
  writeFileSync(join(dir, 'large'), '')
  truncateSync(join(dir, 'large'), 64 * 2 ** 20 + 1)
  for (const path of ['../private', '/etc/passwd', 'D:\\private', 'a/../private', 'a:stream', 'NUL', '']) {
    assert.throws(() => parseChecks('交付文件：' + path))
  }
  for (const file of ['empty', 'large', 'alias/private', 'missing']) {
    assert.ok((await new DeliveryAudit(dir, { files: [file] }).verify()).reason)
  }
})

test('Shell receipts and workspace aliases must resolve to the same physical directory', async t => {
  const root = testTempDir(t, 'cete-shell-root-')
  const cwd = join(root, 'work')
  const alias = join(root, 'alias')
  mkdirSync(cwd)
  symlinkSync(cwd, alias, process.platform === 'win32' ? 'junction' : 'dir')
  const command = 'node --test'
  const audit = new DeliveryAudit(alias, { files: [], command })
  for (const dir of [root, alias]) {
    const record = await audit.observe('bash', { command })
    record!({ value: { kind: 'foreground', cwd: dir, exitCode: 0 } })
    assert.equal((await audit.verify()).reason === undefined, dir === alias)
  }
})

test('Check command requires a matching final foreground result in this workspace and revision', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-proof-cli-'))
  const command = 'node --test'
  const audit = new DeliveryAudit(cwd, { files: ['out.txt'], command })
  writeFileSync(join(cwd, 'out.txt'), 'one')
  const success = { kind: 'foreground', cwd, exitCode: 0 }
  assert.equal(await audit.observe('bash', { command: 'echo ok' }), undefined)
  for (const override of [{ kind: 'promoted' }, { cwd: join(cwd, 'other') }, { sandbox: { denied: true } }, { timedOut: true }, { exitCode: null }]) {
    (await audit.observe('bash', { command }))!({ value: { ...success, ...override } })
    assert.ok((await audit.verify()).reason)
  }
  ;(await audit.observe('pwsh', { command }))!({ value: { kind: 'promoted', cwd, jobId: 'example' } })
  assert.equal(await audit.observe('job_output', { job_id: 'example' }), undefined)
  const pending = await audit.verify()
  assert.equal(pending.blocked, true)
  assert.match(pending.reason!, /已转到后台/)
  ;(await audit.observe('bash', { command }))!({ value: success })
  assert.equal((await audit.verify()).reason, undefined)
  writeFileSync(join(cwd, 'out.txt'), 'two')
  assert.ok((await audit.verify()).reason)
})

test('Check up to 64 files under a shared budget, including a multi-chunk file', async t => {
  const root = testTempDir(t, 'cete-shared-budget-')
  const files = Array.from({ length: 64 }, (_, index) => index + '.txt')
  const text = files.map(file => '交付文件：' + file).join('\n')
  for (const file of files) writeFileSync(join(root, file), 'test')
  const payload = Buffer.alloc(2 ** 20 + 23, 42)
  writeFileSync(join(root, files[0]!), payload)
  const audit = new DeliveryAudit(root, parseChecks(text)!)
  const result = await audit.verify()
  assert.equal(result.proofs.length, 64)
  assert.ok(result.proofs[0]?.endsWith(createHash('sha256').update(payload).digest('hex')))
  assert.throws(() => parseChecks(text + '\n交付文件：extra.txt'), /64/)
  truncateSync(join(root, files[1]!), 63 * 2 ** 20)
  assert.match((await audit.verify()).reason!, /64 MiB/)
  const abort = new AbortController()
  const pending = new DeliveryAudit(root, parseChecks(text)!, abort.signal).verify()
  abort.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('Background receipts require the same shell invocation, producer and numeric exit', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-job-receipt-'))
  const command = 'node check.js'
  const owner = 'session'
  const job = { owner, kind: 'pwsh', label: command, startedAt: 12, finishedAt: 34,
    status: 'completed', id: 'job', detail: 'exit code: 0', exitCode: 0 }
  const receipt = { ...job, jobId: 'job', toolCall: { callId: 'call' }, cause: 'producer', producerReported: true }
  async function run(view = {}, event: object | null = {}, before = false) {
    const audit = new DeliveryAudit(cwd, { files: [], command })
    const tracker = new ShellJobTracker({
      get: () => ({ ...job, ...view }), wait: () => assert.fail('unexpected wait'),
    } as never, owner as never, [command])
    const pending = (await audit.observe('pwsh', { command }))!({ value: { kind: 'promoted', cwd, jobId: 'job' } })!
    if (before) tracker.track(pending, 'call', 'pwsh')
    if (event) tracker.settled({ ...receipt, ...event } as never)
    if (!before) tracker.track(pending, 'call', 'pwsh')
    await tracker.finish(new AbortController().signal)
    return audit.verify()
  }
  assert.deepEqual((await run()).proofs, ['DSH job · job', command + ' · exit 0'])
  assert.equal((await run({}, {}, true)).reason, undefined)
  for (const view of [{ owner: 'other' }, { id: 'other' }, { label: 'other' }, { kind: 'bash' },
    { status: 'killed' }, { status: 'failed' }, { status: 'stopping' }, { exitCode: undefined },
    { exitCode: '0' }, { detail: 'exit code: 0; sandbox denied' }, { finishedAt: 35 }]) {
    assert.equal((await run(view)).blocked, true)
  }
  for (const event of [null, { owner: 'other' }, { label: 'other' }, { jobId: 'other' }, { cause: 'kill' },
    { cause: 'teardown' }, { toolCall: { callId: 'other' } }, { status: 'failed' }, { producerReported: false }]) {
    assert.equal((await run({}, event)).blocked, true)
  }
  const bad = await run({ exitCode: 7, detail: 'exit code: 7' }, { detail: 'exit code: 7' })
  assert.match(bad.reason!, /退出码为 7/)
})

test('Waiting for the host is cancellable and never validates a changed or superseded submission', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-job-wait-'))
  const command = 'node check.js'
  const file = join(cwd, 'out.txt')
  for (const mode of ['ok', 'changed', 'superseded', 'aborted', 'evicted']) {
    writeFileSync(file, 'before')
    const controller = new AbortController()
    const audit = new DeliveryAudit(cwd, { files: ['out.txt'], command })
    const pending = (await audit.observe('bash', { command, run_in_background: true }))!({
      value: { kind: 'background', cwd, jobId: 'job' },
    })!
    const job = { id: 'job', owner: 'session', label: command, kind: 'bash', startedAt: 1 }
    const tracker = new ShellJobTracker({
      get: () => ({ ...job, status: 'running' }),
      async wait(id: string, _timeout: number, owner: string, signal: AbortSignal) {
        assert.equal(id, job.id)
        assert.equal(owner, job.owner)
        assert.equal(signal, controller.signal)
        if (mode === 'evicted') throw new Error('missing')
        if (mode === 'aborted') controller.abort()
        if (mode === 'changed') writeFileSync(file, 'after')
        if (mode === 'superseded') await audit.observe('bash', { command })
        const terminal = { ...job, status: 'completed', finishedAt: 3, exitCode: 0, detail: 'exit code: 0' }
        tracker.settled({ ...terminal, jobId: id, cause: 'producer', producerReported: true, toolCall: { callId: 'c' } } as never)
        return terminal
      },
    } as never, 'session' as never, [command])
    tracker.track(pending, 'c', 'bash')
    if (mode === 'aborted') await assert.rejects(tracker.finish(controller.signal), /abort/i)
    else await tracker.finish(controller.signal)
    const result = await audit.verify()
    if (mode === 'ok') assert.equal(result.reason, undefined)
    else assert.ok(result.reason)
  }
})

test('Project checks bind both commands to the same delivery and separate background receipts', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-project-proof-'))
  const file = join(cwd, 'module.js')
  const checks = parseChecks('Deliverable file: module.js\nCheck command: unit\nProject check: integration')!
  assert.throws(() => parseChecks('工程验收：all'))
  assert.throws(() => parseChecks('交付文件：a\n工程验收：all\nProject check: again'))
  const audit = new DeliveryAudit(cwd, checks)
  const pass = { value: { kind: 'foreground', cwd, exitCode: 0 } }
  writeFileSync(file, 'v1')
  ;(await audit.observe('bash', { command: 'unit' }))!(pass)
  assert.equal((await audit.verify()).blocked, true)
  writeFileSync(file, 'v2')
  ;(await audit.observe('bash', { command: 'integration' }))!(pass)
  assert.match((await audit.verify()).reason!, /发生变化/)
  const pending = await Promise.all(audit.commands.map(async command =>
    (await audit.observe('bash', { command }))!({ value: { cwd, kind: 'promoted', jobId: command + '-job' } })!))
  pending[1]!.settle(0)
  assert.equal((await audit.verify()).blocked, true)
  pending[0]!.settle(0)
  assert.deepEqual((await audit.verify()).proofs.slice(1), ['DSH job · unit-job', 'unit · exit 0', 'DSH job · integration-job', 'integration · exit 0'])
  const reverse = new DeliveryAudit(cwd, checks)
  ;(await reverse.observe('bash', { command: 'integration' }))!(pass)
  ;(await reverse.observe('bash', { command: 'unit' }))!(pass)
  assert.deepEqual((await reverse.verify()).proofs.slice(1), ['integration · exit 0', 'unit · exit 0'])
  assert.deepEqual(new DeliveryAudit(cwd, { ...checks, projectCommand: 'unit' }).commands, ['unit'])
})

test('A second project invocation cannot replace an outstanding background check', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-pending-gate-'))
  writeFileSync(join(cwd, 'module.js'), 'project')
  const audit = new DeliveryAudit(cwd, { files: ['module.js'], projectCommand: 'suite' })
  const pending = (await audit.observe('bash', { command: 'suite' }))!({
    value: { kind: 'background', cwd, jobId: 'original' },
  })!
  const repeated = await audit.observe('bash', { command: 'suite' })
  repeated?.({ value: { kind: 'foreground', cwd, exitCode: 0 } })
  pending.settle(1)
  assert.match((await audit.verify()).reason!, /工程验收退出码为 1/)
})

test('A failed project gate cannot be cleared by a second invocation within the same submission', async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-plan-gate-'))
  writeFileSync(join(cwd, 'module.js'), 'project')
  const checks = { files: ['module.js'], projectCommand: 'suite' }
  const audit = new DeliveryAudit(cwd, checks)
  ;(await audit.observe('bash', { command: 'suite' }))!({ value: { cwd, kind: 'foreground', exitCode: 1 } })
  assert.equal(await audit.observe('bash', { command: 'suite' }), undefined)
  assert.match((await audit.verify()).reason!, /工程验收退出码为 1/)
  const next = new DeliveryAudit(cwd, checks)
  ;(await next.observe('bash', { command: 'suite' }))!({ value: { cwd, kind: 'foreground', exitCode: 0 } })
  assert.equal((await next.verify()).reason, undefined)
})
