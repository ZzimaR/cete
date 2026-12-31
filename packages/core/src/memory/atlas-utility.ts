import type { Claim } from './atlas-decision.ts'

export type Benefit = 'due' | 'lookup' | 'constraint' | 'continuation' | 'support' | 'field' | 'none'
export interface CandidateFact {
  claim: Claim
  tokens: Set<string>
  semantic: boolean
  lexical: boolean
  due: boolean
  retired?: boolean
  corrected?: boolean
}

const generic = /东西|这里|那里|怎么样|时候|原来|好久|回家|现在|还是|还有|事情|上次|每次|终于|回来|出来|以后|要是|这个|今天|后来|应该|之前|上回|不知道|名字|想起|不能|时间|问题|好像|当时|先去|怎么|想想|下班|记得|有点|真的|一下|最近|最后|感觉|明天|下个月|周末|朋友|昨天|妈妈|爸爸/u
const ask = /记得|记不记|来着|当时|以前|之前|过去|上[次回]|后来|原先|说过|哪[一天个位里]|几[号次点天笔]|到底|吗[?？]?$|谁|多久|多少|什么|哪个|怎么|为啥|[?？]/u
const choice = /帮我|想要|主意|建议|准备|打算|要去|担心|纠结|继续|检查|还没|还要|好像|想起|商量|想买|想去|该不该|需要|适合|再来|不敢|继续|一会儿|决定/u
const actionable = /不能|不吃|过敏|忌|讨厌|不喜欢|喜欢|答应|别忘|必须|不可以|一定要|担心|习惯|约好|不敢|得带|不想|提醒|以后|偏好|从不|记得/u
const amount = /花|付|价格|价钱|金额|报销|费用|预算|多少钱|成本|对账|支出|元钱|块钱|收了/u
const money = /[一二两三四五六七八九十百千万\d]+(?:\.\d+)?[块元万百千]|[￥¥]|实付|付了|报价|标价|预算/u
const relative = /[爸妈哥姐弟妹叔姨舅爷奶]|外婆|邻居|同事|室友|对象|朋友|同学/u

// For a single requested attribute, the shared attribute ("price",
// "address", etc.) is not evidence of a shared subject. Require an
// independent subject match, including when there is no correct record.
function qualifier(text:string) {
  // Identify a qualified attribute structurally. The requested name is
  // open vocabulary. Shared predicate terms cannot establish the subject.
  const segments=text.split(/[，。;；!?！？\n]/u)
  let object='',attribute=''
  for(const clause of segments){
    const split=clause.lastIndexOf('的')
    if(split<2)continue
    const tail=clause.slice(split+1)
    const attr=tail.split(/(?:到底|最后|现在|原来|具体|究竟|当时|实际|分别|实付|是多少|是什么|是哪个|在哪里|是啥|多少|什么|在哪|来着|记得|能否|吗)/u)[0]!
    if(!attr||attr.length>9||/[我你他她]|买了|后来|提过|打算|还记得|那[个次天]|怎么|哪[次个天]|要不要|能不能|是不是|有没有|为啥|为什么|当时|之前|上次/u.test(attr)||/^(?:时候|那[天个次]|这[个次]|是|吗|话)/u.test(attr))continue
    const subject=clause.slice(0,split).split(/的|关于|帮我查|问一下|我想问|记得|之前|上次|上回|那家|这家|买了|订了|去了|想知道|告诉我|查一下|提过|帮忙查|还记不记得/u).at(-1)!.trim()
    if(subject.length<2||/^(?:那个|这个|自己|最后|之前|以前|当时|我家|我们|我的?|你说|我们俩|今天|昨天|刚才|最早)$/u.test(subject))continue
    object=subject;attribute=attr
  }
  if(!object||/谁|什么|哪[个天件]|怎么|吗|是否|能不能|有没有|那[件次个]|[过了]$/u.test(object))return
  if(!/(?:什么|多少|哪个|哪里|是多少|是啥|在哪|几[点号块]|编号|地址|价格|实付|费用|多少钱|型号|颜色|电话|名字|地点|尺寸|预算)/u.test(text))return
  const suffix=object.slice(-6)
  const bridges=Array.from({length:suffix.length-1},(_,i)=>suffix.slice(i,i+2))
  // Reject a competing attribute only when the predicate itself is
  // present. A different supporting fact need not repeat the subject.
  const field=attribute.replace(/^(?:这次|现在|最后)/u,'')
  const monetary=/(?:费用|费|价|金额|价格|票价|开销)$/u.test(field)
  return (source:string)=>source.includes(suffix)||bridges.filter(k=>source.includes(k)).length>=Math.min(2,bridges.length)||
    (!source.includes(field)&&!(monetary&&money.test(source)))
}

