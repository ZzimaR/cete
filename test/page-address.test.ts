import assert from 'node:assert/strict'
import test from 'node:test'
import { pageAddress, webAddress } from '../packages/contracts/src/desktop.ts'

test('Typed addresses open directly, and other words are searched for', () => {
  for (const [typed, address] of [
    ['localhost:3000', 'http://localhost:3000/'], ['127.0.0.1:8080/a?b=1', 'http://127.0.0.1:8080/a?b=1'], ['[::1]:5173', 'http://[::1]:5173/'],
    [' example.com ', 'https://example.com/'], ['例子.中国/页', new URL('https://例子.中国/页').href], ['http://example.com', 'http://example.com/'],
  ] as const) assert.equal(pageAddress(typed), address)
  assert.match(pageAddress('node: how to test')!, /^https:\/\/www\.bing\.com\/search\?q=node%3A/)
  assert.equal(pageAddress('  '), undefined)
})

test('Local paths and addresses of other programs never leave this computer', () => {
  for (const typed of ['file:///C:/Users/me/plan.md', 'C:\\Users\\me\\plan.md', 'd:/work', '\\\\server\\share', '/home/me/plan.md', '~/plan.md', '../plan.md',
    'javascript:alert(1)', 'data:text/html,hi', 'chrome://settings', 'about:blank', 'vscode://file/a', 'cete://app/'])
    assert.equal(pageAddress(typed), undefined, typed)
  for (const url of ['file:///C:/', 'cete://app/', 'javascript:alert(1)', 'about:blank', '']) assert.equal(webAddress(url), false, url)
})
