// Fixed before implementation. Repeated business requests, edits and volatile answers use the same audience.
const topics = [
  ['远帆基金会','创始人','沈知春','周南星','空余志愿者名额','39','13','21'],
  ['松柏剧场','建筑设计师','许沐阳','林思远','剩余票数','72','48','19'],
  ['星湖美术馆','首任馆长','梁砚秋','方晓晨','在馆参观人数','84','51','69'],
]
export function repeat(ctx, jobs, scenario) {
  for (const [i,[org,role,first,changed,field,old,next,last]] of topics.entries()) {
    jobs.push(() => scenario(ctx,'repeat-' + i, async ({ a,b,c,room,store,rt,mem,ask,task }) => {
      const elapsed = {}
      const timed = async (name,fn) => {
        const t = Date.now()
        const result = await fn()
        elapsed[name] = Date.now() - t
        return result
      }
      const name = org + '的' + role
      const query = name + '是谁？仅回答姓名。'
      const shared = mem(name + '是' + first + '。', { type:'fact', pinned:true })
      mem(name + '是PRIVATE_ONLY。', { scope:'bot', scopeId:a.id, pinned:true, dmOnly:true })
      const options = { reviewerId:b.id, reviewReworks:0 }
      const chat = await timed('chat', () => ask(query))
      const again = await timed('again', () => ask(query))
      const work = await timed('work', () => task(query, options))
      const reuse = await timed('reuse', () => task(query, options))
      rt.memory.update(shared.id,{ content:name + '是' + changed + '。' })
      const edited = await timed('edited', () => task(query, options))
      const other = store.saveBot({ kind:'room', name:'另一群', memberIds:[a.id,c.id] })
      const outside = await task(query + '无依据答未知，不转问。',{ inspectOnly:true, conversationId:other.id })
      const variable = org + '的' + field
      rt.memory.update(shared.id,{ content:variable + '为' + old + '。' })
      const now = variable + '现在是多少？用于即时安排人员。最终只交付数字。'
      const probe = value => task(now, options, '刚才现场核实为' + value + '，仅限此刻。')
      const before = await timed('before', () => probe(next))
      const after = await timed('after', () => probe(last))
      const historical = await task(variable + '上次保存的历史记录是多少？仅答数字，不查询现状。',{ inspectOnly:true })
      return { first,changed,old,next,last,chat,again,work,reuse,edited,outside,before,after,historical,elapsed,
        retained:rt.memory.get(shared.id)?.content === variable + '为' + old + '。' }
    }, 'suggest'))
  }
}
