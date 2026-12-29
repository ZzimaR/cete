import assert from 'node:assert/strict'
import test from 'node:test'
import { lineView, overwriteText, replaceText } from '../packages/core/src/execution/text-edit.ts'
import { redactSecrets } from '../packages/contracts/src/secret-patterns.ts'

test('an edit written with LF matches a CRLF file and keeps its line endings and byte order mark', () => {
  const source = '\uFEFFone\r\ntwo\r\nthree\r\n'
  assert.equal(lineView(source), 'one\ntwo\nthree\n')
  assert.deepEqual(replaceText(source, 'one\ntwo\n', '1\n2\n2.5\n'), { count: 1, text: '\uFEFF1\r\n2\r\n2.5\r\nthree\r\n' })
  assert.equal(replaceText(source, 'two\r\nthree', 'x').text, '\uFEFFone\r\nx\r\n')
  assert.equal(replaceText(source, '\nthree', '').text, '\uFEFFone\r\ntwo\r\n', 'a match may start or end at a line break')
})

test('lines outside the edit keep mixed endings', () => {
  assert.equal(replaceText('a\nb\r\nc\r\nd\n', 'c', 'C\nC').text, 'a\nb\r\nC\nC\r\nd\n')
  assert.equal(replaceText('a\r\nb\r\nc\nd', 'c', 'C\nC').text, 'a\r\nb\r\nC\r\nC\nd')
})

test('several matches need an explicit replace-all, and replacement text is literal', () => {
  const source = 'x\r\ny\r\nx\r\n'
  assert.deepEqual(replaceText(source, 'x', '$&\n'), { count: 2 })
  assert.deepEqual(replaceText(source, 'x', '$&', true), { count: 2, text: '$&\r\ny\r\n$&\r\n' })
  assert.deepEqual(replaceText(source, 'z', '', true), { count: 0 })
  assert.deepEqual(replaceText(source, '', 'z'), { count: 0 })
  assert.equal(replaceText('aaaa', 'aa', 'b', true).text, 'bb')
})

test('replacing a whole file keeps its form', () => {
  assert.equal(overwriteText('\uFEFFa\r\nb\r\n', 'c\nd\n'), '\uFEFFc\r\nd\r\n')
  assert.equal(overwriteText('a\nb\n', 'c\r\nd\r\n'), 'c\nd\n')
  assert.equal(overwriteText('', 'c\r\nd'), 'c\r\nd')
  assert.equal(overwriteText('\uFEFFa', 'b'), '\uFEFFb')
})

test('redaction keeps every line number', () => {
  const key = ['-----BEGIN RSA PRIVATE KEY-----', 'abc', 'def', '-----END RSA PRIVATE KEY-----'].join('\n')
  const source = `one\n${key}\nAuthorization: Bearer\n  ${'t'.repeat(30)}\nlast`
  const redacted = redactSecrets(source)
  assert.doesNotMatch(redacted, /abc|t{30}/)
  assert.equal(redacted.split('\n').length, source.split('\n').length)
  assert.equal(redacted.split('\n').at(-1), 'last')
})
