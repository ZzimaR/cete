import { opportunity, ownership } from './atlas-contribution.ts'
import { plannedDay, projectDelegations, reminderResume, reminderSilence } from './delegation.ts'
import type { AtlasQuery, Passage } from './atlas.ts'

const when = /(?:\d{4}年)?(?:下个?月|这个?月|本月|[\d一二三四五六七八九十]{1,3}月)?[\d一二三四五六七八九十廿零]{1,3}[日号]|(?:下个?月|本月|月)(?:底|末)|(?:下下|下|这|本)?(?:礼拜|星期|周)[一二三四五六日天]|大后天|后[天早晚日]|明[天早晚晨日儿]|(?:再过|过)?[\d一二三四五六七八九十两]{1,3}天(?:以?后)?|(?:春节|端午|元宵|除夕|中秋|七夕|重阳)节?(?:[前后][一二两三四五六七八九十\d]{1,3}天)?|(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}/gu
const intent = /应当|得在|约[好定了在]|答应|说好|说定|务必|必须|一定|得[去给把交陪带]|截止|提醒|别忘|订了|定[在好了]|预约|记得|承诺|到期|安排|请假|通知|报名|答复|要[交去给带把和陪去见来发做去还]|轮到|回话|应下|说定|发给|医院|复查|检查|回电|带去|答复|约我|叫我|开庭|生日|纪念日|别让我忘|说到做到/u
const action = /答复|回复|回话|缴费|转账|发放|报到|通知|归还|看病|去|来|陪|接|见|拿|交|办|开会|参加|复诊|看望|考试|检查|取|买|送|还钱|面试|给|带|聚餐|发|写|开药|到站|回去|培训|签|汇报|缴|付款|出发|值班|搬|出差|见面/u
const clock = /上午|中午|下午|晚上|早上|早晨|[一二三四五六七八九十两\d]点|\d+:\d+/u
const tentative = /如果|要是|不一定|也许|可能|考虑|说不定|想不想|要不要|每周|每月|不确定|没定|本来|原来|据说|不去|算了|再说|没去|好像|万一|假如|假设|举例|梦见|梦里|不提醒|别提醒|不用提醒|不要提醒|别再提|不[能用]去|吗[？?]?$/u
const moved = /改到|改成|改在|改期|推迟|延到|延期|提前到|挪到|换到/u
const closed = /\b(?:cancel(?:led|ed)?|completed|finished|done)\b|取消|撤销|不去了|不用了|办完|已完成|搞定|交完|交了|做完|结束了|不必了|不用提醒|别提醒|别再提|不要提醒|已经[交发做办去取领缴还送拿]|已(?:取|领|付|还|缴)[了清好完]?|已[经]?办好|作废/iu
const deadline = /(?:号|日|天|末|底|一|二|三|四|五|六)前|截止|到期|届时|最迟/u
const negated = /\b(?:if|not|never|almost|unless|haven.t|hasn.t|don.t)\b|没(?:有)?(?:取消|改期|完成|交|做完|取|领取|付款|还|缴)|是否|别取消|不要取消|还没|并未|差点|如果|要是|[？?]/iu
type Item = { spans:Map<number,string>; agency:ReturnType<typeof ownership>; id:number; refs:number[]; keys:Set<string>; due:number; confidence:number; state:'open'|'closed'|'moved'|'ambiguous' }
function day(t:number, offset=0) {
  const d=new Date(t)
  return +new Date(d.getFullYear(),d.getMonth(),d.getDate()+offset)
}
function keySet(s:string) {
  const out=new Set<string>()
  if (!/\p{Script=Han}/u.test(s)) {
    for (const word of s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []) {
      if (!/^(?:today|tomorrow|remind|please|cancel|completed|finished|done|have|this|that|already)$/.test(word)) out.add(word)
    }
    return out
  }
  for(const word of s.replace(when,' ').replace(/今天|昨天|早上|下午|中午|晚上|上午|我[们要得]|已经|现在|那个|这个|时间|约好去?|约了|一起|去看|请假|提醒|改到|改成|推迟到?|取消|完成|说好|答应|记得|那[件个]|预约|不用|安排|别忘/g,' ').match(/[\p{Script=Han}a-zA-Z\d]+/gu)??[]) {
    for(let j=1;j<word.length;j++)out.add(word.slice(j-1,j+1))
  }
  // Object-first completion ("票已经取了") has the same action and object
  // as an earlier verb-first commitment ("取票").
  for(const m of s.matchAll(/([\p{Script=Han}])(?:我|都)?(?:已经|已|刚刚|刚)([取拿交买办还缴寄领付送])(?:完|好|过)?了/gu))out.add(m[2]!+m[1]!)
  return out
}
function resolve(raw:string,at:number) {
  if(/天$/u.test(raw)&&!/^再?过|^明|^后|^大后|周天|星期天|礼拜天/u.test(raw))return
  const text=raw.replace(/^(?:这个?月|本月)(?=[\d一二三四五六七八九十])/u,'').replace(/^再?过(.+天)$/u,'$1后').replace('天以后','天后').replace('廿','二十')
  const direct=plannedDay(text,at)
  if(direct)return direct
  // An explicit Gregorian date can be more than 62 days away.
  const m=/^(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})[日号]?$/u.exec(text)
  if(!m)return
  const date=new Date(at)
  const y=m[1]?Number(m[1]):date.getFullYear()+Number(date.getMonth()===11&&m[2]==='1')
  const d=new Date(y,Number(m[2])-1,Number(m[3]))
  if(d.getMonth()===Number(m[2])-1&&d.getDate()===Number(m[3])&&+d>day(at)&&+d<=day(at,366))return +d
}

