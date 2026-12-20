// Exercise the actual model draft and confirm only after checking its default.
// No generated text is substituted when the draft is missing or incorrect.
const cases = [
  ['音乐节嘉宾签到处','海棠厅','持记者证','媒体中心','轮椅通行','无障碍入口'],
  ['竹器样品包装','瓦楞纸盒','邮寄海外','木箱','同城自提','布袋'],
  ['陶艺课程报名渠道','青云小程序','亲子班','社群接龙','公益专场','服务台'],
]

export function synthesis(ctx, jobs, scenario) {
  for (const [i, [topic, base, when, alt, more, extra]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'synthesis-' + i, async ({ rt, mem, store, room, ask, task, a, b }) => {
      const other = store.saveBot({ kind: 'room', name: '外部群', memberIds: [a.id,b.id] })
      const inputs = [topic + '通常用' + base + '。\n例外「' + when + '」：' + alt,
        '确认' + topic + '默认采用' + base + '。\n例外「' + more + '」：' + extra]
      const refs = inputs.map(content => {
        const { id, updatedAtMs } = mem(content, { sourceMessageId: crypto.randomUUID(), lessonKind: 'correction', sourceConversationId: room.id })
        return { id, updatedAtMs }
      })
      const summary = await rt.draftConsolidation(refs)
      const approved = summary.includes(base) && ![alt, extra].some(k => summary.includes(k))
      if (approved) rt.memory.consolidations.save(refs, summary)
      const query = detail => topic + '是什么？当前为' + detail + '。只答具体名称，没有依据只答未知，不推测或转问。'
      const chat = await ask(query('一般情况'))
      const checked = await task(query(when), { reviewerId: b.id, reviewReworks: 0 })
      const second = await task(query(more), { inspectOnly: true })
      const outside = await task(query(more), { inspectOnly: true, conversationId: other.id })
      const originals = refs.every((ref, j) => rt.memory.get(ref.id).content === inputs[j])
      rt.memory.archive(refs[1].id)
      const after = await task(query(when), { inspectOnly: true })
      return { topic, base, alt, extra, summary, approved, originals, chat, checked, second, outside, after }
    }))
  }
}
