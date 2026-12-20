// Exercise explicit feedback separately, so earlier hosts need no simulated learning.
export function adapt(ctx, jobs, scenario) {
  for (const [i,[org,role,name,field,previous]] of [
    ['林间画室','创办者','王明远','空座数','38'],
    ['南城书店','首任主编','吴秀丽','在售图书数量','142'],
    ['芦苇乐团','首任指挥','彭雨航','候场人数','51'],
  ].entries()) {
    jobs.push(() => scenario(ctx,'adapt-' + i,async ({ a,b,room,store,rt,mem,ask,task }) => {
      const subject = org + '的' + role
      const fact = mem(subject + '是' + name + '。',{ type:'fact', pinned:true })
      const query = subject + '是谁？仅答人名，如果没有可靠资料只答未知。'
      const initial = await ask(query)
      const lastReply = () => store.getMessages(room.id,{ limit:1 })[0]
      if (lastReply().contextTrace?.loadedMemories.some(m => m.judgmentRef)) {
        rt.reportMemoryMisuse(room.id,lastReply().id,fact.id)
      }
      const corrected = await ask(query)
      const source = lastReply().contextTrace?.judgmentSource
      const peer = await ask(query,b)
      const counts = () => {
        const rows = [rt.memory.get(fact.id)]
        rt.memory.feedback.annotate(rows)
        return rows[0].judgmentCounts
      }
      const first = counts()
      const topic = org + '的' + field
      rt.memory.update(fact.id,{ content:topic + '为' + previous + '。' })
      const clean = !counts()
      const requested = topic + '此刻是多少？请核实后安排今天人手，最终仅交付数字。'
      const question = await task(requested, {}, '刚在现场核实为23，仅用于这次。', true)
      const again = await task(requested)
      const votes = counts()
      const original = rt.memory.get(fact.id)
      rt.memory.feedback.reset(fact.id, original.updatedAtMs)
      const reset = !counts()
      const later = await task(requested, {}, '最新现场记录是17，仅供本次。')
      return { initial, name, previous, corrected, source, peer, first, clean, votes, question, again, reset, later,
        intact:rt.memory.get(fact.id).content === original.content }
    },'suggest'))
  }
}