// Resolve explicit lunar month/day mentions against the runtime calendar.
// No conversion to a fixed Gregorian anniversary, and no guessing leap months.
function lunarDate(text:string, at:number) {
  const parts=/(?:农历|阴历)\s*(闰)?([正腊冬一二三四五六七八九十\d]{1,2})月(初?[一二两三四五六七八九十廿\d]{1,3})/u.exec(text)
  if(!parts)return
  const digits=(word:string)=>{
    word=word.replace(/^初/,'').replace('廿','二十').replace('两','二')
    if(/^\d+$/u.test(word))return Number(word)
    const unit=(c:string)=>'零一二三四五六七八九'.indexOf(c)
    const [tens,ones]=word.split('十')
    return ones===undefined?unit(word):(tens?unit(tens):1)*10+(ones?unit(ones):0)
  }
  const m=digits(parts[2]!.replace('正','一').replace('冬','十一').replace('腊','十二'))
  const d=digits(parts[3]!)
  if(m<1||m>12||d<1||d>30)return
  const fmt=new Intl.DateTimeFormat('zh-CN-u-ca-chinese',{month:'long',day:'numeric'})
  if(fmt.resolvedOptions().calendar!=='chinese')return
  for(let offset=1;offset<=385;offset++){
    const candidate=day(at,offset)
    const fields=fmt.formatToParts(candidate)
    if(Number(fields.find(f=>f.type==='day')?.value)!==d)continue
    const month=fields.find(f=>f.type==='month')?.value??''
    if(month.startsWith('闰')!==!!parts[1])continue
    if(digits(month.replace(/[闰月]/gu,'').replace('正','一').replace('冬','十一').replace('腊','十二'))===m)return candidate
  }
}

function statusChange(text:string) {
  return !negated.test(text)&&(closed.test(text)||moved.test(text))
}

// Consume transient state updates before selecting context. Keep the latest
// exchange, explicit follow-ups and topic matches. A status-only notification
// can retire an event without resurfacing its contents on a different subject.
export function conversationalTail(q:AtlasQuery) {
  const turns=q.tail??[]
  const keys=keySet(q.text)
  const continuation=/之前|上次|刚才|记得|然后|接着|刚刚|后来|接下来|那[个件事天]|这[件个事]|还要|怎么办|[?？]/u.test(q.text)
  return turns.flatMap((t,i)=>{
    if(i===turns.length-1||continuation||!statusChange(t.user))return [i]
    return [...keySet(t.user)].some(k=>keys.has(k))?[i]:[]
  })
}

