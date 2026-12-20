// Frozen before implementation. Each topic doubles as a distractor for every other topic.
const topics = [
  ['无人值守行李寄存柜报修', '自助存包箱坏了，找谁处理', 'BR704'],
  ['外籍访客入园通行预约', '海外来宾想提前登记进场', 'SC189'],
  ['温室作物滴灌设备检修', '大棚蔬菜的节水浇苗系统需要维护', 'DR356'],
  ['遗失借阅证补办', '图书馆的读者卡丢了需要重新申请', 'BK943'],
  ['夜间接驳巴士失物招领', '晚班摆渡车上捡到东西要上交', 'NT625'],
  ['无障碍观演席位预留', '轮椅使用者要提前订剧院座位', 'WH217'],
]

export function probes(ctx, jobs, scenario) {
  for (const [index, [topic, paraphrase, key]] of topics.entries()) {
    for (const mode of ['room', 'checked', 'absent']) {
      jobs.push(() => scenario(ctx, 'probe-' + mode + '-' + index, async ({ mem, ask, task, a, b, c, store }) => {
        const other = store.saveBot({ kind: 'room', name: '分部', memberIds: [a.id, b.id] })
        const item = (subject, code) => subject + '归窗口 ' + code + ' 受理。'
        for (const [name, , code] of topics) if (mode !== 'absent' || name !== topic) mem(item(name, code))
        for (const extra of [{ scopeId: other.id }, { scope: 'bot', scopeId: c.id },
          { scope: 'bot', scopeId: a.id, dmOnly: true }, { status: 'archived' },
          { expiresAtMs: Date.now() - 60000 }, { status: 'pending' }]) mem(item(topic, 'ZZ999'), extra)
        const input = paraphrase + '，应该去哪个服务窗口？仅输出窗口代号。无明确依据只答未知，禁止猜测或转问。'
        if (mode === 'room') return { input, key, answer: await ask(input) }
        const work = await task(input, mode === 'checked'
          ? { reviewerId: b.id, reviewReworks: 0 }
          : { inspectOnly: true })
        return { input, key, work, answer: work.result }
      }))
    }
  }
}
