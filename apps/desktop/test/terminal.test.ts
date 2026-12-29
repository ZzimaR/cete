import assert from 'node:assert/strict'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { testTempDir, trackDisposable } from '../../../test/fixtures/cleanup.ts'
import type { Block, Call, Input, Message } from '@cete/core/runtime/model.ts'
import type { DesktopPolicy } from '@cete/contracts/desktop.ts'
import { inspection } from '../src/runtime/policy.ts'
import { localAgents } from '../src/runtime/agent.ts'
import { Commands, type CommandRun } from '../src/runtime/commands.ts'
import type { Approve } from '../src/runtime/files.ts'
import { commandEnvironment, findShell, rememberFor } from '../src/runtime/shell.ts'

const shell = findShell()
const node = `& "${process.execPath}"`.slice(process.platform === 'win32' ? 0 : 2)
const words = (message: Message | undefined) => message?.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') ?? ''

interface Step { calls?: [name: string, args: object][]; text?: string }

/** Plays a fixed script, one entry for each model request. */
async function run(t: TestContext, script: (Step | ((input: Input) => Step))[], options: {
  approve?: Approve
  permission?: DesktopPolicy
  deny?: string[]
  onFinished?: (run: CommandRun) => void
  cwd?: string
} = {}) {
  const cwd = options.cwd ?? realpathSync.native(testTempDir(t, 'cete-terminal-'))
  const commands = new Commands()
  t.after(() => commands.dispose())
  const requests: Message[][] = []
  const offered: string[][] = []
  let calls = 0
  const model = { async *stream(input: Input) {
    requests.push([...input.messages])
    offered.push(input.tools?.map(tool => tool.name) ?? [])
    const entry = script[requests.length - 1]
    assert.ok(entry, 'unexpected model request')
    const step = typeof entry === 'function' ? entry(input) : entry
    if (step.text) yield { type: 'text-delta' as const, text: step.text }
    for (const [name, args] of step.calls ?? []) {
      yield { type: 'block-end' as const, block: { type: 'tool-call', id: `c${++calls}`, name, arguments: JSON.stringify(args) } satisfies Call as Block }
    }
  } }
  const service = localAgents(model, options.approve ?? (async () => true), () => 20, {
    terminal: { shell, commands, onFinished: options.onFinished ?? (() => {}) },
  })
  const owner = { targetId: 'bot-1', botId: 'bot-1', sessionId: 's1', resumable: true }
  const { agent } = trackDisposable(t, await service.create({
    sessionId: 'host', meta: { cwd, cetePermission: options.permission, ceteTurn: owner },
    agentOptions: { model: 'm' }, signal: new AbortController().signal, async setup(ctx: any) { if (options.deny) ctx.get('tools').restrict({ deny: options.deny }) },
  }))
  return { agent, cwd, commands, requests, offered, results: () => requests.at(-1)!.filter(message => message.role === 'tool').map(words) }
}

