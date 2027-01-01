/** Keep test builds separate when another copy is open, including on Windows. */
export function packageOutput(env = process.env) {
  if (env.CETE_TEST_PACKAGE !== '1') return 'out'
  const slot = env.CETE_TEST_SLOT
  if (!slot) return 'out/test'
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(slot)) throw new Error('Invalid CETE_TEST_SLOT')
  return 'out/test-' + slot
}