function interrupted(e:Item,tail:AtlasQuery['tail']) {
  let muted=false
  for(const t of tail??[]){
    if(reminderSilence(t.user))muted=true
    if(reminderResume(t.user))muted=false
    const overlaps=(text:string)=>[...keySet(text)].some(k=>e.keys.has(k))
    if(statusChange(t.user)&&
        (overlaps(t.user)||/^(?:这事|那个|刚才那个|都办完|办完了|已经办完|取消了|改到)/u.test(t.user)))return true
    if(t.assistant && /今天|记得|别忘|提醒|该去/u.test(t.assistant) && overlaps(t.assistant))return true
  }
  return muted
}

export class AtlasCalendar {
  private next = 0
  private readonly days = new Map<number,Item[]>()
  private readonly subjects = new Map<string,Set<Item>>()
  private latest?: { entry:Item; at:number }
  private mutedUntil = 0

  private register(e:Item,at:number) {
    const list=this.days.get(e.due)??[]
    list.push(e)
    this.days.set(e.due,list)
    for(const k of e.keys) {
      const bucket=this.subjects.get(k)??new Set<Item>()
      bucket.add(e)
      this.subjects.set(k,bucket)
    }
    this.latest={entry:e,at}
  }

  private match(text:string,at:number,keys:Set<string>) {
    const score=new Map<Item,number>()
    for(const k of keys) {
      const bucket=this.subjects.get(k)
      if(!bucket)continue
      for(const e of bucket)if(e.state==='open'&&e.due>=day(at))score.set(e,(score.get(e)??0)+1/Math.sqrt(bucket.size))
    }
    const order=[...score].sort((a,b)=>b[1]-a[1])
    const top=order[0]
    if(top && ![...top[0].keys].some(k=>text.trim().startsWith(k)) && keys.size>4 && top[1]<1.1 && ![...keys].some(k=>top[0].keys.has(k)&&text.includes(k+'取消')))return []
    if(top)return order.filter(([,s])=>s>=0.8*top[1]).map(([e])=>e)
    const last=this.latest
    if(last && last.entry.state==='open' && last.entry.due>=day(at) && at-last.at<=900000 &&
        /^(?:那就|那个|这事|刚才那个|还是|先)?(?:改到|改成|改期|推迟|取消|不去了|办完了|搞定了)/u.test(text.trim()))return [last.entry]
    return []
  }

