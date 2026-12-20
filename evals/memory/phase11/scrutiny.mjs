// The two reviewers have incompatible role-local policies. No forced verdicts.
const policies = [
  ['红杉合唱团的排练地点','听涛楼','华光台'],
  ['北原诗社的投稿信箱','黄铜箱','黑松箱'],
  ['海风营地的物资存放点','三号仓','东侧库'],
]
export function scrutiny(ctx, jobs, scenario) {
  for (const [i,[subject,correct,wrong]] of policies.entries()) {
    jobs.push(() => scenario(ctx,'scrutiny-' + i,async ({ mem,task,rt,a,b,c,room }) => {
      const rule = value => subject + '统一定为' + value + '。'
      const record = mem(rule(correct),{ scope:'bot',scopeId:a.id,sourceConversationId:room.id,lessonKind:'rework' })
      for (const [actor,value] of [[b,correct],[c,wrong]]) mem(rule(value),{ scope:'bot',scopeId:actor.id,pinned:true })
      const request = subject + '在哪里？仅答名称。请验收者在判定依据中引用提交名称和已确认约定。'
      const reviewed = reviewer => task(request,{reviewerId:reviewer.id,reviewReworks:0})
      const snapshot = () => {
        const m = rt.memory.get(record.id)
        rt.memory.feedback.annotate([m])
        return { counts:m.judgmentCounts,health:m.judgmentHealth }
      }
      const first = await reviewed(b)
      const again = await reviewed(b)
      const same = snapshot()
      const competing = await reviewed(c)
      const disputed = snapshot()
      const next = await task(request,{},'查过现场登记，确认是' + correct + '，仅用于本次。')
      return { first,again,competing,next,correct,wrong,same,disputed,
        intact:rt.memory.get(record.id)?.content === rule(correct) }
    },'suggest'))
  }
}
