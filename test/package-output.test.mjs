import assert from 'node:assert/strict'
import test from 'node:test'
import { packageOutput } from '../apps/desktop/package-output.mjs'

test('Only test builds can select an isolated output directory', () => {
  assert.equal(packageOutput({ CETE_TEST_SLOT: 'preview' }), 'out')
  const testPackage = { CETE_TEST_PACKAGE: '1' }
  assert.equal(packageOutput(testPackage), 'out/test')
  assert.equal(packageOutput({ ...testPackage, CETE_TEST_SLOT: 'preview-2' }), 'out/test-preview-2')
  for (const slot of ['..', '../out', 'a/b', 'a\\b', 'a:b', 'x'.repeat(33)])
    assert.throws(() => packageOutput({ ...testPackage, CETE_TEST_SLOT: slot }), /Invalid CETE_TEST_SLOT/)
})
