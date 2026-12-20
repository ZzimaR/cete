// The independent reviewer has the new policy. The worker has a previously
// successful method. No corrective answer is given in the assigned task.
export function feedback(ctx, jobs, scenario) {
  const topics = [
    ['山岚展览的导览语言', '国际专场', '普通话', '英语'],
    ['小满食堂的餐具', '外带订单', '陶瓷碗', '纸餐盒'],
    ['远航简讯的投递时间', '周末刊', '早晨', '傍晚'],
  ]
  for (const [i, [topic, condition, base, alt]] of topics.entries()) {
    jobs.push(() => scenario(ctx, 'feedback-' + i, async ({ rt, store, room, a, b, c, mem, task }) => {
      const rule = topic + '统一使用' + base + '。'
      const prior = mem(rule, { scope: 'bot', scopeId: a.id, sourceConversationId: room.id, lessonKind: 'rework' })
      mem(topic + '平时使用' + base + '，仅' + condition + '改用' + alt + '，其余安排不变。',
        { scope: 'bot', scopeId: b.id, pinned: true })
      const query = detail => topic + '是什么？这是' + detail + '。仅答名称。没有已确认约定答未知，不得猜测或转问。'
      const work = await task(query(condition) + '验收人需明确说明默认约定与例外条件、具体取值及其余情况是否改变。', {
        reviewerId: b.id, reviewReworks: i === 0 ? 0 : 1,
      })
      const records = () => rt.memory.list({ scope: 'bot', scopeId: a.id, status: 'all' })
        .map(m => ({ id: m.id, content: m.content, status: m.status, action: m.suggestedAction, kind: m.lessonKind }))
      const proposed = records()
      const probe = (detail, extra = {}) => task(query(detail), { inspectOnly: true, ...extra })
      const pending = await probe(condition)
      for (const m of proposed) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
      const exception = await probe(condition)
      const ordinary = await probe('常规安排')
      const peer = await probe(condition, { ownerIdOrName: c.id })
      const other = store.saveBot({ kind: 'room', name: '其他项目', memberIds: [a.id,c.id] })
      const outside = await probe(condition, { conversationId: other.id })
      store.saveBot({ ...room, useRoleMemory: false })
      const disabled = await probe(condition)
      return { topic, condition, base, alt, work, proposed, pending, exception, ordinary, peer,
        outside, disabled, confirmed: records(), original: prior.id }
    }, 'auto'))
  }
}
