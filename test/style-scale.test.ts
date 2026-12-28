import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = join(import.meta.dirname, '../src/client')
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file))
const read = (file: string) => readFileSync(join(root, file), 'utf8')

test('Text and corners use one short scale', () => {
  const sizes = new Set(['11px', '12px', '13px', '14px', '16px', '24px'])
  const radii = new Set(['0', '6px', '10px', '16px', '999px', '50%', 'inherit'])
  // The user picks the reading size, and message text scales from it.
  const reading = /^(?:inherit|0|[\d.]+em|max\(.+\)|var\(.+\))$/
  const off: string[] = []
  for (const file of files) {
    const text = read(file)
    for (const [, value] of text.matchAll(/font-size:\s*([^;}"'`]+)/g)) {
      const size = value!.replace('!important', '').trim()
      if (!sizes.has(size) && !reading.test(size)) off.push(`${file} font-size ${value}`)
    }
    for (const [, value] of text.matchAll(/border(?:-\w+)*-radius:\s*([^;}"'`]+)/g)) {
      if (!value!.replace('!important', '').trim().split(/\s+/).every(part => radii.has(part))) off.push(`${file} border-radius ${value}`)
    }
    for (const [, value] of text.matchAll(/\bfontSize:\s*([\d.]+)/g)) if (!sizes.has(value + 'px')) off.push(`${file} fontSize ${value}`)
  }
  assert.deepEqual(off, [])
})

test('Transitions and one-off animations share the motion tokens', () => {
  const off: string[] = []
  for (const file of files.filter(file => file.startsWith('styles'))) {
    // Loops keep their own rhythm. The flash that marks a found message has to last long enough to be seen.
    for (const [rule] of read(file).matchAll(/(?<![\w-])(?:transition|animation)\s*:[^;}]*/g)) {
      if (!/infinite|cete-msg-flash/.test(rule) && /[\d.]+m?s\b/.test(rule)) off.push(`${file} ${rule}`)
    }
  }
  assert.deepEqual(off, [])
})

test('Every dialog dims the workbench the same way', () => {
  for (const file of files) assert.doesNotMatch(read(file), /::backdrop[^}]*blur/, file)
})

test('Every style sheet closes what it opens', () => {
  for (const file of files.filter(file => file.startsWith('styles'))) {
    const css = read(file)
    assert.equal(css.split('{').length, css.split('}').length, file)
  }
})

test('Scrollbars share one look', () => {
  // The system draws arrows and a wider bar as soon as either property is set. `none` hides the bar of a tab row.
  const own = files.filter(file => /scrollbar-color|scrollbar-width: thin/.test(read(file).replace(/\/\*[\s\S]*?\*\//g, ''))).map(file => file.replaceAll('\\', '/'))
  // Touch screens and high contrast keep the system's bar in the sidebar.
  assert.deepEqual(own, ['styles/sessions.ts'])
})
