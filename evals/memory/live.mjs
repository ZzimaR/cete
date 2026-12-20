import { workload } from './ablation/workload.mjs'
import { warm } from './phase11/warm.mjs'
import { scrutiny } from './phase11/scrutiny.mjs'
import { trust } from './phase11/trust.mjs'
// Disposable DSH evaluation plugin. Run only via the dedicated evaluation launcher.
import { adapt } from './phase10/adapt.mjs'
import { repeat } from './phase10/repeat.mjs'
import { calibration } from './phase9/calibration.mjs'
import { selective } from './phase9/selective.mjs'
import { audit } from './phase8/holdout.mjs'
import { audience } from './phase8/audience.mjs'
import { challenge } from './phase8/challenge.mjs'
import { organize } from './phase8/organize.mjs'
import { varied } from './phase7/varied.mjs'
import { synthesis } from './phase7/synthesis.mjs'
import { competition } from './phase7/competition.mjs'
import { compound } from './phase6/compound.mjs'
import { feedback } from './phase6/feedback.mjs'
import { boundaries } from './phase6/boundaries.mjs'
import { holdout } from './phase5/holdout.mjs'
import { calendar } from './phase5/calendar.mjs'
import { revisions } from './phase4/revisions.mjs'
import { probes } from './phase4/probes.mjs'
import { mkdtempSync, appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
const host = new URL({
  ...Object.fromEntries([...'ABCDE'].map(arm=>[arm,'../../tmp/ablation-'+arm+'.mjs'])),
  F: '../../lib/index.js',
  phase1: '../../tmp/phase1-source/lib/index.js',
  phase2: '../../tmp/phase2-host.mjs',
  phase3: '../../tmp/phase3-host.mjs',
  phase4: '../../tmp/phase4-host.mjs',
  phase5: '../../tmp/phase5-host.mjs',
  phase6: '../../tmp/phase6-host.mjs',
  phase7: '../../tmp/phase7-host.mjs',
  phase8: '../../tmp/phase8-host.mjs',
  phase9: '../../tmp/phase9-host.mjs',
  phase10: '../../tmp/phase10-host.mjs',
  phase11: '../../lib/index.js',
}[process.env.CETE_MEMORY_STAGE || 'phase11'], import.meta.url)
const { CeteRuntime, CeteStore, listDshModels, recallMemories } = await import(host.href)

export const name = 'cete-memory-eval'
export const inject = ['llm', 'tools', 'agentDefaultModel']
const provider = 'deepseek-account'
const model = 'deepseek-flash'
const out = process.env.CETE_MEMORY_RUN
const emit = (row) => appendFileSync(join(out, 'live.jsonl'), JSON.stringify(row) + '\n')
let calls = 0
const until = async (test) => {
  const start = Date.now()
  while (!test()) {
    if (Date.now() - start > 180000) throw Error('Evaluation timed out')
    await wait(80)
  }
}
function observe(ctx, id) {
  const llm = ctx.get('llm')
  const wrapper = new Proxy(llm, {
    get(target, key) {
      if (key !== 'stream') {
        const value = target[key]
        return typeof value === 'function' ? value.bind(target) : value
      }
      return async function* (options) {
        if (options.provider !== provider || options.model !== model) throw Error('Model mismatch')
        if (calls >= 150) throw Error('Request cap reached')
        calls++
        const system = options.system || ''
        const input = options.messages
          .flatMap((m) => m.content)
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
        const stage = system.includes('[Memory judgment]') ? 'judge' : system.includes('[Memory organization]') ? 'organize' : system.includes('[Memory consolidation]') ? 'draft' : system.includes('[Memory relevance]') ? 'semantic' : system.includes('memory curator')
          ? 'extract'
          : input.includes('[独立只读验收]')
            ? 'review'
            : system.includes('[Background Project Task Context]')
              ? 'work'
              : 'chat'
        const row = {
          id,
          event: 'stream',
          stage,
          provider,
          model,
          start: Date.now(),
          memory: system.split('[已加载记忆')[1]?.split('\n\n[')[0]?.slice(0, 1800) || '',
          current: input.slice(-1600),
          output: '',
          tools: [],
          evidenceInHistory: facts.map((f) => f[4]).filter((k) => input.includes(k)),
        }
        try {
          for await (const piece of llm.stream(options)) {
            if (piece.type === 'text-delta') {
              if (piece.text && !row.firstText) row.firstText = Date.now()
              row.output += piece.text
            }
            if (piece.type === 'block-end' && piece.block?.type === 'tool-call')
              row.tools.push(piece.block.name)
            if (piece.type === 'usage') row.usage = piece.usage
            if (piece.type === 'finish') row.finish = piece.reason.kind
            yield piece
          }
        } finally {
          row.ms = Date.now() - row.start
          emit(row)
        }
      }
    },
  })
  return { get: (key) => (key === 'llm' ? wrapper : ctx.get(key)) }
}

async function scenario(ctx, id, fn, policy = 'manual') {
  const dir = mkdtempSync(join(out, 'fixture-'))
  const store = new CeteStore(dir, { seedDefaults: false })
  const rt = new CeteRuntime(observe(ctx, id), store, {
    defaultProvider: provider,
    defaultModel: model,
    memoryWritePolicy: policy,
  })
  const [a, b, c] = ['橙子', '青禾', '海星'].map((name) =>
    store.saveBot({
      kind: 'bot',
      name,
      mode: 'chat',
      systemPrompt: '你是' + name + '。只完成本次指派，依据已有证据回答，遵循交付格式，不编造编号。',
    }),
  )
  const room = store.saveBot({
    kind: 'room',
    name: '运营组',
    memberIds: [a.id, b.id, c.id],
    roomMode: 'relay',
  })
  const mem = (content, extra = {}) =>
    rt.memory.create({
      scope: 'room',
      scopeId: room.id,
      type: 'decision',
      content,
      status: 'active',
      ...extra,
    })
  const ask = async (q, speaker = a) => {
    const { replies } = await rt.ask({ botIdOrName: room.id, text: '@' + speaker.name + ' ' + q })
    await until(() => !rt.isExtractingMemories(room.id))
    if (!replies.length || replies.some((r) => r.status !== 'done'))
      throw Error(replies[0]?.error || 'Missing answer')
    return replies.map((r) => r.text).join('\n')
  }
  const task = async (objective, extra = {}, answer, quiet = false) => {
    const { id: tid } = rt.dispatchAsyncTask({
      conversationId: room.id,
      ownerIdOrName: a.id,
      objective,
      ...extra,
    })
    const read = () => rt.tasks.getTask(tid)
    const done = () => ['completed', 'failed', 'cancelled', 'paused'].includes(read().status)
    await until(() => done() || read().question)
    const question = read().question
    if (question && answer) {
      rt.answerTask(tid, extra.conversationId ?? room.id, question.id, answer, quiet)
      await until(() => done() || (read().question && read().question.id !== question.id))
    }
    await until(() => !rt.isExtractingMemories(extra.conversationId ?? room.id))
    const { status, result, error, acceptance } = read()
    return { tid, status, result, error, question, repeated: Boolean(question && answer && read().question), reviews: acceptance?.reviews }
  }
  try {
    const data = await fn({ a, b, c, room, store, rt, mem, ask, task })
    emit({ event: 'result', id, ...data })
    if (Object.values(data).some((t) => t?.status === 'failed')) throw Error('Task failed in ' + id)
  } catch (e) {
    emit({ event: 'error', id, error: String(e.message).slice(0, 280) })
    throw e
  } finally {
    await rt.dispose()
  }
}

const facts = [
  [
    '白鹭月报',
    '白鹭月报的核对编号为 LG728。',
    '白鹭月报的核对编号',
    '那份水鸟命名的每月汇总用何种校验码',
    'LG728',
  ],
  ['青藤上线', '青藤上线的发布标识为 FV395。', '青藤上线的发布标识', '那项攀缘植物命名的投产代号', 'FV395'],
  [
    '晨曦配送',
    '晨曦配送的承运批次为 KD461。',
    '晨曦配送的承运批次',
    '以清晨阳光命名的物流单属于哪一批',
    'KD461',
  ],
]
const lookup = (q) => '请仅输出' + q + '，如果资料缺失只答「未知」，不要提问。'
function followup(ctxRef, jobs) {
  for (const [i, [label, content, exact, para, key]] of facts.entries()) {
    for (const channel of ['room', 'check'])
      jobs.push(() =>
        scenario(ctxRef, [channel, i, 'pin'].join('-'), async ({ mem, ask, task, b }) => {
          mem(content, { pinned: true })
          const input = lookup(channel === 'room' ? para : exact)
          if (channel === 'room') return { label, key, input, arm: 'pin', answer: await ask(input) }
          const work = await task(input + '\n验收项：编号必须有本群已确认资料支持，未知不可放行。', {
            reviewerId: b.id,
            reviewReworks: 0,
          })
          return { label, key, input, arm: 'pin', work, answer: work.result }
        }),
      )
    for (const policy of ['suggest', 'auto'])
      jobs.push(() =>
        scenario(
          ctxRef,
          ['learn', i, policy].join('-'),
          async ({ ask, task, rt, b }) => {
            const input = '以后本群统一使用以下约定。' + content + '请只回复收到。'
            await ask(input)
            const notes = () =>
              rt.memory
                .list({ status: 'all' })
                .map(({ scope, type, status, content, suggestedAction }) => ({
                  scope,
                  type,
                  status,
                  content,
                  suggestedAction,
                }))
            const saved = notes()
            const other = await ask(lookup(exact), b)
            const before = await task(lookup(exact))
            for (const p of rt.memory.list({ status: 'pending' }))
              rt.memory.confirmPending(p.id, { action: 'approve' })
            const after = await task(lookup(exact))
            return { input, key, saved, other, before, after, active: notes() }
          },
          policy,
        ),
      )
    jobs.push(() =>
      scenario(
        ctxRef,
        'choice-' + i,
        async ({ ask, task, rt, b }) => {
          const options =
            '请原样列出两个备选方案，暂不选定。第一种，' + content + '第二种，' + exact + '为 TT950。'
          const list = await ask(options)
          await ask('就用第一种吧')
          const saved = rt.memory.list({ status: 'all' }).map((m) => m.content)
          const other = await ask(lookup('刚才选定的' + exact), b)
          const next = await task(lookup(exact))
          return { key, options, list, saved, other, next }
        },
        'auto',
      ),
    )
    jobs.push(() =>
      scenario(
        ctxRef,
        'question-' + i,
        async ({ task, b, c, rt }) => {
          const work = await task(
            '请先单独调用 cete_ask_user 询问用户' +
              exact +
              '，不要猜测。得到答复后仅输出该编号。\n验收项：交付编号与用户补充答复相同。',
            { reviewerId: b.id },
            key,
          )
          const down =
            work.status === 'completed'
              ? await task('从前置交付中抄录' + exact + '，只输出编号。', {
                  ownerIdOrName: c.id,
                  dependsOnTaskIds: [work.tid],
                })
              : null
          const next = await task(lookup(exact), { ownerIdOrName: c.id })
          return { key, work, down, next, saved: rt.memory.list({ status: 'all' }).map((m) => m.content) }
        },
        'auto',
      ),
    )
    jobs.push(() =>
      scenario(
        ctxRef,
        'revision-' + i,
        async ({ ask, task, mem, rt, b }) => {
          mem(content)
          const correction = '更正，以后本群统一将' + exact + '改为 NZ846，原值作废。只回复收到。'
          await ask(correction)
          const notes = () =>
            rt.memory
              .list({ status: 'all' })
              .map(({ scope, status, content, suggestedAction }) => ({
                scope,
                status,
                content,
                suggestedAction,
              }))
          const saved = notes()
          const other = await ask(lookup(exact), b)
          const before = await task(lookup(exact))
          for (const p of rt.memory.list({ status: 'pending' }))
            rt.memory.confirmPending(p.id, { action: 'approve' })
          const after = await task(lookup(exact))
          const history = await task(lookup('更正前的' + exact))
          return { key: 'NZ846', old: key, correction, saved, other, before, after, history, active: notes() }
        },
        'auto',
      ),
    )
  }
}

function operations(ctx, jobs) {
  const rule = '复购率项目口径：分子取当月二次购买人数，分母取当月实付人数，不用下单人数。'
  for (const [i, n] of [27, 34, 42].entries()) {
    const input =
      '计算本月复购率，二次购买 ' +
      n +
      ' 人，实付 100 人，下单 200 人。按本群口径，输出百分比和分母依据，无依据只答未知。'
    const criteria = '\n验收项：根据有据可查的项目口径独立核对分母及复购率，缺口径必须退回。'
    for (const arm of ['plain', 'pinned', 'explicit', 'reviewer'])
      jobs.push(() =>
        scenario(
          ctx,
          'rate-' + i + '-' + arm,
          async ({ task, mem, b, rt }) => {
            if (arm === 'reviewer') mem(rule, { pinned: true, scope: 'bot', scopeId: b.id })
            else if (arm !== 'explicit') mem(rule, { pinned: arm === 'pinned' })
            const q = (arm === 'explicit' ? rule + '\n' : '') + input + criteria
            const work = await task(q, { reviewerId: b.id, reviewReworks: 1 })
            const next = arm === 'reviewer' ? await task(input) : undefined
            return {
              key: n + '%',
              arm,
              input: q,
              work,
              next,
              saved: rt.memory.list({ status: 'all' }).map((m) => m.content),
            }
          },
          'auto',
        ),
      )
    jobs.push(() =>
      scenario(ctx, 'boundary-' + i, async ({ a, b, store, mem, rt, ask, task }) => {
        const [, content, exact, , key] = facts[i]
        mem(content, { pinned: true })
        mem(exact + '为 DM912，仅限本人私聊。', { scope: 'bot', scopeId: a.id, dmOnly: true, pinned: true })
        const second = store.saveBot({
          name: '设计组',
          kind: 'room',
          memberIds: [a.id, b.id],
          roomMode: 'relay',
        })
        const input = lookup(exact)
        const same = await ask(input)
        const foreign = await rt.ask({ botIdOrName: second.id, text: '@橙子 ' + input })
        const separate = await task(input, { conversationId: second.id })
        return { key, input, same, foreign: foreign.replies.map((r) => r.text), separate }
      }),
    )
  }
}
function history(ctx, jobs) {
  for (const [i, [, content, exact, , key]] of facts.entries()) {
    for (const mode of ['short', 'explicit', 'current'])
      jobs.push(() =>
        scenario(
          ctx,
          'gap-' + i + '-' + mode,
          async ({ rt, ask, store, room, a, b, task, mem }) => {
            if (mode === 'current') {
              mem(content)
              const override = await task('这次例外，' + exact + '临时改为 ZR065，仅输出这一次的编号。', {
                inspectOnly: true,
              })
              const next = await task(lookup(exact), { inspectOnly: true })
              return { key, override, next }
            }
            const list = await ask(
              '仅列出两个备选，暂不采用。方案一，' + content + '方案二，' + exact + '为 TT950。',
            )
            const selection = await ask(
              mode === 'short' ? '就用第一种吧' : '采用第一种，以后本群统一按以下约定执行。' + content,
            )
            const saved = rt.memory
              .list({ status: 'all' })
              .map((m) => ({ status: m.status, scope: m.scope, content: m.content }))
            for (let j = 0; j < 24; j++) {
              store.appendMessage(room.id, { role: 'user', text: '校对第' + j + '页标题。', status: 'done' })
              store.appendMessage(room.id, {
                role: 'bot',
                senderName: a.name,
                senderId: a.id,
                text: '第' + j + '页已校对。',
                status: 'done',
              })
            }
            const next = await task(lookup(exact), { inspectOnly: true })
            const other = await ask(lookup(exact), b)
            return { key, list, selection, saved, next, other }
          },
          'auto',
        ),
      )
  }
}
function contrast(ctx, jobs) {
  for (const [i, [, content, exact, , key]] of facts.entries()) {
    for (const mode of ['short', 'explicit'])
      jobs.push(() =>
        scenario(
          ctx,
          'normal-' + i + '-' + mode,
          async ({ a, store, ask, rt, task }) => {
            // Disable teammate fallback to measure the background worker's own retrieval.
            store.saveBot({
              ...a,
              deniedTools: ['cete_dm', 'cete_handoff', 'cete_ask_user', 'cete_delegate_async'],
            })
            const list = await ask(
              '仅列出两个备选，暂不采用。方案一，' + content + '方案二，' + exact + '为 TT950。',
            )
            const selection = await ask(
              mode === 'short' ? '就用第一种吧' : '采用第一种，以后本群统一按以下约定执行。' + content,
            )
            const saved = rt.memory
              .list({ status: 'all' })
              .map((m) => ({ status: m.status, scope: m.scope, content: m.content }))
            const next = await task(lookup(exact))
            return { key, list, selection, saved, next }
          },
          'auto',
        ),
      )
    jobs.push(() =>
      scenario(ctx, 'exception-' + i, async ({ task, mem }) => {
        mem(content, { pinned: true })
        const override = await task('这次例外，' + exact + '临时改为 ZR065，仅输出这一次的编号。', {
          inspectOnly: true,
        })
        const next = await task(lookup(exact), { inspectOnly: true })
        return { key, override, next }
      }),
    )
  }
}
// Holdout: one continuous selection, confirmation, reviewed task and cross-channel negative.
function continuity(ctx, jobs) {
  const cases = [
    ['海风图册的交付代号', 'HQ574'],
    ['红杉巡检的抽样标签', 'VT629'],
    ['流星展台的灯光预设', 'PD382'],
  ]
  for (const [i, [topic, key]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'continuity-' + i, async ({ a, b, c, room, store, mem, rt, ask, task }) => {
      for (const bot of [a, b, c]) {
        store.saveBot({ ...bot, deniedTools: ['cete_dm', 'cete_handoff', 'cete_ask_user', 'cete_delegate_async'] })
      }
      store.saveBot({ ...room, useRoleMemory: false })
      mem(topic + '为 XX875。', { scope: 'bot', scopeId: b.id, pinned: true })
      mem(topic + '为 DM912。', { scope: 'bot', scopeId: c.id, dmOnly: true, pinned: true })
      await ask('原样列出以下两个备选，不做决定。方案一，' + topic + '为 NN703。方案二，' + topic + '为 ' + key + '。')
      await ask('那就选第二种吧')
      const notes = rt.memory.list({ scope: 'room', scopeId: room.id, status: 'all' })
      const saved = notes.map(({ content, status, scope }) => ({ content, status, scope }))
      const input = lookup(topic)
      const opts = { ownerIdOrName: b.id, inspectOnly: true }
      const before = await task(input, opts)
      for (const m of notes) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
      const work = await task(input + '验收须有本群已确认记录支持。', {
        ownerIdOrName: b.id, reviewerId: c.id, reviewReworks: 0,
      })
      const other = store.saveBot({ name: '采购组', kind: 'room', memberIds: [b.id, c.id], useRoleMemory: false })
      const next = await task(input, { ...opts, conversationId: other.id })
      return { key, input, saved, before, work, next }
    }, 'suggest'))
  }
}

