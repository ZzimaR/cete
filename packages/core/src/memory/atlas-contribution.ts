import type { Claim, Projection } from './atlas-decision.ts'
import type { Benefit, CandidateFact } from './atlas-utility.ts'
import type { AtlasQuery, Passage } from './atlas.ts'

// Interruptibility is determined without access to the recalled fact. A
// retrieved task is never itself evidence that the user is available.
export function opportunity(text: string) {
  if (/\b(?:busy|driving|in a meeting|do not disturb|no reminders?)\b/i.test(text)) return 'blocked'
  if (/\b(?:remind me|today.s (?:schedule|plans)|what.s due)\b/i.test(text)) return 'asked'
  if (/别打扰|在开车|开车中|正在驾驶|忙得|没空|晚点再聊|回头再聊|等.{0,5}再聊|正在.{0,5}(?:开会|上课|汇报|考试)|考场|急诊|抢救|出事了|崩溃|很难过|伤心|先不聊|先别|只想|别提醒|不要提醒/u.test(text)) return 'blocked'
  if (/提醒|今天.{0,10}(?:安排|有事|该做|要做|有什么|到期|忘了)|日程|待办/u.test(text)) return 'asked'
  if (/怎么|什么|哪[个天位]|谁|多少|几[次个点]|推荐|能不能|是不是|[?？]|帮我|给我|翻译|写一|继续|接着|只聊/u.test(text) || text.length>90) return 'focused'
  if (/^(?:good morning|morning|hello|hi there)\b/i.test(text)) return 'break'
  if (/^早|早安|起床|睡醒|刚醒|出门|出发|上班|下班|到家|刚到|到了|休息|歇|闲|喝茶|喝咖啡|坐下|喘口气|吃完|收拾好|回来了/u.test(text)) return 'break'
  return 'social'
}

// A recall request is different from a request for advice. A punctuation
// mark alone does not authorize a personal assertion.
export function purpose(text:string) {
  if (!/\p{Script=Han}/u.test(text) && /[a-z0-9]/i.test(text)) return 'recall'
  if(/之前|过去|说过|记得|上次|上回|前几|原来|还记|到底|当时|最[早后新]|后来|以前|第一次|多少|几[件次笔年天月号]|是什么|哪[一天个里家位]|来着|记不清|有没有|我.{0,9}(?:改了|喜欢|决定了|选了|买的|用的)/u.test(text))return 'recall'
  if(/该|想|打算|准备|要|考虑|建议|决定|约|选|买|带|送|安排|计划|犹豫|推荐|继续|试试|检查|纠结|合适|拿不准|能不能|是不是|帮|提醒|担心|答应/u.test(text))return 'decision'
  return 'social'
}

export function ownership(source:string) {
  if (/(?:昨晚|昨天|前天|之前|上次|当时).{0,5}(?:说|讲|提到|告诉)|(?:小说|故事|台词|转述|举例|比如说)/u.test(source)) return 'unverified'
  if (/提醒我|我(?:自己)?(?:得|要|应该|想|打算)|我(?!的?(?:朋友|室友|同事|同学|邻居|家人|爸|妈|哥|姐|弟|妹)).{0,6}(?:答应|约了|要去|要给|得|要交|必须|准备|负责|要带|陪)|别让我忘/u.test(source)) return 'personal'
  if (/(?:他|她|同事|朋友|邻居|室友|亲戚|同学|爸|妈|姐|哥|弟|妹).{0,10}(?:明天|后天|下周|要去|安排|要做|说他|说她)|(?:告诉我|听说|据说)/u.test(source)) return 'thirdParty'
  if (/约好|去|答应|说好|说定|记得|提醒|必须|截止|到期|得带|要交|交付|取|领取|预约|复查|生日|纪念日/u.test(source)) return 'personal'
  return 'unverified'
}

const nextAction=/要|得|准备|打算|检查|担心|想买|想吃|想去|想试|犹豫|纠结|决定|提醒|忘|接着|继续|又|还是|再来|还没/u
const qualified=/不能|过敏|忌|不吃|禁|不喜欢|怕|偏好|担心|必须|答应|别忘|要带|提醒|约好/u
const normalize=(s:string)=>s.replace(/[\s，。,!?！？、；;]/gu,'').toLowerCase()

// A cheap leave-one-out approximation at serving time. Explicit lookups
// preserve all distinct witnesses. Incidental history must change a live
// choice or resume a thread. Count coverage after removing duplicate text.
export function marginal(q:AtlasQuery, rows:CandidateFact[], reasons:Map<Claim,Benefit>, aggregate:boolean) {
  const retained=new Set<Claim>()
  const seen=new Set<string>()
  const audit=new Map<Claim,string>()
  const current=normalize([q.text,...(q.tail??[]).map(t=>t.user)].join(' '))
  const task=opportunity(q.text)
  const goal=purpose(q.text)
  for(const row of rows){
    const {claim:c,semantic,lexical}=row
    const use=reasons.get(c)
    if(!use||use==='none')continue
    const value=normalize(c.text)
    const key=JSON.stringify([c.role,c.owner,c.field,value])
    const reason=(()=>{
      if(use==='due')return 'schedule'
      if(!value)return
      if(aggregate)return 'aggregate'
      if(use==='field'||use==='support')return use
      if(goal==='recall'||goal==='decision'||task==='asked')return use
      if(use==='lookup' && (task==='focused'||c.role==='assistant'))return use
      if(task==='blocked'||current.includes(value)||seen.has(key))return
      if(q.delivered?.has(c.seq))return
      if((q.tail??[]).some(t=>normalize(t.assistant??'').includes(value)))return
      // A short literal subject is itself a navigational query.
      if(/^[\p{Script=Han}a-zA-Z0-9]{3,14}$/u.test(q.text)&&value.includes(normalize(q.text)))return 'topic'
      if(use==='constraint' && (nextAction.test(q.text)||task==='focused'))return 'constraint'
      if((semantic&&lexical||qualified.test(c.text))&&nextAction.test(q.text))return 'continuation'
      if(task==='focused' && semantic && lexical)return 'focused'
      return
    })()
    if(reason){retained.add(c);seen.add(key);audit.set(c,reason)}
  }
  // A support sentence is not an independent reason to surface a record.
  const primary=new Set([...retained].filter(c=>reasons.get(c)!=='support').map(c=>c.seq))
  for(const c of retained)if(reasons.get(c)==='support'&&!primary.has(c.seq)&&!aggregate){
    if(!primary.size||goal==='social'&&!rows.some(x=>x.claim===c&&x.semantic&&x.lexical)){
      retained.delete(c);audit.delete(c)
    }
  }
  return {retained,audit}
}

// Verify exact source slices on the last boundary before rendering. Never
// collapse roles or let a stale span authenticate an entire message.
export function attest(p:Passage, view:Projection, now:number) {
  if(p.at>now||!view.claims.length)return false
  for(const role of ['user','assistant'] as const){
    const raw=p[role]??'', rendered=view[role]??''
    let end=0,whole=true
    const parts:string[]=[]
    for(const c of view.claims.filter(c=>c.role===role)){
      if(c.private||c.seq!==p.seq||c.at!==p.at||c.start<end||c.end<=c.start||c.end>raw.length||
         raw.slice(c.start,c.end)!==c.text)return false
      whole=whole&&!raw.slice(end,c.start).trim()
      end=c.end
      parts.push(c.text)
    }
    if(rendered!==parts.join('\n')&&!(whole&&rendered===raw&&!raw.slice(end).trim()))return false
  }
  return !!view.user
}