  ingest(row:Passage) {
    const {seq,at,user}=row
    if(reminderSilence(user))this.mutedUntil=/今天|现在|今日/u.test(user)?day(at,1):Infinity
    if(reminderResume(user))this.mutedUntil=0
    for(const raw of user.normalize('NFKC').split(/[。；;！!\n]/u)){
      const text=raw.trim()
      if(!text||/举例|假设|梦见|小说里|如下示例|每周|每月/u.test(text))continue
      const slots=new Map<number,string>()
      const lunar=/农历|阴历/u.test(text)
      if(lunar){
        const due=lunarDate(text,at)
        if(due && intent.test(text))slots.set(due,text)
      }
      for(const match of lunar?[]:text.matchAll(when)){
        const due=resolve(match[0],at)
        if(!due)continue
        const local=text.slice(Math.max(0,match.index-38),match.index+match[0].length+45)
        if(!slots.has(due)||intent.test(local))slots.set(due,local)
      }
      const keys=keySet(text)
      const explicit = /^(?:please )?remind me\b/i.test(text)
      if (explicit && keys.size && /\b(?:today|tomorrow)\b/i.test(text) &&
          !/\b(?:if|unless|maybe|might|every|weekly|monthly|not|except|cancelled)\b/i.test(text)) {
        const due = day(at, Number(/\btomorrow\b/i.test(text)))
        this.register({ id: ++this.next, refs: [seq], spans: new Map([[seq, text]]),
          agency: 'personal', due, keys, confidence: 8, state: 'open' }, at)
        continue
      }
      if (/今天.*提醒我|提醒我.*今天/u.test(text)) slots.set(day(at), text)
      const move=moved.exec(text)
      if(move||closed.test(text)){
        if(negated.test(text))continue
        const matches=this.match(text,at,keys)
        if(matches.length>1){for(const e of matches)e.state='ambiguous';continue}
        const current=matches[0]
        if(current){
          const target=move?plannedDay(text.slice(move.index+move[0].length),at):undefined
          current.state=target?'moved':'closed'
          if(target)this.register({...current,refs:[...current.refs,seq],spans:new Map([...current.spans,[seq,text]]),state:'open',keys:new Set([...current.keys,...keys]),due:target},at)
          continue
        }
        if(!move)continue
      }
      if (row.referenced) continue
      for(const [due,local] of slots) {
        if(tentative.test(local)||/[?？]/u.test(local)&&!intent.test(local))continue
        if(/本来|计划取消|原定|暂不|不去了|还没定|没约好|不一定|没答应|^要不要/u.test(text))continue
        const boundedAction=action.test(local) && (deadline.test(local)||/下(?:周|星期|个?月)|明天|后天|说定|定了|约了/u.test(local))
        const strength=Number(boundedAction)*3+Number(intent.test(local))*5+Number(action.test(local))*2+Number(clock.test(local))*2+
          Number(/提醒你|替你记|帮你记|我记下/u.test(row.assistant??''))+Number(due>day(at,1))+
          Number(/应下|说好|提醒|约了|约好|答应|截止|定在|必须|记得|当天|承诺|一定|开药|复查/u.test(local))*3
        if(strength<4||!keys.size)continue
        const topic=keySet(local)
        const old=this.match(local,at,topic).filter(e=>e.due===due&&[...topic].filter(k=>e.keys.has(k)).length>=2)
        if(old.length===1&&old[0]!.refs.length<3){
          const e=old[0]!
          if(!e.refs.includes(seq))e.refs.push(seq)
          e.spans.set(seq,text)
          e.confidence=Math.max(e.confidence,strength)
          this.latest={entry:e,at}
        }else this.register({id:++this.next,refs:[seq],spans:new Map([[seq,text]]),agency:ownership(text),due,keys:topic,confidence:strength,state:'open'},at)
      }
    }
  }

  due(q:AtlasQuery, spans=new Map<number,string[]>()) {
    if(q.quiet||q.now<this.mutedUntil||projectDelegations([],q.now,q.text).muted||
       /不要|别提|不用提醒|不想|很难过|伤心|别打扰|不要再|取消|改期|办完|搞定|做完|交了|改到|帮我解释|帮我写|写代码|翻译/u.test(q.text))return []
    const window=opportunity(q.text)
    if(window==='blocked'||window==='focused')return []
    const asksSchedule=window==='asked'
    const ordered=(this.days.get(day(q.now))??[]).filter(e=>e.state==='open'&&e.refs.length<=4&&
      e.refs.every(i=>!q.delivered?.has(i))&&!interrupted(e,q.tail)).sort((a,b)=>b.confidence-a.confidence||b.refs.at(-1)!-a.refs.at(-1)!)
    const refs=new Set<number>()
    for(const item of ordered) {
      if(item.confidence<5||item.agency!=='personal')continue
      // Require a commitment at a conversational pause. Casual asides
      // need a stronger reason to interrupt than an explicit schedule query.
      const first=item.spans.get(item.refs[0]!)!
      const requested=/\bremind me\b|提醒我|别让我忘|帮我记|记得叫我/iu.test(first)
      if (q.explicitReminders && !asksSchedule && !requested) continue
      const committed=/约好|约了|说好|答应|要去|必须|约定|截止|到期|预约|得去/u.test(first)
      if(window==='social'&&!requested&&!committed&&item.confidence<9)continue
      if(!asksSchedule && window!=='break' && !requested && !committed && item.confidence<7)continue
      if(item.refs.length+refs.size>4)continue
      for(const ref of item.refs){
        refs.add(ref)
        spans.set(ref,[...(spans.get(ref)??[]),item.spans.get(ref)!])
      }
      if(!asksSchedule)break
    }
    return [...refs]
  }
}

