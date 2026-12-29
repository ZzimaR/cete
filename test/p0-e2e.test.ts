import { afterTest, testTempDir } from './fixtures/cleanup.ts'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { CeteRuntime, CeteStore, createCeteFetchRoutes } from '../packages/core/src/host.ts'

// Valid 1x1 transparent PNG
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

function fixture(t: TestContext) {
  const dir = testTempDir(t, 'cete-p0-e2e-')
  const store = new CeteStore(dir)
  return { dir, store }
}

test('E2E: an attached image reaches a chat, an agent and a custom endpoint', async t => {
  const { store } = fixture(t)
  const llmRequests: Array<{ messages: Array<{ role: string; content: Array<{ type: string; [k: string]: unknown }> }> }> = []
  const agentFollowups: Array<{ content: Array<{ type: string; [k: string]: unknown }> }> = []

  const ctx = {
    get(key: string) {
      if (key === 'llm') {
        return {
          listProviders: () => [{ id: 'deepseek', name: 'DeepSeek' }],
          listModels: async () => [{ provider: 'deepseek', id: 'deepseek-flash', name: 'Flash', inputModalities: ['text', 'image'] }],
          async *stream(opts: { messages: Array<{ role: string; content: Array<{ type: string; [k: string]: unknown }> }> }) {
            llmRequests.push({ messages: opts.messages })
            yield { type: 'text-delta', text: 'I see the image.' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      if (key === 'agents') {
        return {
          async create() {
            const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
            return {
              agent: {
                ctx: {
                  on(ev: string, fn: (...args: unknown[]) => void) {
                    const list = listeners.get(ev) ?? []
                    list.push(fn)
                    listeners.set(ev, list)
                    return () => {}
                  },
                },
                followup(msg: { content: Array<{ type: string; [k: string]: unknown }> }) {
                  agentFollowups.push(msg)
                  for (const fn of listeners.get('session/event') ?? []) {
                    fn(null, {
                      type: 'assistant/message',
                      data: { message: { content: [{ type: 'text', text: 'Agent saw the image.' }] } },
                    })
                  }
                },
                async whenIdle() {},
                cancel() {},
              },
              async dispose() {},
            }
          },
        }
      }
      return undefined
    },
  }

  const runtime = new CeteRuntime(ctx as never, store)
  afterTest(t, () => runtime.dispose())
  const routes = createCeteFetchRoutes(runtime)
  const uploadRoute = routes.find(r => r.path === '/api/cete/attachment-upload')!
  const sendRoute = routes.find(r => r.path === '/api/cete/send')!

  // 1. Upload PNG through the HTTP route
  const uploadRes = await uploadRoute.fetch(new Request('http://localhost/api/cete/attachment-upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'pixel.png', base64: TINY_PNG_BASE64 }),
  }))
  assert.equal(uploadRes.status, 200)
  const { attachment } = await uploadRes.json() as { attachment: { id: string; isImage: boolean } }
  assert.equal(attachment.isImage, true)

  // 2. A chat sends it to the model
  const chatBot = store.saveBot({ name: 'VisionChat', kind: 'bot', mode: 'chat', modelConfig: { source: 'dsh' } })
  const chatRes = await sendRoute.fetch(new Request('http://localhost/api/cete/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: chatBot.id, text: 'Describe this image', attachmentIds: [attachment.id], stream: false }),
  }))
  assert.equal(chatRes.status, 200)
  assert.equal(llmRequests.length, 1)
  const chatUserMsg = llmRequests[0]!.messages.at(-1)!
  const chatImageBlock = chatUserMsg.content.find(b => b.type === 'image')
  const picture = { url: `data:image/png;base64,${TINY_PNG_BASE64}` }
  assert.deepEqual(chatImageBlock?.attachment, picture)

  // 3. An agent gets it with the request
  const agentBot = store.saveBot({ name: 'VisionAgent', kind: 'bot', mode: 'agent', modelConfig: { source: 'dsh' } })
  const agentRes = await sendRoute.fetch(new Request('http://localhost/api/cete/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: agentBot.id, text: 'Inspect this screenshot', attachmentIds: [attachment.id], stream: false }),
  }))
  assert.equal(agentRes.status, 200)
  assert.equal(agentFollowups.length, 1)
  const agentImageBlock = agentFollowups[0]!.content.find(b => b.type === 'image')
  assert.deepEqual(agentImageBlock?.attachment, picture)

  // 4. Custom OpenAI-compatible endpoint receives OpenAI Vision content array with data URI
  const customBodies: Array<{ messages: Array<{ role: string; content: unknown }> }> = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init?: RequestInit) => {
    customBodies.push(JSON.parse(String(init?.body ?? '{}')))
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Custom model saw the image.' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const customBot = store.saveBot({
    name: 'VisionCustom',
    kind: 'bot',
    mode: 'chat',
    modelConfig: { source: 'custom', baseUrl: 'https://vision.example/v1', model: 'gpt-4o-mini' },
  })
  const customRes = await sendRoute.fetch(new Request('http://localhost/api/cete/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ botId: customBot.id, text: 'What is in this image?', attachmentIds: [attachment.id], stream: false }),
  }))
  assert.equal(customRes.status, 200)
  assert.equal(customBodies.length, 1)
  const customUserMsg = customBodies[0]!.messages.at(-1)!
  assert.ok(Array.isArray(customUserMsg.content), 'Custom OpenAI user message with image must use multimodal content array')
  const imgPart = (customUserMsg.content as Array<{ type: string; image_url?: { url: string } }>).find(p => p.type === 'image_url')
  assert.ok(imgPart, 'Custom OpenAI content array must include an image_url part')
  assert.equal(imgPart.image_url?.url, `data:image/png;base64,${TINY_PNG_BASE64}`)
})

