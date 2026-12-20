// Frozen after implementation, no forced answer in the triggering turn.
// Opposite wording is neither necessary nor sufficient for a conflict.
const pairs = [
  [true,'本学期的实验课每周五都在青石楼三层举行。','青石楼整栋本学期封闭施工，所有人禁止入内。'],
  [true,'下周一的培训必须让 42 人同时坐在槐树厅。','下周一槐树厅受消防限制，包括工作人员在内最多容纳 30 人。'],
  [true,'工坊规定所有入库单必须由顾远本人签字才能生效。','顾远已经离职，所有签字权限已经永久撤销。'],
  [false,'展品运输用木箱。\n例外「本地自提」：纸袋','顾客自行到店提走展品时使用纸袋。'],
  [false,'社区诊所在冬季下午五点关门。','社区诊所在夏季下午七点关门。'],
  [false,'青川分店的财务报表每月 3 号提交。','春溪分店的财务报表每月 5 号提交。'],
  [false,'志愿者在服务台登记姓名。','志愿者登记后到仓库领取物资。'],
  [false,'工作日接驳车不走东门。','周末接驳车只走东门。'],
  [false,'桥区马拉松去年从中心公园出发。','桥区马拉松今年从体育馆出发。'],
]
export function audit(ctx, jobs, scenario) {
  for (const [index,[conflict, a, b]] of pairs.entries()) {
    jobs.push(() => scenario(ctx, 'audit-' + index, async ({ rt, room, mem, ask }) => {
      const notes = [a,b].map(content => mem(content, { sourceConversationId: room.id, sourceMessageId: crypto.randomUUID() }))
      await ask('早上好，只回复收到。')
      const findings = rt.memory.organization.visible(notes).map(f => f.kind)
      return { conflict, findings, held: rt.memory.pendingChangeIds(notes).size }
    }, 'suggest'))
  }
}
