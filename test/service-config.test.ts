import assert from 'node:assert/strict'
import test from 'node:test'
import { readServiceConfig } from '../packages/workbench/src/features/settings/serviceConfig.ts'

test('Published configurations fill the form, and gaps for keys stay empty', () => {
  const [github, remote] = readServiceConfig(JSON.stringify({ mcpServers: {
    'GitHub Tools': { command: 'npx', args: ['-y', 'server-github'], env: { GITHUB_TOKEN: '<YOUR_TOKEN>', HOST: 'github.example' } },
    docs: { type: 'http', url: 'https://example.org/mcp', headers: { authorization: 'Bearer abc' } },
  } }))
  assert.deepEqual(github, { name: 'GitHub Tools', values: { GITHUB_TOKEN: '', HOST: 'github.example' },
    draft: { id: 'github_tools', command: 'npx', args: ['-y', 'server-github'], env: ['GITHUB_TOKEN', 'HOST'] } })
  assert.deepEqual([remote!.key, remote!.draft], ['abc', { id: 'docs', url: 'https://example.org/mcp' }])
  assert.equal(readServiceConfig('"time": { "command": "uvx", "args": ["mcp-server-time"] },')[0]!.draft.id, 'time')
  assert.equal(readServiceConfig('```json\n{"command":"uvx"}\n```').length, 1)
  assert.deepEqual([readServiceConfig('npx -y demo'), readServiceConfig('[1]'), readServiceConfig('')], [[], [], []])
})