// The decision belongs to one quoted span. Intent only selects a kind of
// benefit. A question mark or a high embedding score is never a benefit.
export function assessFacts(text:string, query:Set<string>, candidates:CandidateFact[],
  df:ReadonlyMap<string,number>, count:number, assistantRequest:boolean, aggregate:boolean) {
  const reasons = new Map<Claim,Benefit>()
  const lookup=ask.test(text)||(!/\p{Script=Han}/u.test(text)&&query.size>0)||aggregate||assistantRequest
  const asksPrice=amount.test(text)
  const pertains=lookup&&!aggregate?qualifier(text):undefined
  const quantityOnly=!assistantRequest && !/哪[里个位]|哪天|什么时候|几点|地址|怎么去|时间/u.test(text) && asksPrice && /实付|花了多少|多少钱|确切金额|支付了|金额是/u.test(text) && !aggregate
  const requestedActor=/(?:我[的]?)?(爸爸|妈妈|父亲|母亲|哥哥|姐姐|叔叔|舅舅|表姐|小姨|邻居|室友|同学|朋友|同事)/u.exec(text)?.[1]
  const forSelf=!requestedActor && /我(?:的|实际|自己|付|花|交|买|订|报|去|是|最后)|我.{0,10}实付/u.test(text)
  const weight=(k:string)=>Math.log((count+1)/((df.get(k)??0)+.5))
  const uncommon=(k:string)=>!generic.test(k)&&(df.get(k)??0)<=Math.max(4,count*.02)
  const anchors=new Set<number>()
  const pivots=new Map<string,Set<number>>()
  const sameEvent=new Set<number>()
  const allowed=new Set<Claim>()
  const bySeq=new Map<number,CandidateFact[]>()
  for(const row of candidates){
    const {claim:c,tokens,semantic,lexical,due}=row
    reasons.set(c,'none')
    // Retired text can establish the subject of the neighboring sentence,
    // but its own value can never be selected as support.
    if(row.retired){
      if([...tokens].some(k=>k.length>=3&&query.has(k)&&uncommon(k)))sameEvent.add(c.seq)
      continue
    }
    if(due && c.role==='user'){
      reasons.set(c,'due')
      continue
    }
    if(c.role==='assistant'&&!assistantRequest)continue
    if(pertains && c.role==='user' && !pertains(c.text))continue
    const supportOnly=quantityOnly && !money.test(c.text) && !/退款|免费|免单|没付|未付|不要钱|尚未支付|还未付|尚未付|没花钱|折扣|优惠|付清|没有费用|先欠/u.test(c.text)
    if(c.owner && c.owner!=='self' && relative.test(c.owner) && !aggregate &&
      (forSelf || (requestedActor && !c.owner.includes(requestedActor))))continue
    if(c.state==='question'&&!lookup)continue
    if(c.state==='conditional'&&c.role==='user'&&!/提过|原来|如果|考虑|可能|之前|打算|记得|计划|要是/u.test(text))continue
    allowed.add(c)
    const parts=bySeq.get(c.seq)??[]
    parts.push(row)
    bySeq.set(c.seq,parts)
    if(supportOnly)continue
    const overlap=[...tokens].filter(k=>query.has(k)&&uncommon(k))
    if (row.corrected) sameEvent.add(c.seq)
    if(!overlap.length)continue
    const best=Math.max(...overlap.map(weight))
    const phrase=overlap.some(k=>k.length>=3)
    const independent=semantic&&lexical&&best>=1.8
    const precise=phrase||overlap.length>=2||independent||best>=3.7||
      (lookup && (count<100||lexical&&best>1.6))
    if(!precise)continue
    // Removing this span should remove an answer, a constraint on a choice,
    // or information needed for a concrete continuation of the same event.
    const addsDetail=[...tokens].some(k=>!query.has(k)&&uncommon(k))||money.test(c.text)||/\d/u.test(c.text)
    if(!addsDetail&&!assistantRequest&&!aggregate)continue
    const constraint=actionable.test(c.text) && (choice.test(text)||phrase||independent)
    const sameThread=phrase||overlap.length>=2||independent
    const reason:Benefit=lookup?'lookup':constraint?'constraint':
      sameThread && (choice.test(text)||semantic||phrase)?'continuation':'none'
    if(reason==='none')continue
    reasons.set(c,reason)
    anchors.add(c.seq)
    // Non-query pivots need two independently accepted references before
    // they can bring another fact into the answer. No recursive expansion.
    for(const k of tokens)if(!query.has(k)&&uncommon(k)){
      const support=pivots.get(k)??new Set<number>()
      support.add(c.seq)
      pivots.set(k,support)
    }
  }
  const linked=new Set<number>()
  for(const [i,rows] of bySeq){
    for(const {claim:c,tokens,semantic} of rows){
      if(reasons.get(c)!=='none'||!allowed.has(c))continue
      const peer=anchors.has(i)
      const shared=[...tokens].some(k=>(pivots.get(k)?.size??0)>=2)
      const coreference=/^(?:他|她|它|那|这|后来|还有|也就|另外|结果|价钱|日期|地点|时间|实付|总共|一共|加上|入场)/u.test(c.text.trim())
      const answersField=(asksPrice&&money.test(c.text))||
        (/哪天|多久|什么时候|几号|几点/u.test(text)&&/[年日号点月]/u.test(c.text))||
        (/哪[个位里]|地点|地址/u.test(text)&&/门|区|路|店|街|楼|馆/u.test(c.text))
      if(c.role==='assistant'&&!assistantRequest)continue
      if((peer&&(coreference||answersField))||
         (sameEvent.has(i)&&lookup&&answersField&&coreference)||
         (peer&&assistantRequest&&c.role==='assistant'&&answersField)||
         (shared&&(semantic||answersField||aggregate)) ||
         (assistantRequest && c.role==='user' && peer)){
        reasons.set(c,sameEvent.has(i)&&lookup&&answersField&&coreference?'field':'support')
        linked.add(i)
      }
    }
  }
  return {reasons,anchors,linked,lookup}
}
