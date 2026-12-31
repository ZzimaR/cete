import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import test, { type TestContext } from 'node:test'
import { codexUsage } from '../official/plans/chatgpt/quota.ts'

const executable = resolve('nonexistent-test-codex.exe')
const frame = (id: number, result: unknown) => JSON.stringify({ id, result }) + '\n'
const initialized = frame(1, { userAgent: 'fixture' })

function fixture(t: TestContext) {
  const stdout = new PassThrough()
  const stdin = new PassThrough()
  const sent: { id?: number; method: string }[] = []
  stdin.on('data', data => sent.push(JSON.parse(data.toString())))
  const kill = t.mock.fn()
  const child = Object.assign(new EventEmitter(), { stdin, stdout, kill })
  const spawn = t.mock.method(childProcess, 'spawn', () => child)
  const result = codexUsage(executable)
  return { result, child, sent, stdout, spawn, kill }
}

test('Codex uses a fixed read-only stdio exchange and keeps only the multi-bucket windows', async t => {
  const { result, spawn, sent, stdout, kill } = fixture(t)
  assert.equal(await codexUsage('codex'), undefined)
  assert.equal(spawn.mock.callCount(), 1)
  const [file, args, options] = spawn.mock.calls[0]!.arguments
  assert.equal(file, executable)
  assert.deepEqual(args, ['app-server', '--listen', 'stdio://'])
  assert.equal(options.shell, false)
  assert.equal(options.windowsHide, true)
  assert.notEqual(options.cwd, process.cwd())
  assert.deepEqual(options.stdio, ['pipe', 'pipe', 'ignore'])
  for (const name of Object.keys(options.env)) {
    assert.match(name, /^(SystemRoot|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|HOME|TEMP|TMP|TMPDIR)$/)
  }
  assert.deepEqual(sent.map(call => call.method), ['initialize'])
  stdout.write(initialized.slice(0, 8))
  stdout.write(initialized.slice(8) + '{"method":"account/updated","params":{"email":"private@example.org"}}\n')
  assert.deepEqual(sent.slice(1), [{ method: 'initialized' }, { method: 'account/rateLimits/read', id: 2 }])
  const response = Buffer.from(frame(2, {
    rateLimits: { primary: { usedPercent: 60 } },
    rateLimitsByLimitId: {
      codex: { limitName: null, primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1800000000 },
        secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: null }, credits: { balance: 'private' } },
      code_review: { limitName: '审查', primary: null, secondary: { usedPercent: 0 } },
    },
  }))
  const cut = response.indexOf('审') + 1
  stdout.write(response.subarray(0, cut))
  stdout.write(response.subarray(cut))
  assert.deepEqual(await result, [
    { group: 'codex', name: '300', remaining: 75, resetAt: 1800000000000 },
    { group: 'codex', name: '10080', remaining: 0 },
    { group: '审查', name: 'secondary', remaining: 100 },
  ])
  assert.equal(sent.length, 3)
  assert.equal(kill.mock.callCount(), 1)
})

test('Legacy Codex windows reject malformed fields and discard non-quota data', async t => {
  const { result, stdout } = fixture(t)
  stdout.write(initialized + frame(2, {
    rateLimitsByLimitId: { bad: { primary: { usedPercent: -1 }, secondary: { usedPercent: '20' } } },
    rateLimits: { limitName: 'sk-fakefixture1234567890', limitId: 'codex', primary: { usedPercent: 42.5,
      windowDurationMins: -1, resetsAt: 1800000000000 }, secondary: { usedPercent: 101 } },
  }))
  assert.deepEqual(await result, [{ group: 'codex', name: 'primary', remaining: 57.5 }])
})

for (const [name, input] of [
  ['malformed JSON', '{invalid}\n'],
  ['unsolicited result', frame(2, {})],
  ['server request', '{"id":1,"method":"account/chatgptAuthTokens/refresh"}\n'],
  ['no account', initialized + '{"id":2,"error":{"message":"private"}}\n'],
  ['empty quota', initialized + frame(2, { rateLimits: { primary: null } })],
  ['oversized line', 'x'.repeat(256 * 1024 + 1)],
]) test('Codex closes without exposing output on ' + name, async t => {
  const { stdout, result, kill } = fixture(t)
  stdout.write(input!)
  assert.equal(await result, undefined)
  assert.equal(kill.mock.callCount(), 1)
})

test('Codex closes a stalled process even without a first response', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { child, result, kill } = fixture(t)
  t.mock.timers.tick(8000)
  assert.equal(await result, undefined)
  child.emit('close')
  assert.equal(kill.mock.callCount(), 1)
  assert.ok(child.stdin.destroyed && child.stdout.destroyed)
})
