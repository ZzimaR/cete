import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { reference, schema } from './study.mjs'

export function check(data, queries) {
  const run = spawnSync('python3', ['-I', fileURLToPath(new URL('./query.py', import.meta.url))], {
    input: JSON.stringify([data, schema, queries]), env: { PATH: process.env.PATH },
    timeout: 8000, maxBuffer: 8_000_000, encoding: 'utf8',
  })
  if (run.error?.code === 'ENOENT') throw new Error('Python 3 required')
  if (run.status !== 0) return { error: 'Invalid output or execution limit' }
  const actual = JSON.parse(run.stdout)
  if (actual.error) return actual
  const expected = reference(data)
  const counts = {}
  for (const name of Object.keys(queries)) {
    const encode = rows => rows.map(row => JSON.stringify(row)).sort()
    const a = encode(actual[name]), b = encode(expected[name])
    const i = b.findIndex((v, index) => a[index] !== v)
    if (i !== -1 || a.length !== b.length) {
      const j = i < 0 ? b.length : i
      return { error: name + ' mismatch', actual: a[j], expected: b[j], sizes: [a.length, b.length] }
    }
    counts[name] = a.length
  }
  return { counts, report: actual.report }
}
