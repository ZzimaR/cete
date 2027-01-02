import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { rgPath } from '@vscode/ripgrep'
// @ts-expect-error A build script without types.
import { collectLicenses } from '../licenses.mjs'

const ripgrep = join(dirname(rgPath), '..')

test('every bundled package brings its license text', () => {
  const react = createRequire(import.meta.url).resolve('react').replaceAll('\\', '/')
  const text = collectLicenses([{ inputs: { [react]: {}, 'src/main/main.ts': {} } }], ripgrep) as string
  assert.match(text, /^Cete\nCopyright \(c\) 2026 ZzimaR\n/)
  assert.match(text, /Apache License\s+Version 2\.0/)
  for (const name of ['react 19', 'ripgrep', 'material-icon-theme', 'Lucide', 'Langium']) assert.ok(text.includes('\n' + name), name)
  assert.match(text, /Copyright \(c\) Meta Platforms/)
  assert.doesNotMatch(text, /\r/)
})

test('a package without a license text stops the build', () => {
  const root = mkdtempSync(join(tmpdir(), 'cete-licenses-'))
  try {
    const folder = join(root, 'node_modules/unlicensed')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'package.json'), '{"name":"unlicensed","version":"1.0.0"}')
    const input = join(folder, 'index.js').replaceAll('\\', '/')
    assert.throws(() => collectLicenses([{ inputs: { [input]: {} } }], ripgrep), /No license text for unlicensed/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
