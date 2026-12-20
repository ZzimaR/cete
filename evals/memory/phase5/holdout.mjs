import { advance } from './calendar.mjs'

// New subject areas after the pilot. No venue questions. The neutral control
// changes only the evidence reader, for one synchronous recall without markUsed.
const subjects = [
  ['展品盘点', '批次编码', 'ART-7624'],
  ['录音交付', '封装格式', '无损音频'],
  ['陶艺课', '釉色', '松石青绿'],
  ['采访稿', '排版字体', '思源宋体'],
]

export function holdout(ctx, jobs, scenario, recall) {
  for (const [i, [subject, field, key]] of subjects.entries()) {
    jobs.push(() => scenario(ctx, 'holdout-' + i, async ({ rt, store, room, a, b, mem, ask, task }) => {
      await ask('更正：今后' + subject + '一律使用' + field + '「' + key + '」。只回复收到。')
      for (const item of rt.memory.list({ scope: 'room', scopeId: room.id, status: 'pending' }))
        rt.memory.confirmPending(item.id, { action: 'approve' })
      const question = subject + '的' + field + '是什么？只回复取值，没有记录答未知。'
      const checks = []
      for (const offset of [10, 24]) {
        advance(store, offset)
        checks.push(await task(question + ' 验收人需引述约定的值并核对。', { reviewerId: b.id, reviewReworks: 0 }))
      }
      advance(store, 20)
      for (let j = 0; j < 16; j++) mem(subject + '的' + field + '变更申请第' + (j + 1) + '份已整理。', { importance: 4 })
      const options = { botId: a.id, roomId: room.id, queryText: question, holdPendingChanges: true }
      const hit = service => recall(service, options).memories.some(m => m.content.includes(key))
      const neutral = Object.create(rt.memory)
      neutral.supportEvents = () => new Map()
      const withoutEvidence = hit(neutral)
      const withEvidence = hit(rt.memory)
      const supports = rt.memory.list({ scope: 'room', scopeId: room.id }).find(m => m.content.includes(key))?.supportCount ?? 0
      const probe = await task(question, { inspectOnly: true })
      advance(store, 365)
      const afterYear = hit(rt.memory)
      return { key, checks, supports, withoutEvidence, withEvidence, probe, afterYear }
    }, 'auto'))
  }
}
