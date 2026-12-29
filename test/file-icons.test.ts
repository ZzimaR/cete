import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { render, target } from '../packages/workbench/scripts/file-icons.mjs'
import * as data from '../packages/workbench/src/components/ui/fileIcons.data.ts'
import { iconOf } from '../packages/workbench/src/components/ui/fileIconName.ts'

test('The icons in the repository match the package they come from', () => {
  assert.equal(readFileSync(target, 'utf8').replaceAll('\r\n', '\n'), render().replaceAll('\r\n', '\n'))
  assert.match(readFileSync(target, 'utf8'), /The MIT License/)
})

test('Every file and folder has an icon', () => {
  for (const name of [...Object.values(data.fileExtensions), ...Object.values(data.fileNames), 'file', 'folder', 'folder-open']) assert.ok(data.iconSvg[name], name)
  for (const name of Object.values(data.folderNames)) assert.ok(data.iconSvg[name] && data.iconSvg[name + '-open'], name)
})

test('A name picks the most specific icon', () => {
  assert.equal(iconOf('src/cart.test.ts'), 'test-ts')
  assert.equal(iconOf('C:\\work\\src\\cart.ts'), 'typescript')
  assert.equal(iconOf('README.md'), 'readme')
  assert.equal(iconOf('notes.v2.MD'), 'markdown')
  assert.equal(iconOf('packages/src', 'open'), 'folder-src-open')
  assert.equal(iconOf('anything', 'closed'), 'folder')
  for (const odd of ['', 'constructor', 'a.constructor', 'toString', '.hidden']) assert.equal(iconOf(odd), 'file')
  assert.equal(iconOf('constructor', 'closed'), 'folder')
})
