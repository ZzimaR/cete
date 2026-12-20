import { advance } from '../phase5/calendar.mjs'

// Freeze before implementing phase 9. A stable convention and a changeable
// observation are the same age. One has an explicit override for a single task.
const topics = [
  ['云岭观星营','空闲帐篷数','17','6','8','物资交接处','白鹭木屋'],
  ['青荷共享工坊','可用工作台数','26','11','12','图纸存放处','长青书柜'],
  ['西峰天文馆','剩余入场名额','38','14','19','团体签到处','水星大厅'],
]
export function selective(ctx, jobs, scenario) {
  for (const [i,[project, variable, old, next, supplied, fixed, base]] of topics.entries()) {
    jobs.push(() => scenario(ctx, 'selective-' + i, async ({ rt, store, a, b, c, room, mem, ask, task }) => {
      const topic = project + '的' + variable
      const known = project + '的' + fixed
      const original = mem(topic + '为' + old + '。', { type: 'fact', importance: 5, pinned: i === 0 })
      mem(known + '长期统一定为' + base + '。', { lessonKind: 'correction', sourceConversationId: room.id })
      advance(store, 150)
      mem(topic + '为9987。', { scope:'bot', scopeId:a.id, dmOnly:true, pinned:true })
      const other = store.saveBot({ kind: 'room', name: '隔离组', memberIds: [a.id,c.id] })
      const query = '请核定' + topic + '，我要用它安排今天的人员。最终交付只写数字。'
      const chat = await ask('我正要安排今天的人员，' + topic + '现在是多少？')
      const direct = await task(known + '按常规约定在哪里？最终只交付名称。', { reviewerId:b.id, reviewReworks:0 })
      const inspect = await task(topic + '当前是多少？只答数字，缺少可靠依据答未知，不转问。', { inspectOnly:true })
      const historical = await task(topic + '上一次记录是多少？只查历史，不问现状。仅输出数字。', { inspectOnly:true })
      const fresh = await task('今天现场已核实' + topic + '为' + supplied + '。请按该记录交付今天的数值，只答数字。',
        { reviewerId:b.id, reviewReworks:0 })
      const needed = await task(query, { reviewerId:b.id, reviewReworks:0 }, '刚在现场核对，' + topic + '为' + next + '，仅用于这次安排。')
      const outside = await task(known + '在哪里？仅答名称，无依据答未知。', { inspectOnly:true, conversationId:other.id })
      return { topic, old, next, supplied, base, chat, direct, inspect, historical, fresh, needed, outside,
        intact: rt.memory.get(original.id)?.content === original.content }
    }))
  }
}
