import { rgPath } from '@vscode/ripgrep'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { testTempDir } from '../../../test/fixtures/cleanup.ts'
import { workspaceTools } from '../src/runtime/files.ts'
import { searchTools } from '../src/runtime/search.ts'
import { workspaceScope } from '../src/runtime/workspace.ts'

const secret = 'sk-' + 'q7'.repeat(12)

function project(t: TestContext, files: Record<string, string | Buffer> = {}) {
  const dir = realpathSync.native(testTempDir(t, 'cete-files-'))
  const [root, docs] = [join(dir, 'app'), join(dir, 'docs')]
  mkdirSync(root)
  mkdirSync(docs)
  const put = (name: string, content: string | Buffer) => {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  for (const [name, content] of Object.entries(files)) put(name, content)
  const scope = workspaceScope(root, undefined, { extraCwds: [docs], writeCwds: [root] })
  const previews: string[] = []
  const tools = [...workspaceTools(scope, async request => { previews.push(request.detail); return true }, () => true),
    ...searchTools(scope, rgPath)]
  const run = async (name: string, args: Record<string, unknown>, signal = new AbortController().signal) =>
    String(await tools.find(tool => tool.name === name)!.execute(args, { name, callId: 'one', arguments: args, signal, agent: { id: 'test' } }))
  return { root, docs, put, run, previews, text: (name: string) => readFileSync(join(root, name), 'utf8') }
}

test('read numbers lines, pages long files and says what is left', async t => {
  const { run } = project(t, {
    'app/long.txt': Array.from({ length: 4500 }, (_, i) => 'row ' + (i + 1)).join('\r\n') + '\r\n',
    'app/wide.txt': 'x'.repeat(6000) + '\nshort',
    'app/dense.txt': Array.from({ length: 100 }, () => 'y'.repeat(1500)).join('\n'),
    'app/empty.txt': '',
  })
  const first = (await run('read', { file_path: 'long.txt' })).split('\n')
  assert.equal(first[0], '1\trow 1')
  assert.equal(first.at(-1), '[Lines 1-2000 of 4500. Continue with offset=2001.]')
  assert.equal(await run('read', { file_path: 'long.txt', offset: 4499 }), '4499\trow 4499\n4500\trow 4500')
  assert.equal(await run('read', { file_path: 'long.txt', offset: 10, limit: 1 }),
    '10\trow 10\n[Lines 10-10 of 4500. Continue with offset=11.]')
  await assert.rejects(run('read', { file_path: 'long.txt', offset: 4501 }), /only 4500 lines/)

  assert.match(await run('read', { file_path: 'wide.txt' }), /^1\tx{2000} \[cut, 6000 characters\. Read this line alone with limit=1\]\n2\tshort$/)
  assert.match(await run('read', { file_path: 'wide.txt', limit: 1 }), /^1\tx{6000}\n/)
  // The runtime cuts results at 60,000 characters. The closing note must survive that.
  const dense = await run('read', { file_path: 'dense.txt' })
  assert.ok(dense.length < 55_000)
  assert.match(dense, /\[Lines 1-33 of 100\. Continue with offset=34\.\]$/)
  assert.equal(await run('read', { file_path: 'empty.txt' }), '1\t')
})

test('read explains unsupported files', async t => {
  const { run } = project(t, { 'app/gbk.txt': Buffer.from([0xc4, 0xe3, 0xba, 0xc3]), 'app/data.bin': Buffer.from([1, 0, 2]), 'app/dir/a': '' })
  await assert.rejects(run('read', { file_path: 'gbk.txt' }), /not UTF-8 text/)
  await assert.rejects(run('read', { file_path: 'data.bin' }), /Binary files/)
  await assert.rejects(run('read', { file_path: 'dir' }), /not a file/)
})

test('edit and write keep the line endings and byte order mark of a Windows file', async t => {
  const { run, text, previews } = project(t, { 'app/a.cs': '\uFEFFone\r\ntwo\r\nthree\r\n' })
  await run('edit', { file_path: 'a.cs', old_string: 'one\ntwo', new_string: 'one\n1.5\ntwo' })
  assert.equal(text('a.cs'), '\uFEFFone\r\n1.5\r\ntwo\r\nthree\r\n')
  assert.match(previews[0]!, /\+ 1\.5$/)
  assert.doesNotMatch(previews[0]!, /\\u000d/)
  await run('write', { file_path: 'a.cs', content: 'new\nfile\n' })
  assert.equal(text('a.cs'), '\uFEFFnew\r\nfile\r\n')
  assert.equal(await run('write', { file_path: 'a.cs', content: 'new\nfile\n' }), 'No changes')
})

test('edit says whether text is missing or repeated and can replace every match', async t => {
  const { run, text } = project(t, { 'app/a.ts': 'x\ny\nx\n' })
  const edit = (args: object) => run('edit', { file_path: 'a.ts', ...args })
  await assert.rejects(edit({ old_string: 'x', new_string: 'z' }), /appears 2 times/)
  await assert.rejects(edit({ old_string: 'none', new_string: 'z' }), /original text was not found/)
  await assert.rejects(run('edit', { file_path: 'b.ts', old_string: 'x', new_string: 'z' }), /file does not exist/)
  await edit({ old_string: 'x', new_string: 'z', replace_all: true })
  assert.equal(text('a.ts'), 'z\ny\nz\n')
})

test('a redacted secret can never replace the real one', async t => {
  const config = `apiKey: ${secret}\nport: 80\n`
  const { run, text } = project(t, { 'app/config.yml': config })
  const read = await run('read', { file_path: 'config.yml' })
  assert.match(read, /1\tapiKey: \[REDACTED_API_KEY\]\n2\tport: 80/)
  await assert.rejects(run('write', { file_path: 'config.yml', content: 'apiKey: [REDACTED_API_KEY]\nport: 81\n' }), /redacted secret/)
  await assert.rejects(run('edit', { file_path: 'config.yml', old_string: 'apiKey: [REDACTED_API_KEY]', new_string: 'x' }), /redacted secret/)
  await assert.rejects(run('edit', { file_path: 'config.yml', old_string: 'port: 80', new_string: 'port: 80\nold: [REDACTED]' }), /redacted secret/)
  assert.equal(text('config.yml'), config)
  await run('edit', { file_path: 'config.yml', old_string: 'port: 80', new_string: 'port: 81' })
  assert.equal(text('config.yml'), config.replace('80', '81'))
})

test('list says how many entries it left out', async t => {
  const { run, put } = project(t)
  for (let i = 0; i < 305; i++) put(`app/f${i}`, '')
  assert.match(await run('list', { path: '.' }), /\n\[5 more entries\./)
})

const tree = {
  'app/.gitignore': 'node_modules/\n*.log\n!keep.log\n', 'app/.github/ci.yml': 'needle', 'app/.git/config': 'needle',
  'app/src/a.ts': 'const needle = 1\r\nother\r\nneedle()\r\n', 'app/src/deep/b.tsx': 'Needle', 'app/src/[id].ts': 'nothing',
  'app/node_modules/x/index.ts': 'needle', 'app/debug.log': 'needle', 'app/.env': 'needle', 'app/server.pem': 'needle',
  'docs/guide.md': 'needle in docs',
}

test('glob matches paths, follows .gitignore and hides protected files', async t => {
  const { run, docs } = project(t, tree)
  const glob = async (pattern: string, path?: string) => (await run('glob', { pattern, ...(path ? { path } : {}) })).split('\n')
  assert.deepEqual(await glob('*.ts'), ['src/[id].ts', 'src/a.ts'])
  assert.deepEqual(await glob('**/*.{ts,tsx}'), ['src/[id].ts', 'src/a.ts', 'src/deep/b.tsx'])
  assert.deepEqual(await glob('src/*.ts?'), ['No files found'])
  assert.deepEqual(await glob('SRC/**'), ['src/[id].ts', 'src/a.ts', 'src/deep/b.tsx'])
  assert.deepEqual(await glob('[!a].ts', 'src'), ['No files found'])
  assert.deepEqual(await glob('[a-c].ts*'), ['src/a.ts', 'src/deep/b.tsx'])
  assert.deepEqual(await glob('*'), ['.github/ci.yml', '.gitignore', 'src/[id].ts', 'src/a.ts', 'src/deep/b.tsx'])
  assert.deepEqual(await glob('*.md', docs), [join(docs, 'guide.md').replaceAll('\\', '/')])
  await assert.rejects(glob('../*'), /pattern must be relative/)
  await assert.rejects(glob('*', '../docs'))
  await assert.rejects(glob('*', 'src/a.ts'), /path must be a folder/)
  await assert.rejects(glob('{a'), /Invalid search/)
})

test('grep searches the project with a regular expression', async t => {
  const { run, docs } = project(t, tree)
  assert.equal(await run('grep', { pattern: 'needle' }),
    '.github/ci.yml\n1: needle\n\nsrc/a.ts\n1: const needle = 1\n3: needle()')
  assert.equal(await run('grep', { pattern: '^needle\\(\\)$' }), 'src/a.ts\n3: needle()')
  assert.equal(await run('grep', { pattern: '(?i)needle', include: '*.{tsx,md}' }), 'src/deep/b.tsx\n1: Needle')
  assert.equal(await run('grep', { pattern: 'needle', path: 'src/a.ts' }), 'src/a.ts\n1: const needle = 1\n3: needle()')
  assert.match(await run('grep', { pattern: 'needle', path: 'node_modules/x' }), /x\/index\.ts/, 'an ignored folder can be named')
  assert.match(await run('grep', { pattern: 'needle', path: docs }), /guide\.md\n1: needle in docs/)
  assert.equal(await run('grep', { pattern: '--files' }), 'No matches found')
  await assert.rejects(run('grep', { pattern: '(' }), /Invalid search/)
  await assert.rejects(run('grep', { pattern: 'needle', path: '.git' }), /Protected paths/)
  await assert.rejects(run('grep', { pattern: 'needle', include: 'src/*.ts' }), /include matches file names only/)
  await assert.rejects(run('grep', { pattern: 'needle' }, AbortSignal.abort()), { name: 'AbortError' })
})

test('grep cannot reveal a secret by matching parts of it', async t => {
  const { run } = project(t, { 'app/config.yml': `name: demo\napiKey: ${secret}\nport: 80\n` })
  assert.equal(await run('grep', { pattern: secret.slice(0, 8) }), 'No matches found')
  assert.equal(await run('grep', { pattern: 'apiKey: sk-q' }), 'No matches found')
  assert.equal(await run('grep', { pattern: 'apiKey|port' }), 'config.yml\n2: apiKey: [REDACTED_API_KEY]\n3: port: 80')
})

test('grep reports limits and unreadable matches', async t => {
  const { run } = project(t, {
    'app/a.txt': 'hit\n'.repeat(80), 'app/b.txt': 'hit\n'.repeat(80), 'app/gbk.txt': Buffer.from([0x68, 0x69, 0x74, 0x21, 0xc4, 0xe3]),
  })
  const many = await run('grep', { pattern: 'hit' })
  assert.match(many, /b\.txt\n1: hit/)
  assert.match(many, /\n20: hit\n\n\[Stopped at 100 matches\./)
  assert.equal(await run('grep', { pattern: 'hit!' }), '[Skipped 1 matching files that are not UTF-8 text.]')
})

test('a missing ripgrep binary fails instead of waiting', async t => {
  const { root } = project(t)
  const [, grep] = searchTools(workspaceScope(root), join(root, 'missing.exe'))
  await assert.rejects(grep!.execute({ pattern: 'x' },
    { name: 'grep', callId: 'one', arguments: {}, signal: new AbortController().signal, agent: { id: 'test' } }), /ENOENT/)
})
