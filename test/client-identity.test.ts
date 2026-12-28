import assert from 'node:assert/strict'
import test from 'node:test'
import { createDshIdentity, type AccountContext } from '../packages/dsh-plugin/src/dshIdentity.ts'

function harness() {
  const bridge = createDshIdentity(() => 'zh')
  let state = { view: { status: 'signed-out' }, failed: false }
  const requests: Array<(value: { ok: boolean; value?: { status: string; value: Record<string, string> } }) => void> = []
  const events = new Map<string, Parameters<NonNullable<AccountContext['on']>>[1]>()
  let dispose = () => {}
  bridge.bind({
    accountUi: { getSnapshot: () => state, clientMetadata: locale => ({ locale }) },
    remote: { account: {
      getProfile(metadata) {
        assert.deepEqual(metadata, { locale: 'zh' })
        return new Promise(resolve => requests.push(resolve))
      },
    } },
    on(event, handler) { events.set(event, handler) },
    effect(start) { dispose = start() },
  })
  return {
    bridge, requests, dispose,
    update(status = 'credential-stored', reset = true, failed = false) {
      state = { view: { status }, failed }
      events.get('account-ui/change')!(state, reset)
    },
    refresh() { events.get('account-ui/refresh')!() },
    async resolve(index: number, profile: Record<string, string>) {
      requests[index]!({ ok: true, value: { status: 'ready', value: profile } })
      await Promise.resolve()
    },
  }
}

test('Viewer requests only the signed-in profile and exposes display fields only', async () => {
  const h = harness()
  const detach = h.bridge.subscribe(() => {})
  assert.equal(h.requests.length, 0)
  h.update()
  h.update('credential-stored', false)
  assert.equal(h.requests.length, 1)
  await h.resolve(0, { name: '  Lin ', avatarUrl: 'https://example.org/lin.png', contact: 'private', id: 'private' })
  assert.deepEqual(h.bridge.getSnapshot(), { name: 'Lin', avatarUrl: 'https://example.org/lin.png', source: 'DeepSeek' })
  h.refresh()
  await h.resolve(1, { name: 'Lin', avatarUrl: 'http://example.org/insecure.jpg' })
  assert.equal(h.bridge.getSnapshot()?.avatarUrl, undefined)
  assert.equal(h.bridge.getSnapshot()?.name, 'Lin')
  h.update('signed-out')
  assert.equal(h.bridge.getSnapshot(), undefined)
  detach()
})

test('Late account results cannot survive a credential change, connection loss or disposal', async () => {
  const h = harness()
  h.update()
  assert.equal(h.requests.length, 0)
  const detach = h.bridge.subscribe(() => {})
  h.update()
  await h.resolve(1, { name: 'New' })
  await h.resolve(0, { name: 'Old' })
  assert.equal(h.bridge.getSnapshot()?.name, 'New')
  h.update('credential-stored', true, true)
  assert.equal(h.bridge.getSnapshot(), undefined)
  h.update()
  h.update('signed-out')
  await h.resolve(2, { name: 'Old' })
  assert.equal(h.bridge.getSnapshot(), undefined)
  h.update()
  h.dispose()
  await h.resolve(3, { name: 'Disconnected' })
  assert.equal(h.bridge.getSnapshot(), undefined)
  detach()
})

test('Missing account services, denied requests and unmounted workbenches have no host identity', async () => {
  const h = harness()
  h.bridge.bind({})
  const detach = h.bridge.subscribe(() => {})
  h.update()
  h.requests[0]!({ ok: false })
  await Promise.resolve()
  assert.equal(h.bridge.getSnapshot(), undefined)
  h.refresh()
  detach()
  await h.resolve(1, { name: 'Hidden' })
  assert.equal(h.bridge.getSnapshot(), undefined)
})
