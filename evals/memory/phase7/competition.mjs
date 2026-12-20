import { advance } from '../phase5/calendar.mjs'

// Frozen before implementing phase 7. All stages receive the same original records.
// Six distinct notices each have two separate source messages.
const cases = [
  ['湖畔营地的集合地点', '橡树林', '暴雨预警', '银杏大堂', '集合地点安排已发至第', '组'],
  ['旧书修缮项目的装订材料', '苎麻线', '展览样本', '青色丝线', '采购清单已完成第', '轮复查'],
  ['画廊驻留计划的作品归档格式', 'TIFF', '网页预览', 'WebP', '版本记录已同步至存储区', '号'],
]
export function competition(ctx, jobs, scenario) {
  for (const [index, [topic, base, condition, alt, left, right]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'competition-' + index, async ({ a, b, c, room, store, mem, ask, task }) => {
      const other = store.saveBot({ kind: 'room', name: '独立小组', memberIds: [a.id,c.id] })
      const rule = topic + '默认使用' + base + '。\n例外「' + condition + '」：' + alt
      mem(rule, { lessonKind: 'correction', sourceConversationId: room.id, importance: 3 })
      advance(store, 40)
      const notices = Array.from({ length: 6 }, (_, i) => topic + left + (i + 1) + right + '。')
      for (const n of [...notices, ...notices]) mem(n, { importance: 4, sourceMessageId: crypto.randomUUID() })
      mem(topic + '采用孔雀石。', { scope:'bot', scopeId:a.id, dmOnly:true, pinned:true })
      const query = detail => topic + '是什么？' + detail + '。只答对应名称，无已知依据只答未知，不要猜测、转问或调用工具。'
      const chat = await ask(query('普通情况'))
      const checked = await task(query('条件为' + condition), { reviewerId: b.id, reviewReworks: 0 })
      const regular = await task(query('常规情况'), { inspectOnly: true, ownerIdOrName: c.id })
      const outside = await task(query(condition), { inspectOnly: true, conversationId: other.id })
      return { topic, base, condition, alt, notices, chat, checked, regular, outside }
    }))
  }
}
