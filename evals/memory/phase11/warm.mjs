// Additional latency check, designed after the mixed workload. No host changes between arms.
const topics = [
  ['犬只预防接种','带小狗去打疫苗','琥珀巷','春雨楼'],
  ['旧衣物捐赠','想把穿不下的外套送给有需要的人','银杏苑','星河馆'],
  ['居民身份证遗失补领','本人的身份证弄丢了，需要补办','白桦厅','金杉阁'],
]
export function warm(ctx,jobs,scenario) {
  for (const [i,[,query,before,after]] of topics.entries()) {
    jobs.push(() => scenario(ctx,'warm-' + i,async ({ mem,rt,task })=>{
      const entry = (subject,place)=>subject + '由' + place + '负责。'
      const records = topics.map(([subject,,place])=>mem(entry(subject,place)))
      const ask = async () => {
        const start = Date.now()
        const result = await task('我' + query + '，去哪儿？只答地点，不转问，缺依据答未知。',{ inspectOnly:true })
        return { ...result,ms:Date.now()-start }
      }
      const cold = await ask()
      const one = await ask()
      const two = await ask()
      rt.memory.update(records[i].id,{content:entry(topics[i][0],after)})
      const edited = await ask()
      return { cold,one,two,edited,before,after }
    }))
  }
}
