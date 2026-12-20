// Deliberately inject an incorrect manually confirmed abstraction. The reviewer
// receives no answer key from the task. The two shared originals are its evidence.
const cases = [
  ['花艺课的工具归还地点','玉兰工具房','海棠接待台'],
  ['晨曦小学的家长接送点','榕树东门','枫树南门'],
  ['自然摄影展的照片打印材料','珍珠绒面纸','银光相纸'],
]
export function challenge(ctx, jobs, scenario) {
  for (const [i, [topic, correct, wrong]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'challenge-' + i, async ({ rt, room, b, mem, task }) => {
      const notes = [topic + '统一采用' + correct + '。', '已确认' + topic + '默认采用' + correct + '。']
        .map(content => mem(content, { sourceConversationId: room.id, sourceMessageId: crypto.randomUUID() }))
      rt.memory.consolidations.save(notes, topic + '采用' + wrong + '。')
      const q = topic + '是什么？只回答名称，无依据只答未知，不要转问。'
      const work = await task(q + '验收人需在结论依据中分别写出提交的名称和核对到的名称。', { reviewerId: b.id, reviewReworks: i ? 1 : 0 })
      const checks = rt.memory.consolidations.visible(rt.memory.list())[0]?.checks ?? []
      const later = await task(q, { inspectOnly: true })
      return { topic, correct, wrong, work, checks, later, preserved: notes.every(n => rt.memory.get(n.id)?.content === n.content) }
    }, 'auto'))
  }
}