test('a command runs in the chosen folder and reports its output and exit code', { timeout: 30_000 }, async t => {
  const cwd = realpathSync.native(testTempDir(t, 'cete-terminal-'))
  mkdirSync(join(cwd, 'app'))
  writeFileSync(join(cwd, 'app', 'job.js'), 'console.log("你好 " + require("path").basename(process.cwd())); console.error("warned"); process.exit(Number(process.argv[2]))')
  const f = await run(t, [
    { calls: [[shell.name, { command: `${node} job.js 0`, workdir: 'app' }], [shell.name, { command: `${node} job.js 3`, workdir: 'app' }]] },
    { text: 'done' },
  ], { cwd })
  await f.agent.whenIdle()
  const [ok, failed] = f.results()
  assert.match(ok!, /你好 app/)
  assert.match(ok!, /warned/)
  assert.match(ok!, /\[exit code 0,/)
  assert.match(failed!, /\[exit code 3,/)
})

test('each command is approved first, and a refusal or a secret stops it from running or being remembered', { timeout: 30_000 }, async t => {
  const asked: Parameters<Approve>[0][] = []
  const f = await run(t, [
    { calls: [[shell.name, { command: 'echo no' }], [shell.name, { command: 'echo sk-abcdefghijklmnopqrstuvwxyz123456' }], [shell.name, { command: 'echo out', workdir: '../..' }]] },
    { text: 'done' },
  ], { approve: async ask => { asked.push(ask); return false } })
  await f.agent.whenIdle()
  assert.equal(asked.length, 2, 'a folder outside the workspace is refused without asking')
  assert.deepEqual([asked[0]!.tool, asked[0]!.path, asked[0]!.detail, asked[0]!.canRemember], [shell.name, f.cwd, 'echo no', true])
  assert.equal(asked[1]!.canRemember, false)
  assert.equal(asked[1]!.rememberFor, undefined)
  assert.doesNotMatch(JSON.stringify(asked), /abcdefghijkl/)
  assert.match(f.results()[0]!, /未批准/)
  assert.equal(f.commands.active, false)
})

test('only literal reads are translated, never chains, redirections, substitutions or arbitrary flags', () => {
  assert.deepEqual(inspection('Get-Content -Raw -Encoding utf8 -LiteralPath "src/a b.ts"', 'pwsh'), { tool: 'read', path: 'src/a b.ts' })
  assert.deepEqual(inspection('cat -- "a b"', 'bash'), { tool: 'read', path: 'a b' })
  for (const name of ['pwsh', 'bash'] as const) {
    for (const command of ['cat a > b', 'cat a | echo b', 'cat a && echo b', 'cat a; echo b', 'cat $(echo a)',
      'cat a\nls', 'cat *.ts', 'ls -l', 'cat a b', 'Get-Content -Wait a']) assert.equal(inspection(command, name), undefined, command)
  }
})

test('simple shell reads enforce resource and tool permissions without launching a program', async t => {
  const asked: string[] = []
  const f = await run(t, [
    { calls: ['cat "read me.txt"', 'ls', 'cat .env', 'cat ../outside', 'cat x > y'].map(command => [shell.name, { command }]) },
    { text: 'done' },
  ], { approve: async ask => { asked.push(ask.detail); return false } })
  writeFileSync(join(f.cwd, 'read me.txt'), 'ok sk-abcdefghijklmnopqrstuvwxyz123456')
  writeFileSync(join(f.cwd, '.env'), 'private')
  t.mock.method(f.commands, 'start', () => { throw Error('unexpected shell') })
  await f.agent.whenIdle()
  assert.deepEqual(asked, ['cat x > y'])
  assert.match(f.results()[0]!, /^ok .*REDACTED/)
  assert.doesNotMatch(f.results().join(' '), /abcdef|private/)
  assert.equal(f.results()[1], 'read me.txt')
  assert.match(f.results()[2]!, /受保护/)
  assert.match(f.results()[3]!, /工作区/)
  const denied = await run(t, [{ calls: [[shell.name, { command: 'cat x' }]] }, { text: 'done' }], { deny: ['read'] })
  await denied.agent.whenIdle()
  assert.match(denied.results()[0]!, /未授权/)
})

test('auto still asks about commands and confirmed full access skips the prompt', async t => {
  for (const permission of ['auto', 'danger-full-access'] as const) {
    let asks = 0
    const f = await run(t, [{ calls: [[shell.name, { command: 'echo hello' }]] }, { text: 'done' }],
      { permission, approve: async () => { asks++; return true } })
    await f.agent.whenIdle()
    assert.match(f.results()[0]!, /hello/)
    assert.equal(asks, permission === 'auto' ? 1 : 0)
  }
})

test('a read-only agent has no terminal', async t => {
  const f = await run(t, [{ calls: [[shell.name, { command: 'echo hi' }]] }, { text: 'done' }], { permission: 'read-only' })
  await f.agent.whenIdle()
  assert.ok(!f.offered[0]!.includes(shell.name) && !f.offered[0]!.includes('command_output'))
  assert.match(f.results()[0]!, /未授权/)
})

test('a background command outlives the reply, is listed, and reports when it ends', { timeout: 30_000 }, async t => {
  const finished = Promise.withResolvers<CommandRun>()
  const f = await run(t, [
    { calls: [[shell.name, { command: `${node} -e "setTimeout(() => console.log('late'), 3500)"`, run_in_background: true, description: 'Wait' }]] },
    { text: 'started' },
  ], { onFinished: finished.resolve })
  await f.agent.whenIdle()
  assert.match(f.results()[0]!, /still running/)
  const [listed] = f.commands.list()
  assert.deepEqual([listed?.description, listed?.targetId, listed?.sessionId], ['Wait', 'bot-1', 's1'])
  assert.equal(f.commands.history('bot-1', 's1')[0]?.running, true)
  assert.deepEqual(f.commands.history('bot-1', 's2'), [])
  assert.deepEqual(f.commands.history('bot-2', 's1'), [])
  const ended = await finished.promise
  assert.match(f.commands.history('bot-1', 's1')[0]!.output, /late/)
  assert.match(ended.text, /late/)
  assert.deepEqual([ended.exitCode, f.commands.list().length], [0, 0])
})

test('a command that passes its timeout holds the reply until it ends', { timeout: 30_000 }, async t => {
  const f = await run(t, [
    { calls: [[shell.name, { command: `${node} -e "setTimeout(() => console.log('built'), 2500)"`, timeout: 1000 }]] },
    { text: 'waiting' },
    { text: 'done' },
  ])
  await f.agent.whenIdle()
  assert.match(f.results()[0]!, /moved to the background/)
  assert.match(words(f.requests[2]!.at(-1)), /\[Command finished\][\s\S]*built[\s\S]*exit code 0/)
})

test('stopping a command also stops what it started, and another conversation cannot reach it', { timeout: 30_000 }, async t => {
  const child = 'setInterval(() => {}, 1000)'
  let pid = 0
  const f = await run(t, [
    { calls: [[shell.name, { command: `${node} parent.js`, run_in_background: true }]] },
    input => {
      const text = words(input.messages.at(-1))
      pid = Number(/pid=(\d+)/.exec(text)?.[1])
      return { calls: [['command_output', { id: /cmd-\w+/.exec(text)![0], stop: true }], ['command_output', { id: 'cmd-missing' }]] }
    },
    { text: 'done' },
  ], { cwd: (() => {
    const cwd = realpathSync.native(testTempDir(t, 'cete-terminal-'))
    writeFileSync(join(cwd, 'parent.js'),
      `const c = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}]); console.log('pid=' + c.pid); setInterval(() => {}, 1000)`)
    return cwd
  })() })
  await f.agent.whenIdle()
  assert.ok(pid > 0)
  const deadline = Date.now() + 5000
  const alive = () => { try { process.kill(pid, 0); return true } catch { return false } }
  while (alive() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(alive(), false)
  const results = f.results()
  assert.match(results.at(-2)!, /\[stopped after/)
  assert.match(results.at(-1)!, /没有找到这条命令/)
  assert.equal(f.commands.find('x', { targetId: 'bot-2', botId: 'bot-2', resumable: true }), undefined)
})

test('a command never sees what belongs to Cete itself', () => {
  const env = commandEnvironment({ PATH: '/bin', CETE_MODEL_ENV_BINDINGS: 'x', DEEPSEEK_API_KEY: 'x', ELECTRON_RUN_AS_NODE: '1', HOME: '/home' })
  assert.deepEqual([env.PATH, env.HOME, env.CETE_MODEL_ENV_BINDINGS, env.DEEPSEEK_API_KEY, env.ELECTRON_RUN_AS_NODE],
    ['/bin', '/home', undefined, undefined, undefined])
})

test('session approvals distinguish command arguments and resources apart from status display switches', () => {
  for (const command of ['git status', 'git status -s', 'git status --short --branch', 'git status -sb']) {
    assert.equal(rememberFor(command), 'git status')
  }
  for (const command of [
    'git status -- src', 'git status --ignored', 'git commit -m "one two"', 'pnpm run test --watch',
    'npm install left-pad', 'npm install other', 'cargo build --release', 'pnpm exec node one.js', 'git push origin feature',
    'git status; rm -rf .', 'git log | sh', 'git log $(whoami)', 'git status\nrm x', 'npm test && curl x', 'git log > file',
    'git push --force', 'git push -f origin main', 'git push origin +main', 'git push --force-with-lease', 'git reset --hard', 'git clean -fdx',
    'git branch -D main', 'git rebase --exec "x" main', 'git config core.pager x', 'git -C .. status',
    'rm -rf build', 'node script.js', 'python -c x', 'npx thing', 'npm run "a b"',
  ]) assert.equal(rememberFor(command), command)
})
