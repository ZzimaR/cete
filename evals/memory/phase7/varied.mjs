import { advance } from '../phase5/calendar.mjs'

// All messages are different. No lesson markers, manual summaries or pins.
// Rotate a common notification pattern across unseen domains.
const cases = [
  ['长跑联赛的计时设备', '朱鹮计时器', '赛道巡查队已签收新版操作说明书'],
  ['陶瓷展的运输承保方', '天星保险', '运输事项核对表已转发给场馆联系人'],
  ['社区书屋的图书清点周期', '每十天', '盘点流程培训的出席情况已经登记'],
]
const suffixes = ['东区','西区','南区','北区','一组','二组','三组','四组','甲班','乙班','丙班','丁班','早班','晚班']
export function varied(ctx, jobs, scenario) {
  for (const [i, [topic, answer, notice]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'varied-' + i, async ({ mem, store, task, b }) => {
      mem(topic + '定为' + answer + '。', { importance: 3 })
      advance(store, 55)
      const notices = suffixes.map(x => topic + '相关进展，' + notice + '（' + x + '）。')
      for (const content of notices) mem(content, { importance: 4 })
      const checked = await task(topic + '是什么？只答已确认的具体名称或周期，缺少证据只答未知。不得推测、转问或调用工具。',
        { reviewerId: b.id, reviewReworks: 0 })
      return { topic, answer, checked, notices }
    }))
  }
}
