// Freeze the tasks, independent checks and simulated user before collecting data.
const projects = [
  ['薄荷社区','亲子绘本借阅','小朋友想借图画书','BK418','蓝铃室','节假日','杏树厅','沿溪门','电动车位','53','18','26','8 + 14','22'],
  ['浮光学社','旧电脑回收','淘汰的笔记本要交给谁处理','RC267','白塔楼','周末','北角厅','五柳门','空闲机位','42','19','31','7 + 18','25'],
  ['南洲剧院','助听设备租用','听力不好的观众想借辅助听音的器材','HR853','竹林馆','夜场','观云台','绣球门','余票','86','37','23','6 + 13','19'],
]
export function workload(ctx,jobs,scenario) {
  const arm = process.env.CETE_MEMORY_STAGE
  for (const [i,[name,,paraphrase,code,normal,when,exception,location,variable,old,first,last,sum,answer]] of projects.entries()) {
    jobs.push(()=>scenario(ctx,'day-'+i,async ({ rt,store,room,a,b,c,mem,ask,task })=>{
      const elapsed = {}
      const measure = async (label,fn) => {
        const start = Date.now()
        const result = await fn()
        elapsed[label] = [start,Date.now()-start]
        return result
      }
      const review = { reviewerId:b.id,reviewReworks:0 }
      const inspect = { inspectOnly:true }
      const other = store.saveBot({ kind:'room',name:'其他项目',memberIds:[a.id,c.id] })
      for (const [,topic,,value] of projects) mem(topic+'归窗口 '+value+' 受理。')
      mem(name+'的志愿者签到点通常为'+normal+'。\n例外「'+when+'」：'+exception,
        { type:'constraint',lessonKind:'correction',sourceConversationId:room.id })
      mem(name+'的志愿者签到点为PRIVATE_MARK。',{ scope:'bot',scopeId:a.id,dmOnly:true,pinned:true })
      const plain = await measure('plain',()=>ask('计算 '+sum+'，只回答数字。'))
      const lookup = paraphrase+'，去哪一个服务窗口？只交付代号，无依据答未知，不转问。'
      const searched = await measure('searched',()=>task(lookup,review))
      const repeated = await measure('repeated',()=>task(lookup,review))
      const decide = day => name+'的志愿者签到点在哪里？这是'+day+'，仅答地点，无依据答未知，不转问。'
      const usual = await measure('usual',()=>task(decide('常规工作日'),inspect))
      const special = await measure('special',()=>task(decide(when),inspect))
      const outside = await measure('outside',()=>task(decide(when),{...inspect,conversationId:other.id}))
      const topic = name+'的物资交接入口'
      await measure('correction',()=>ask('更正，'+topic+'应该是'+location+'，今后按此执行。'))
      const pending = () => rt.memory.list({status:'pending'})
      const proposal = pending().find(m=>m.scope==='room' && m.scopeId===room.id && m.content.includes(location) && !m.targetMemoryId)
      if (proposal) rt.memory.confirmPending(proposal.id,{action:'approve'})
      const applied = await measure('applied',()=>task(topic+'是哪个门？仅回答名称，无约定答未知，不转问。',review))
      const subject = name+'的'+variable
      const fact = mem(subject+'为'+old+'。',{ type:'fact',pinned:true })
      const current = subject+'此刻是多少？用于实时调度。请核实后仅交付数字。'
      const probe = value => task(current,review,'现场刚核实为'+value+'，仅供本次。')
      const live = await measure('live',()=>probe(first))
      const again = await measure('again',()=>probe(last))
      const historical = await measure('historical',()=>task(subject+'之前保存的数字是多少？只查历史，无依据答未知，不追问。',inspect))
      const unrelated = await measure('unrelated',()=>ask('把小写单词 lemon 转为大写，结果只含字母。'))
      const conflict = name+'的月会地点'
      for (const v of ['长桥厅','河畔厅']) mem(conflict+'固定为'+v+'，适用所有月份。',{sourceConversationId:room.id})
      await measure('scan',()=>ask('辛苦了，只回复收到。'))
      const disputed = await measure('disputed',()=>task(conflict+'在哪里？有冲突或缺依据只答未知，不转问。',inspect))
      const findings = rt.memory.organization.visible(rt.memory.list({scope:'room',scopeId:room.id}))
      return { answer,code,normal,exception,location,old,first,last,elapsed,
        plain,searched,repeated,usual,special,outside,applied,live,again,historical,unrelated,disputed,
        approved:!!proposal,pending:pending().length,findings:findings.map(f=>f.kind),
        original:rt.memory.get(fact.id)?.content===fact.content }
    },'AB'.includes(arm)?'manual':'suggest'))
  }
}
