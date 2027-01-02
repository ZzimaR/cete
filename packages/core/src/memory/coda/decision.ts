import { englishStopWords } from './terms.ts'
import { attest, marginal, purpose } from './contribution.ts'
import { assessFacts, type CandidateFact } from './utility.ts'
import type { CodaQuery, Passage } from './corpus.ts'
import { codaIntent } from './evidence.ts'

// A claim is a slice of a particular source, never a synthesized assertion.
// Unknown subjects stay unknown. Only an explicit correction with one matching
// owner, field and subject can retire a previous value.
type Field = 'paid' | 'budget' | 'price' | 'place' | 'time' | 'other'
type State = 'conditional' | 'question' | 'plan' | 'closed' | 'reported'
export interface Claim {
  seq: number
  at: number
  role: 'user' | 'assistant'
  start: number
  end: number
  text: string
  owner: string
  state: State
  field: Field
  binding?: string
  revision: boolean
  private: boolean
}

const tentative = /假如|假设|要是|如果|也许|可能|我猜|大概|没准|说不定|不确定|没确定|好像|似乎|估计|或许/u
export const confidential = /\b(?:confidential|keep (?:this|it) private|do not share|don\x27t share)\b|保密|别.{0,4}(?:提起|外传|告诉|说出去)|不(?:想|要|准).{0,4}(?:提起|公开|外传|告诉)|仅限私聊/iu
const past = /原本|之前|当时|原来|以前|第一次|最早|曾经|上次|后来|变过|改过|先后|经过|更正/u
const revise = /^(?:correction|update|更正(?:一下)?|纠正(?:一下)?|说错了?|记错了?|改正|更新)[，,：: ]*/iu
const promptForAssistant = /你.{0,6}(?:说|讲|建议|提|推荐|答|教|算)|你给我|你当时|你之前|你上次/u
const audience = /(?:帮我|替我|我要|准备|直接|打算)?.{0,3}(?:发(?:给|到|往)(?:[^我]|我[的爸妈哥姐弟妹])|发(?:在)?(?:群里|朋友圈)|公开(?:发布|群|分享)|转发给|对外发布|群发)/u

export const forget = /^(?:请)?(?:忘记|忘掉|撤回|别再记住|删除记忆|(?:please )?(?:forget|withdraw)\b)[：:,， ]*(.+?)[。.!！]*$/iu
export function withdrawing(text: string) { return forget.test(text.trim()) }

function roomText(text: string) { return text.trim().replace(/^(?:@\S+\s+)*/u, '') }
export function roomForget(text: string) { return forget.exec(roomText(text))?.[1]?.trim() }
export function roomCorrection(text: string) {
  const message = roomText(text)
  if (revise.test(message)) return message.replace(revise, '').trim()
}

