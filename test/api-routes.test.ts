import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { legacySessionId } from '../packages/contracts/src/sessions/catalog.ts'
import { cetePaths } from '../packages/contracts/src/route.ts'
import type { CeteRuntime } from '../packages/core/src/engine.ts'
import { createCeteFetchRoutes } from '../packages/core/src/routes.ts'
import { CeteStore } from '../packages/core/src/store.ts'
import { ceteApi } from '../packages/workbench/src/api/index.ts'
import { testTempDir } from './fixtures/cleanup.ts'

function connectClient(t: TestContext, runtime: CeteRuntime) {
  const routes = createCeteFetchRoutes(runtime)
  const request = async (path: string, init?: RequestInit) => {
    const req = new Request(new URL(path, 'http://cete.invalid'), init)
    const handler = routes.find(route => route.path === new URL(req.url).pathname
      && route.methods.some(method => method === req.method))
    assert.ok(handler, `No route for ${req.method} ${req.url}`)
    return handler.fetch(req)
  }
  t.mock.method(globalThis, 'fetch', request)
  return { routes, request }
}

test('Shared bot and skill requests reach registered routes and preserve the credential boundary', async t => {
  const store = new CeteStore(testTempDir(t, 'cete-api-'), { seedDefaults: false })
  const runtime = { getStore: () => store } as CeteRuntime
  const { routes, request } = connectClient(t, runtime)
  const paths = routes.map(route => route.path)
  assert.deepEqual(paths.toSorted(), Object.values(cetePaths).toSorted())
  assert.equal(new Set(paths).size, paths.length)

  const bot = await ceteApi.saveBot({ name: 'Reviewer', modelConfig: {
    source: 'custom', baseUrl: 'https://models.example.invalid/v1', apiKey: 'test-key',
  } })
  assert.equal(store.requireBot(bot.id).modelConfig.apiKey, 'test-key')
  assert.equal('apiKey' in bot.modelConfig, false)
  assert.equal(bot.modelConfig.hasApiKey, true)
  assert.deepEqual((await ceteApi.listBots()).map(item => item.modelConfig), [bot.modelConfig])

  const skill = await ceteApi.saveSkill({ name: 'Source check', instructions: 'Verify all references.' })
  assert.equal((await ceteApi.listSkills())[0]?.id, skill.id)
  await assert.rejects(ceteApi.saveSkill({ name: 'Empty', instructions: '' }), { cause: 'CETE_INVALID_ARGS' })

  const unscoped = await request(cetePaths.skillsSave, {
    method: 'POST', body: JSON.stringify({ name: 'Wrong target', instructions: 'test', sessionId: 's1' }),
  })
  assert.equal(unscoped.status, 400)
  assert.deepEqual(await unscoped.json(), {
    ok: false, code: 'CETE_INVALID_ARGS', error: 'This endpoint does not support a session selector.',
    notice: { key: 'This endpoint does not support a session selector.' },
  })
  assert.equal((await ceteApi.listSkills()).length, 1)
})

test('Task text pages and downloads preserve encoded scope and enforce session query rules', async t => {
  const scope = 'Room + 审查 & review'
  const id = 'task#1+=中文'
  const calls: unknown[][] = []
  const runtime = {
    getStore: () => ({}),
    tasks: {
      readText(...args: Parameters<CeteRuntime['tasks']['readText']>) {
        calls.push(args)
        return { text: '交付正文', ...(args[4] ? {} : { nextOffset: 12 }) }
      },
    },
  } as unknown as CeteRuntime
  const { request } = connectClient(t, runtime)
  const target = { id, conversationId: scope, field: 'result' } as const
  const page = await ceteApi.taskText({ ...target, offset: 8 }, new AbortController().signal)
  assert.deepEqual(page, { text: '交付正文', nextOffset: 12 })

  const download = await request(ceteApi.taskTextDownloadUrl(target))
  assert.equal(download.headers.get('content-disposition'), 'attachment; filename="cete-result.txt"')
  assert.equal(await download.text(), '交付正文')
  const inbox = await request(ceteApi.taskTextDownloadUrl({ ...target, field: 'body' }))
  assert.equal(await inbox.text(), '交付正文')
  assert.deepEqual(calls, [
    [id, scope, 'result', 8, false],
    [id, scope, 'result', 0, true],
    [id, 'user', 'body', 0, true],
  ])

  const taskTextWithSession = await request(ceteApi.taskTextDownloadUrl(target) + '&sessionId=s1')
  assert.equal(taskTextWithSession.status, 400)
  const duplicateSession = await request(cetePaths.tasks + '?sessionId=s1&sessionId=s2')
  assert.equal(duplicateSession.status, 400)
  const wrongMethod = await request(cetePaths.tasks + '?sessionId=s1', { method: 'POST' })
  assert.equal(wrongMethod.status, 400)
  assert.equal(calls.length, 3)
})

test('studio progress, controls and archives stay in the selected room session', async t => {
  const conversationId = 'room + 项目'
  const sessionId = 'session&1'
  const original = { id: 'first', studio: 'analysis', conversationId }
  const current = { ...original, id: 'second', sessionId }
  const runs = [original, current, { ...current, studio: undefined }, { ...current, conversationId: 'other' }]
  const signal = new AbortController().signal
  const requests: Request[] = []
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    const request = new Request(new URL(path, 'http://cete.invalid'), init)
    requests.push(request)
    const url = new URL(request.url)
    if (url.pathname === cetePaths.studioRuns) {
      if (!url.searchParams.has('id')) return Response.json({ runs })
      return Response.json({ run: url.searchParams.get('id') === current.id
        ? { ...current, status: 'completed', result: 'Report' } : { ...original, status: 'paused' } })
    }
    assert.equal(url.pathname, cetePaths.studios)
    if (url.searchParams.get('id') === current.id) return new Response('PK', { headers: { 'content-type': 'application/zip' } })
    return Response.json({ error: 'Unavailable' }, { status: 409 })
  })
  assert.deepEqual(await ceteApi.studioRuns(conversationId, undefined, signal), [original])
  assert.deepEqual(await ceteApi.studioRuns(conversationId, legacySessionId(conversationId), signal), [original])
  assert.deepEqual(await ceteApi.studioRuns(conversationId, sessionId, signal), [current])
  assert.deepEqual(Object.fromEntries(new URL(requests.at(-1)!.url).searchParams), { conversationId, sessionId })
  await ceteApi.controlStudio(current, 'pause')
  assert.deepEqual(await requests.at(-1)!.json(), { action: 'pause', id: current.id, conversationId, sessionId })
  await ceteApi.controlStudio(current, 'resume', 'Preserve units')
  assert.deepEqual(await requests.at(-1)!.json(), { action: 'resume', id: current.id, conversationId, sessionId, guidance: 'Preserve units' })
  assert.equal(await ceteApi.studioResult(current, signal), 'Report')
  assert.deepEqual(Object.fromEntries(new URL(requests.at(-1)!.url).searchParams), { id: current.id, conversationId, sessionId })
  await assert.rejects(ceteApi.studioResult(original, signal), /无法读取/)
  assert.equal(await (await ceteApi.studioArchive(current)).text(), 'PK')
  assert.deepEqual(Object.fromEntries(new URL(requests.at(-1)!.url).searchParams), { id: current.id, conversationId, sessionId })
  await assert.rejects(ceteApi.studioArchive(original), /无法下载/)
})
