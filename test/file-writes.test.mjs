import assert from 'node:assert/strict'
import { appendFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { coordinateFileWrites } from '../packages/core/src/execution/file-writes.ts'
import { executeTool } from '../packages/core/src/runtime/tool-execution.ts'
import { createToolRegistry } from '../packages/core/src/tools/registry.ts'
import { testTempDir } from './fixtures/cleanup.ts'

test('Write claims hold through cancellation and errors, and other files stay writable', { timeout: 20000 }, async t => {
  const directory = testTempDir(t, 'cete-writes-')
  const journal = join(directory, 'executions')
  const bodies = new Map()
  const registry = createToolRegistry(() => true)
  for (const name of ['write', 'edit', 'read']) {
    registry.register({
      name, description: 'Record an admitted tool body', parameters: { type: 'object' },
      async execute(_args, exec) {
        appendFileSync(journal, exec.callId + '\n')
        await bodies.get(exec.callId)?.()
        return 'ok'
      },
    })
  }
  // The last one works in another folder.
  const actors = Array.from({ length: 6 }, (_, index) => {
    const cwd = index === 5 ? join(directory, 'other') : directory
    const rules = []
    const fs = { resolve: path => ({ targetKey: resolve(cwd, path), displayPath: resolve(cwd, path) }) }
    coordinateFileWrites({ on: (_event, rule) => { rules.push(rule) }, get: name => name === 'fs' ? fs : undefined }, directory, cwd)
    return rules
  })
  let sequence = 0
  async function invoke(index, name, args, body, signal = new AbortController().signal) {
    const id = 'call-' + ++sequence
    bodies.set(id, body)
    const { tool, assertAuthorized } = registry.snapshot().resolve(name)
    return executeTool(tool, { type: 'tool-call', id, name, arguments: JSON.stringify(args) }, 'session-' + index, signal, actors[index], assertAuthorized)
  }
  for (let round = 0; round < 16; round++) {
    const entered = Promise.withResolvers()
    const drain = Promise.withResolvers()
    const cancel = new AbortController()
    const target = 'manifest-' + round
    const edit = invoke(0, 'edit', { file_path: target }, () => {
      entered.resolve()
      return drain.promise
    }, cancel.signal)
    edit.catch(() => {})
    await Promise.race([entered.promise, edit.then(result => assert.fail(result))])
    cancel.abort()
    try {
      for (const [index, name, path] of [[1, 'edit', target], [2, 'write', './x/../' + target], [3, 'write', join(directory, target)]]) {
        await assert.rejects(invoke(index, name, { file_path: path }), { code: 'FS_CONFLICT' })
      }
      await Promise.all([
        invoke(5, 'write', { file_path: target }),
        invoke(1, 'read', { file_path: target }),
        invoke(3, 'write', { file_path: 'free' }),
      ])
    } finally { drain.resolve() }
    await assert.rejects(edit, { name: 'AbortError' })
    await assert.rejects(invoke(3, 'write', { file_path: target }, () => { throw new Error('disk full') }), /disk full/)
    assert.equal(await invoke(4, 'edit', { file_path: target }), 'ok')
  }
  assert.equal(readFileSync(journal, 'utf8').trim().split('\n').length, 16 * 6)
})