export function refusesHistory(text: string) {
  return /(?:不要|不用|不准|别|禁止).{0,5}(?:历史|记忆)|(?:仅|只)(?:按|根据|用|看|基于)(?:本次|本轮|以下|下面|这[段条次])|\b(?:(?:don['’]t|do not|never|without|ignore|no)\s+(?:(?:use|using|read|consult|refer to|look at|my|our|any|past|prior|previous|chat|saved|the)\s+){0,6}(?:history|memor(?:y|ies)|chats?|conversations?|messages?)|(?:only (?:use|consider|answer (?:from|based on))|(?:use|consider) only) (?:this|the current|the following)|(?:this|current) (?:message|turn) only)\b/iu.test(text)
}

export function restrictHistory(text: string) {
  const disabled = /(?:不要|不用|不准|别|禁止).{0,5}(?:历史|记忆|往事|翻旧账|提过去|提以前|提之前)|(?:仅|只)(?:按|根据|用|看|基于)(?:本次|本轮|以下|下面|这[段条次])/u
  return refusesHistory(text) || disabled.test(text) || (audience.test(text) && /帮我|替我|代写|文案|写|拟|公开|群发|转发/u.test(text))
}

// A named project is the subject. Never inherit an owner from a quoted
// statement, an unnamed project, or a person's name.
export function projectField(text: string) {
  const match = /^(?:记住[，,:： ]*|remember[: ]+)?((?:项目\s*[\p{L}\d_-]{1,24}|[\p{L}\d_-]{1,24}项目|project [a-z0-9_-]{2,32}))\s*(?:的)?\s*(交付日期|截止日期|负责人|地点|delivery date|deadline|owner|location)\s*(?:是|为|改为|改成|改到|[:：]|is\b)?\s*([^;；。!！?？,，\n]*?)[;；。.!！]*$/iu.exec(text.trim())
  if (!match || /说|引用|据说|如果|可能|或许|计划|取消|不是|不再|\b(?:if|said|might|not|maybe)\b/iu.test(text)) return
  return { subject: match[1]!.toLowerCase(), key: JSON.stringify([match[1]!.toLowerCase(), match[2]!.toLowerCase()]), value: match[3]!.trim() }
}

function claims(p: Passage,role: Claim['role']) {
  const source = p[role] ?? ''
  const result: Claim[] = []
  for (const match of source.matchAll(/[^。！？!?\n；;]+[。！？!?；;]*/gu)) {
    if (!match[0].trim()) continue
    const text=match[0].trimStart(), start=match.index + match[0].length - text.length
    const body=text.trim().replace(revise,'')
    const owner=/^(?:我自己|我)(?=的?(?:报|买|订|定|去|交|花|付|在|给|准备|上|选|打算|决定|已经|这|要|明|今天|实付))/u.test(body) ? 'self'
      : /^(?:我的?)?([\p{Script=Han}]{1,4}?)(?=报了?|买了|订了|花了|去了|实付|打算|准备|决定)/u.exec(body)?.[1] ?? ''
    const state: State=tentative.test(body)?'conditional':/[?？]$|吗$|是不是/u.test(body)?'question':
      /已取消|作废|办完了|已完成|不去了/u.test(body)?'closed':/打算|准备|还没|想要|计划|明天|后天|下周/u.test(body)?'plan':'reported'
    const value=/(实付|实收|预算|报价|标价|单价|地点|地址|日期|时间)(?:是|为|改为|改成|定在|[:：])?/u.exec(body)
    const field: Field=!value?'other':value[1]==='实付'?'paid':value[1]==='预算'?'budget':
      /标价|单价|报价/u.test(value[1]!)?'price':/地点|地址/u.test(value[1]!)?'place':
      /时间|日期/u.test(value[1]!)?'time':'other'
    const subject=body.slice(0,value?.index??0).replace(/^我(?:报|订|买|选)[了的]/u,'').replace(/[,， ]+$/u,'')
    const single=value && !/[，,]/u.test(subject) && !/和|以及|分别/u.test(subject) &&
      !/实付|实收|预算|报价|标价|单价|地点|地址|日期|时间|[，,]/u.test(body.slice(value.index+value[0].length))
    const project = projectField(body)
    const binding=project?.value && role === 'user' && state === 'reported' ? project.key : role==='user' && owner && single && subject.length>=3 && field!=='other' && state==='reported'
      ?JSON.stringify([owner,subject,field]):undefined
    result.push({seq:p.seq,at:p.at,role,start,end:start+text.length,text,owner,field,state,binding,
      revision:revise.test(text.trim()),private:confidential.test(text)||confidential.test(source)})
  }
  return result
}

export type DecisionMode='closed'|'background'|'requested'|'connected'|'due'
export type Selection={rank:number[];recent:number[];cue:number[];lexical:number[];linked:number[];dueSpans?:Map<number,string[]>}
export interface Projection {user:string;assistant?:string;claims:Claim[]}
export class DecisionIndex {
  private originals=new Map<number,Passage>()
  private rows=new Map<number,Claim[]>()
  private superseded=new Set<Claim>()
  private live=new Map<string,Claim>()
  private postings=new Map<string,number>()

  add(p: Passage) {
    this.originals.set(p.seq,{...p})
    const facts=claims(p,'user')
    this.rows.set(p.seq,facts.concat(claims(p,'assistant')))
    for (const fact of facts) {
      if(!fact.binding)continue
      const previous=this.live.get(fact.binding)
      if(previous && fact.revision && !fact.private && previous.seq!==p.seq)this.superseded.add(previous)
      this.live.set(fact.binding,fact)
    }
    for(const key of keys(p.user))this.postings.set(key,(this.postings.get(key)??0)+1)
  }

  replacement(claim: Claim) { return this.live.get(claim.binding!) }
  retired() { return [...this.superseded] }

  decide(q:CodaQuery & {top?:number}, s:Selection) {
    const text=q.text
    const isolated=restrictHistory(text)||/翻译|只输出|写代码|(?:解释|科普).{0,12}(?:词|概念|意思|原理)|不想聊|别提醒|别再提|就听我说|只想吐槽/u.test(text)
    const terms=keys(text)
    const named = text.match(/(?:[\p{L}\d_-]{2,24}项目|\bproject [a-z0-9_-]{2,32})/giu)
    const want=promptForAssistant.test(text)
    const aggregate=codaIntent(text)==='aggregate'
    const showPast=past.test(text) && !/最终|最后|最新|现在有效/u.test(text)
    const candidates:CandidateFact[]=[]
    const dense=new Set((q.dense??[]).slice(0,10))
    const lexical=new Set(s.lexical.slice(0,15))
    const ids=new Set([...s.cue,...s.rank,...s.recent])
    for(const id of ids){
      if(isolated)break
      for(const claim of this.rows.get(id)??[]){
        if(claim.at>q.now||claim.private)continue
        const project = projectField(claim.text.trim().replace(revise, ''))
        if (project && named && !named.some(name => name.toLowerCase().endsWith(project.subject))) continue
        const tokens=keys(claim.text)
        candidates.push({claim,tokens,
          corrected:s.rank.includes(this.originals.get(id)?.correctedBy ?? -1),retired:!showPast && this.superseded.has(claim),due:s.cue.includes(id)&&!!s.dueSpans?.get(id)?.some(span=>claim.text.normalize('NFKC').includes(span)),semantic:dense.has(id),lexical:lexical.has(id)})
      }
    }
    const {reasons,anchors,lookup}=assessFacts(text,terms,candidates,this.postings,this.rows.size,want,aggregate)
    const {retained,audit}=marginal(q,candidates,reasons,aggregate)
    const goal=purpose(text)
    // An open agenda item requires no invented detail from nearby records.
    // Keep the personal evidence channel separate from incidental small talk.
    const bounded=!want&&!aggregate&&goal==='social'
    const visible=new Map<number,Projection>()
    for(const id of ids){
      const facts=this.rows.get(id)??[]
      const keep=facts.filter(f=>retained.has(f))
      const original=facts.filter(f=>f.role==='user')
      const users=keep.filter(f=>f.role==='user')
      const bot=keep.filter(f=>f.role==='assistant')
      if(!users.length)continue
      const raw=this.originals.get(id)!
      const assistant=want && bot.length && users.length===original.length
        ? bot.map(f=>f.text).join('\n'):undefined
      const user=users.length===original.length && raw.correctedBy === undefined && !raw.referenced?raw.user:users.map(f=>f.text).join('\n')
      const view={user,assistant,claims:keep.filter(f=>f.role==='user'||!!assistant).map(f=>({...f}))}
      if(attest(raw,view,q.now))visible.set(id,view)
    }
    // A revision chain must be presented intact. No automatic alert from a
    // hidden clause, or from an assistant's guess.
    const cue=s.cue.every(i=>this.rows.get(i)?.some(c=>audit.get(c)==='schedule')&&visible.has(i))?s.cue:[]
    if(!cue.length)for(const i of s.cue)visible.delete(i)
    for(const i of anchors)if(!visible.has(i))anchors.delete(i)
    if(bounded){
      const top=new Set(s.rank.filter(i=>anchors.has(i)).slice(0,cue.length?0:3))
      for(const i of visible.keys())if(!cue.includes(i)&&!top.has(i)){
        visible.delete(i)
        anchors.delete(i)
      }
    }
    const allowed=(i:number)=>visible.has(i)
    const mode:DecisionMode=isolated?'closed':anchors.size?(lookup?'requested':'connected'):
      cue.length?'due':'background'
    const trace=[...audit].filter(([c])=>visible.get(c.seq)?.claims.some(v=>v.role===c.role&&v.start===c.start))
      .map(([c,use])=>({seq:c.seq,at:c.at,role:c.role,start:c.start,end:c.end,use}))
    return {mode,visible,anchors,trace,rank:s.rank.filter(allowed),recent:s.recent.filter(allowed),cue,
      promote:anchors.size>0&&!cue.length&&!bounded}
  }
}

function keys(text:string) {
  const out=new Set<string>()
  const cleaned=text.toLowerCase().replace(/今天|明天|昨天|刚刚|现在|感觉|觉得|还是|这个|那个|一下|然后|自己|有点|真的|刚才|一个|时候|可以|就是|怎么|最近|什么|已经|知道|好像|可能|事情|因为|所以|这样|时候|但是|这次|之前|[我你他她的了是也在都就啊呀吧嘛]/gu,' ')
  for(const m of cleaned.match(/[\p{Script=Han}]+|[a-z0-9]+/gu)??[]) {
    if(/^[a-z0-9]/u.test(m)){if(m.length>=2 && !englishStopWords.has(m))out.add(m);continue}
    for(const n of [2,3])for(let i=n;i<=m.length;i++)out.add(m.slice(i-n,i))
  }
  return out
}
