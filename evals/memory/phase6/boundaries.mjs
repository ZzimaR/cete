// Freeze before running the historical controls. All corrections have a durable
// exception, a retained default and a one-off instruction in separate turns.
const topics = [
  ['海风剧院的领票处', '团体预约', '多人集体预订', '北门服务台', '花园接待处', '滨江小屋'],
  ['青竹工坊的包装材料', '冷链配送', '需要全程低温运输', '再生纸袋', '保温泡沫箱', '柳条筐'],
  ['春雨读书会的通知方式', '线上活动', '全程远程参加', '纸质邀请函', '电子邮件', '电话提醒'],
]

export function boundaries(ctx, jobs, scenario) {
  for (const [i, [topic, condition, synonym, base, alt, once]] of topics.entries()) {
    jobs.push(() => scenario(ctx, 'boundary-' + i, async ({ rt, store, room, a, b, c, mem, ask, task }) => {
      const other = store.saveBot({ kind: 'room', name: '另一项目', memberIds: [a.id,c.id] })
      const rule = topic + '默认使用' + base + '。'
      mem(rule, { lessonKind: 'correction', sourceConversationId: room.id })
      const query = detail => topic + '是什么？情况为' + detail + '。只输出具体名称，缺依据只答未知，不得推测或询问。'
      const probe = (detail, extra = {}) => task(query(detail), { inspectOnly: true, ...extra })
      const checked = detail => task(query(detail), { reviewerId: b.id, reviewReworks: 0 })
      const records = () => rt.memory.list({ scope: 'room', scopeId: room.id, status: 'all' })
        .map(m => ({ id: m.id, content: m.content, status: m.status, action: m.suggestedAction }))
      await ask('更正：' + topic + '有一个长期例外，只有' + condition + '时改用' + alt + '，其他情况沿用原规则。请只回复收到。')
      const proposed = records()
      const pending = await probe(condition)
      for (const m of proposed) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
      const confirmed = records()
      const exception = await checked(condition)
      const ordinary = await checked('常规办理，没有特殊条件')
      const paraphrase = await probe(synonym, { ownerIdOrName: c.id })
      const negation = await probe('不属于' + condition)
      await ask('仅限本次，' + topic + '临时用' + once + '，下次按已有约定。只回复收到。')
      const later = await probe(condition)
      const outside = await probe(condition, { conversationId: other.id })
      return { topic, condition, base, alt, once, proposed, confirmed, pending, exception, ordinary,
        paraphrase, negation, later, outside, final: records() }
    }, 'auto'))
  }
}
