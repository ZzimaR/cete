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

test('Every dialog dims the workbench the same way', () => {
  for (const file of files) assert.doesNotMatch(read(file), /::backdrop[^}]*blur/, file)
})
