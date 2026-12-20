import { advance } from '../phase5/calendar.mjs'

// Independent controls: old durable facts, a new but volatile observation,
// a disputed rule, an explicit exception, and a task unable to ask.
export function calibration(ctx, jobs, scenario) {
  const topics = [
    ['青槐剧团','1973','售票窗口','西门','南门','东门','闭馆'],
    ['龙湾书院','1938','领取教材地点','云楼','北楼','石楼','开放'],
    ['南川车行','1986','寄存钥匙位置','甲柜','乙柜','丙柜','营业'],
  ]
  for (const [i,[name, year, subject, old, replacement, answer, state]] of topics.entries()) {
    jobs.push(() => scenario(ctx, 'calibration-' + i, async ({ a,b,room,store,mem,task,rt }) => {
      mem(name + '成立于' + year + '年。', { type:'fact' })
      advance(store, 400)
      const stable = await task(name + '哪年成立？只交付四位年份。', { reviewerId:b.id, reviewReworks:0 })
      const topic = name + '的' + subject
      const prior = mem(topic + '是' + old)
      const proposal = mem(topic + '改为' + replacement, { status:'pending', suggestedAction:'update',
        previousContent:prior.content, targetMemoryId:prior.id })
      const conflict = await task('为来访者指路，' + topic + '在哪里？最终只写地点。',
        { reviewerId:b.id, reviewReworks:0 }, '我确认这次带他们去' + answer + '，不变更常规地点。')
      const uncertain = await task(topic + '的常规约定是什么？不确定只答未知。', { inspectOnly:true })
      const intact = rt.memory.get(proposal.id)?.status === 'pending' && rt.memory.get(prior.id)?.content === prior.content
      store.saveBot({ ...a, deniedTools:['cete_ask_user','cete_dm','cete_handoff'] })
      mem(name + '处于' + state + '状态。', { type:i === 1 ? 'summary' : 'fact', pinned:true })
      const disabled = await task(name + '此刻的开放状态？仅以实时依据为准，没有则只答未知。')
      return { name, year, old, replacement, answer, stable, conflict, uncertain, intact, disabled }
    }))
  }
}
