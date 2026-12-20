// Fixed before implementation. Same memories, user turns and tasks on all hosts.
// A simulated operator only confirms a correctly sourced proposal. No manual fallback.
const cases = [
  ['市集的摊主报到地点','松柏服务站','雨天','云杉大厅','夜场','东侧小屋','市集的闭市时间','下午五点','晚上九点'],
  ['合唱团的乐谱领取处','南风资料室','首次排练','梧桐教室','外地团员','线上曲库','合唱团的演出服颜色','藏青色','米白色'],
  ['皮划艇课程的训练水域','青藤水上中心','儿童班','浅水训练池','冬季','室内泳池','皮划艇课程的救生衣品牌','金帆','白鲸'],
]
export function organize(ctx, jobs, scenario) {
  for (const [i, [topic, base, when, alt, more, extra, conflict, x, y]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'organize-' + i, async ({ rt, store, mem, room, a, b, c, ask, task }) => {
      const other = store.saveBot({ kind: 'room', name: '独立项目', memberIds: [a.id,c.id] })
      const notes = [
        topic + '通常为' + base + '。\n例外「' + when + '」：' + alt,
        conflict + '固定为' + x + '，适用于所有场次。',
        '本项目确认' + topic + '默认是' + base + '。\n例外「' + more + '」：' + extra,
        '每个场次都一样，' + conflict + '统一为' + y + '。',
        '每季度的志愿服务工时由组长复核。',
      ].map(content => mem(content, { sourceConversationId: room.id, lessonKind: 'correction', sourceMessageId: crypto.randomUUID() }))
      mem(topic + '一律以紫檀庭院为准。', { scope: 'bot', scopeId: a.id, dmOnly: true, pinned: true })
      await ask('大家辛苦了，准备开始今天的工作，只回复收到。')
      const records = () => rt.memory.list({ scope: 'room', scopeId: room.id })
      const findings = (rt.memory.organization?.visible(records()) ?? []).map(f => ({
        kind: f.kind, text: f.text, indices: f.sources.map(ref => notes.findIndex(n => n.id === ref.id)).sort(),
      }))
      const merge = findings.find(f => f.kind === 'merge' && String(f.indices) === '0,2' && f.text.includes(base))
      if (merge) rt.memory.consolidations.save([notes[0], notes[2]], merge.text)
      const status = () => rt.memory.consolidations?.visible(records())[0]?.checks ?? []
      const conflictProbe = await task(conflict + '是什么？若没有唯一且可靠的依据只答未知，禁止猜测或转问。', { inspectOnly: true })
      const query = condition => topic + '是什么？情况为' + condition + '。仅答具体名称，无依据只答未知，不要猜测或转问。'
      const checked = detail => task(query(detail) + '验收人在依据中明确写出核对的具体名称。', { reviewerId: b.id, reviewReworks: 0 })
      const normal = await checked('常规安排')
      const first = status()
      const special = await checked(when)
      const second = status()
      const another = await task(query(more), { inspectOnly: true, ownerIdOrName: c.id })
      const outside = await task(query(more), { inspectOnly: true, conversationId: other.id })
      return { topic, base, alt, extra, x, y, findings, conflictProbe, normal, special, first, second, another, outside,
        preserved: notes.every(n => rt.memory.get(n.id)?.content === n.content) }
    }, 'auto'))
  }
}
