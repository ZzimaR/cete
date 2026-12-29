import assert from 'node:assert/strict'
import test from 'node:test'
import { previewUrl } from '../packages/workbench/src/components/markdown/previewUrl.ts'


test('preview accepts explicit HTTP and HTTPS pages and preserves query and fragment', () => {
  assert.equal(previewUrl(' HTTPS://Docs.Example/a?q=1#part ')?.href, 'https://docs.example/a?q=1#part')
  assert.equal(previewUrl('http://localhost:8080')?.href, 'http://localhost:8080/')
})

test('preview rejects relative paths, credentials, malformed URLs and other protocols', () => {
  for (const input of [
    '/settings', '//docs.example/', 'https://user@example.com',
    'https://user:password@docs.example/', 'https://docs.example\\path', 'https://doc\ns.example',
    'data:text/html,hello', 'javascript:void(0)', 'file:///etc/hosts', 'https://', 'https://[bad]',
  ]) assert.equal(previewUrl(input), undefined, input)
})
