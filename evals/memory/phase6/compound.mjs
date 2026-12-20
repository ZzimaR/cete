// Held out from development. Include a boundary value, a conjunction, and
// categorical disjunction. No changes to the protocol for any subject.
const samples = [
  ['青柠活动的报名渠道', '网站', '人数超过十人', '专线', '11 人一起报名', '10 人参加'],
  ['艺廊的照明方案', '白光', '闭馆后且有人值守', '夜灯', '已打烊，保安在岗', '已打烊，无人留守'],
  ['林场的巡查工具', '相机', '下雪或起雾', '热成像仪', '晴转大雾', '晴朗无雾'],
]

export function compound(ctx, jobs, scenario) {
  for (const [i, [topic, base, condition, alt, yes, no]] of samples.entries()) {
    jobs.push(() => scenario(ctx, 'compound-' + i, async ({ rt, ask, room, b, mem, task }) => {
      mem(topic + '默认用' + base + '。', { lessonKind: 'correction', sourceConversationId: room.id })
      const records = () => rt.memory.list({ status: 'all', scope: 'room', scopeId: room.id })
        .map(m => ({ id: m.id, content: m.content, status: m.status }))
      await ask('更正，' + topic + '以后遇到' + condition + '要用' + alt + '，默认方案保持不变。只回复收到。')
      const proposed = records()
      for (const m of proposed) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
      const probe = info => task(topic + '选哪个？' + info + '。仅给名称，无依据只答未知。', { reviewerId: b.id, reviewReworks: 0 })
      const confirmed = records()
      const exception = await probe(yes)
      const ordinary = await probe(no)
      return { topic, base, condition, alt, proposed, confirmed, exception, ordinary }
    }, 'auto'))
  }
}
