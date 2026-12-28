import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appendFileSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { ToolsService, defineTool } from '@deepseek-ai/dsh-tools'
import { ToolExecutionPipeline } from '@deepseek-ai/dsh-tools/pipeline'
import { coordinateFileWrites } from '../packages/core/src/execution/file-writes.ts'
import { afterTest, testTempDir } from './fixtures/cleanup.ts'

const req = createRequire(import.meta.resolve('@deepseek-ai/dsh-tools'))
const { createScope } = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-scope')).href)

test('Native DSH pipeline holds write claims through cancellation, exceptions and overlapping multi-file edits', { timeout: 20000 }, async t => {
  const directory = testTempDir(t, 'cete-native-writes-')
  const root = new Context()
  afterTest(t, () => root.scope?.dispose?.())
  const services = {
    systemPrompt: { tools: () => () => {}, section: () => () => {} },
    workingDirectory: { ensure: async agent => agent.cwd },
    fs: { resolve: async (path, { cwd }) => ({ targetKey: resolve(cwd, path) }) },
  }
  for (const [name, service] of Object.entries(services)) {
    root.provide(name)
    root.set(name, service)
  }
  root.plugin(ToolsService)
  await new Promise(resolve => root.inject(['tools'], () => resolve()))
  const actors = Array.from({ length: 6 }, (_, index) => {
    const agent = { cwd: index === 5 ? join(directory, 'other') : directory }
    const scope = createScope(root, agent)
    afterTest(t, () => scope.dispose())
    coordinateFileWrites(scope.ctx, directory, '/wrong/fallback')
    return agent
  })
  const journal = join(directory, 'executions')
  const bodies = new Map()
  const definitions = new Map(['write', 'edit', 'apply_patch', 'str_replace_editor', 'cete_attachment_download', 'read'].map(name => [name, defineTool({
    name, description: 'Record an admitted tool body', parameters: {},
    output: { schema: { type: 'string' }, render: () => [{ type: 'text', text: 'ok' }] },
    async execute(args, exec) {
      appendFileSync(journal, exec.callId + '\n')
      await bodies.get(exec.callId)?.()
      return 'ok'
    },
  })]))
  const pipeline = new ToolExecutionPipeline(root, { get: name => definitions.get(name) })
  let sequence = 0
  async function invoke(index, name, args, body, signal = new AbortController().signal) {
    const callId = 'call-' + ++sequence
    bodies.set(callId, body)
    const prepared = await pipeline.prepare({ name, arguments: args, agent: actors[index], signal, callId })
    const outcome = prepared.kind === 'dispatch' ? await pipeline.dispatch(prepared.exec) : prepared
    return pipeline.complete(prepared.exec, outcome)
  }
  const blocked = result => {
    assert.equal(result.isError, true)
    assert.match(JSON.stringify(result), /FS_CONFLICT/)
  }
  const ok = result => assert.equal(result.isError, false, JSON.stringify(result))
  for (let round = 0; round < 16; round++) {
    const entered = Promise.withResolvers()
    const drain = Promise.withResolvers()
    const cancel = new AbortController()
    const target = 'manifest-' + round
    const edit = invoke(0, 'edit', { file_path: target }, () => {
      entered.resolve()
      return drain.promise
    }, cancel.signal)
    await Promise.race([entered.promise, edit.then(result => assert.fail(JSON.stringify(result)))])
    cancel.abort()
    try {
      const results = await Promise.all([
        invoke(1, 'apply_patch', { input: '*** Begin Patch\n*** Update File: free\n*** Move to: ' + target + '\n@@\n-a\n+b\n*** End Patch' }),
        invoke(2, 'write', { file_path: './x/../' + target }),
        invoke(3, 'cete_attachment_download', { saveTo: `  ${join(directory, target)}  ` }),
        invoke(4, 'str_replace_editor', { command: 'insert', path: target }),
        invoke(5, 'write', { file_path: target }),
        invoke(1, 'read', { file_path: target }),
      ])
      results.slice(0, 4).forEach(blocked)
      results.slice(4).forEach(ok)
      ok(await invoke(3, 'write', { file_path: 'free' }))
    } finally { drain.resolve() }
    assert.equal((await edit).isError, true)
    const failed = await invoke(3, 'write', { file_path: target }, () => { throw new Error('disk full') })
    assert.match(JSON.stringify(failed), /disk full/)
    ok(await invoke(4, 'edit', { file_path: target }))
  }
  assert.equal(readFileSync(journal, 'utf8').trim().split('\n').length, 16 * 6)
})