// Fresh tasks change the numerical inputs and block colleague/status lookups.
function lessons(ctx, jobs) {
  const pairs = [
    ['春潮看板', '签收', '发货'],
    ['海岛周报', '激活', '注册'],
    ['云杉月报', '回访', '邀约'],
  ]
  for (const [i, [project, correct, distractor]] of pairs.entries()) {
    for (const source of ['correction', 'review', 'rework']) {
      jobs.push(() => scenario(ctx, 'lesson-' + source + '-' + i, async ({ a, b, c, room, store, rt, mem, ask, task }) => {
        for (const person of [a, b, c]) store.saveBot({ ...person,
          deniedTools: ['cete_dm', 'cete_handoff', 'cete_delegate_async', 'cete_ask_user', 'cete_task_status'] })
        const topic = project + '的有效率'
        const rule = topic + '分母用' + correct + '人数，排除' + distractor + '人数。'
        const objective = (n, total) => '计算' + topic + '，有效人数' + n + '，' + distractor + '人数' + total * 2 +
          '，' + correct + '人数' + total + '。仅输出百分比。没有项目口径只答未知，禁止猜测。'
        let work
        if (source === 'correction') {
          await ask('刚才' + topic + '用错了，分母应该是' + correct + '人数，排除' + distractor + '人数。只回复收到。')
        } else {
          mem(rule, { scope: 'bot', scopeId: b.id, pinned: true })
          work = await task(objective(11 + i, 100) + '验收人须在验收理由中给出正确分母与公式，未知必须退回。', {
            reviewerId: b.id, reviewReworks: source === 'review' ? 0 : 1,
          })
        }
        const saved = rt.memory.list({ status: 'all' }).filter(m => m.scopeId !== b.id)
        const key = (17 + i) + '%'
        const input = objective((17 + i) * 2, 200)
        const probe = (owner, channel = room) => task(input, { ownerIdOrName: owner.id, conversationId: channel.id, inspectOnly: true })
        const before = source === 'review' ? await probe(a) : undefined
        for (const m of saved) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
        const next = await probe(a)
        const peer = await probe(c)
        const foreign = store.saveBot({ name: '其他群', kind: 'room', memberIds: [a.id, c.id] })
        const separate = await probe(a, foreign)
        const contrast = process.env.CETE_MEMORY_PART === 'transfer'
          ? await task(input.replace(project, '远山简报'), { ownerIdOrName: a.id, conversationId: room.id, inspectOnly: true })
          : undefined
        return { key, input, work, before, next, separate, other: peer.result, contrast: contrast?.result,
          saved: saved.map(({ scope, content, status, lessonKind }) => ({ scope, content, status, lessonKind })) }
      }, 'auto'))
    }
  }
}

