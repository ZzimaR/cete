import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { clampOffset, cropArea } from '../packages/workbench/src/components/avatars/crop.ts'
import { AvatarPhotos, MAX_PHOTO_BYTES } from '../packages/core/src/avatars.ts'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/dsh-plugin/lib/index.js'
import { testTempDir, trackDisposable } from './fixtures/cleanup.ts'

const png = (seed: number) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(24, seed)])

test('avatar photos are named by content, checked by their bytes and limited in size', t => {
  const dir = testTempDir(t, 'cete-photo-')
  const photos = new AvatarPhotos(dir)
  const id = photos.save(png(1))!
  assert.match(id, /^photo-[a-f0-9]{24}$/)
  assert.equal(photos.save(png(1)), id)
  assert.equal(photos.read(id)?.type, 'image/png')
  assert.equal(photos.save(Buffer.from('<svg onload="alert(1)"></svg>')), undefined)
  assert.equal(photos.save(Buffer.concat([png(1), Buffer.alloc(MAX_PHOTO_BYTES)])), undefined)
  assert.equal(photos.read('../bots.json'), undefined)
  assert.equal(photos.read('photo-' + '0'.repeat(24)), undefined)
  const other = photos.save(png(2))!
  photos.prune(new Set([other, 'blue-whale']))
  assert.deepEqual(readdirSync(join(dir, 'avatars')), [other])
})

test('an uploaded photo belongs to its agent, is served, and goes away when replaced or deleted', async t => {
  const dir = testTempDir(t, 'cete-photo-')
  const store = new CeteStore(dir)
  const runtime = trackDisposable(t, new CeteRuntime({ logger: () => ({ info() {}, warn() {}, error() {} }), effect() {}, on() {} } as never, store, { backgroundModelMode: 'off' }))
  const route = createCeteFetchRoutes(runtime).find((r: { path: string }) => r.path === '/api/cete/avatar')!
  const get = (id: string) => route.fetch(new Request('http://localhost/api/cete/avatar?id=' + encodeURIComponent(id)))

  const agent = store.saveBot({ kind: 'bot', name: 'Ana', avatarPhoto: png(1).toString('base64') })
  const room = store.saveBot({ kind: 'room', name: 'Team', memberIds: [agent.id], avatarPhoto: png(2).toString('base64') })
  const first = agent.avatarPreset!
  const served = await get(first)
  assert.equal(served.status, 200)
  assert.equal(served.headers.get('content-type'), 'image/png')
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), png(1))
  assert.equal((await get('../bots.json')).status, 404)

  // An ordinary edit keeps it. A bad file changes nothing.
  assert.equal(store.saveBot({ id: agent.id, kind: 'bot', name: 'Ana Lee' }).avatarPreset, first)
  assert.throws(() => store.saveBot({ id: agent.id, kind: 'bot', name: 'Ana Lee', avatarPhoto: Buffer.from('not a picture at all').toString('base64') }))
  assert.equal((await get(first)).status, 200)

  store.saveBot({ id: agent.id, kind: 'bot', name: 'Ana Lee', avatarPreset: 'orca' })
  assert.equal((await get(first)).status, 404)
  assert.equal((await get(room.avatarPreset!)).status, 200)
  store.deleteBot(room.id)
  assert.equal(existsSync(join(dir, 'avatars', room.avatarPreset!)), false)
})

test('cropping keeps the frame inside the photo', () => {
  const wide = { width: 1200, height: 800 }
  assert.deepEqual(cropArea({ x: 0, y: 0 }, wide, 1, 240), { x: 200, y: 0, side: 800 })
  const edge = clampOffset({ x: 9999, y: 9999 }, wide, 1, 240)
  assert.deepEqual(edge, { x: 60, y: 0 })
  assert.equal(cropArea(edge, wide, 1, 240).x, 0)
  const corner = cropArea(clampOffset({ x: -9999, y: -9999 }, wide, 2, 240), wide, 2, 240)
  assert.deepEqual(corner, { x: 800, y: 400, side: 400 })
})