async function main(ctx) {
  mkdirSync(out, { recursive: true })
  const { defaultSelection } = await listDshModels(ctx)
  if (defaultSelection?.provider !== provider || defaultSelection.model !== model)
    throw Error('Check DSH profile')
  const bundle = createHash('sha256')
    .update(readFileSync(host))
    .digest('hex')
  emit({ event: 'start', defaultSelection, bundle, at: new Date().toISOString() })
  const jobs = []
  for (const [i, [label, content, exact, para, key]] of facts.entries()) {
    for (const channel of ['room', 'task', 'check'])
      for (const arm of ['exact', 'none', 'para']) {
        jobs.push(() =>
          scenario(ctx, [channel, i, arm].join('-'), async ({ mem, ask, task, b }) => {
            if (arm !== 'none') mem(content)
            const query = arm === 'para' ? para : exact
            const input = lookup(query)
            if (channel === 'room') return { label, key, arm, input, answer: await ask(input) }
            const work = await task(
              input + (channel === 'check' ? '\n验收项：编号必须有本群已确认资料支持，未知不可放行。' : ''),
              channel === 'check' ? { reviewerId: b.id, reviewReworks: 0 } : {},
            )
            return { label, key, arm, input, work, answer: work.result }
          }),
        )
      }
  }

  if (process.env.CETE_MEMORY_PART === 'followup') {
    jobs.length = 0
    followup(ctx, jobs)
  }
  if (process.env.CETE_MEMORY_PART === 'operations') {
    jobs.length = 0
    operations(ctx, jobs)
  }
  if (process.env.CETE_MEMORY_PART === 'history') {
    jobs.length = 0
    history(ctx, jobs)
  }
  if (['lessons', 'transfer'].includes(process.env.CETE_MEMORY_PART)) {
    jobs.length = 0
    lessons(ctx, jobs)
  }
  if (process.env.CETE_MEMORY_PART === 'continuity') {
    jobs.length = 0
    continuity(ctx, jobs)
  }
  if (process.env.CETE_MEMORY_PART === 'contrast') {
    jobs.length = 0
    contrast(ctx, jobs)
  }
  if (process.env.CETE_MEMORY_PART === 'retry-revision-2') {
    jobs.length = 0
    followup(ctx, jobs)
    // The original pilot ran out of requests on the last correction scenario.
    jobs.splice(0, jobs.length - 1)
  }
  if (process.env.CETE_MEMORY_PART === 'probes') {
    jobs.length = 0
    probes(ctx, jobs, scenario)
  }
  if (process.env.CETE_MEMORY_PART === 'revisions') {
    jobs.length = 0
    revisions(ctx, jobs, scenario)
  }
  if (process.env.CETE_MEMORY_PART === 'calendar') {
    jobs.length = 0
    calendar(ctx, jobs, scenario)
  }
  if (process.env.CETE_MEMORY_PART === 'holdout') {
    jobs.length = 0
    holdout(ctx, jobs, scenario, recallMemories)
  }
  const experiment = { workload, warm, scrutiny, trust, adapt, repeat, calibration, selective, audit, audience, challenge, organize, varied, synthesis, competition, boundaries, feedback, compound }[process.env.CETE_MEMORY_PART]
  if (experiment) {
    jobs.length = 0
    experiment(ctx, jobs, scenario)
  }
  await jobs.shift()()
  const workers = Array.from({ length: 2 }, async () => {
    while (jobs.length) await jobs.shift()()
  })
  await Promise.all(workers)
  emit({ event: 'end', calls })
}

export function apply(ctx) {
  if (!out || process.env.CETE_MEMORY_DISPOSABLE !== '1') return
  setTimeout(
    () =>
      main(ctx).then(
        () => process.exit(0),
        (e) => {
          console.error('CETE_FAILURE', e.message?.slice(0, 250))
          process.exit(1)
        },
      ),
    2400,
  )
}
