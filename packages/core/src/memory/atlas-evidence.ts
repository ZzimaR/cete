import type { Passage } from './atlas.ts'

const aggregate = /一共|总共|加起来|总计|合计|几次|几笔|多少[个笔次家种张天人]|分别|都有哪些|哪几|总额|算[算下一]|共计|列[一下出]|有几|各自|累计/u
const quantities = /[零一二两三四五六七八九十百千万\d]+(?:[.点]\d+)?(?:[块元毛角万千百个次家位张岁年月日天斤公斤分米]|$)|[￥¥$]|花了|价格|费用|付了|报名/u
const changes = /改成|改到|不再|后来|纠正|作废|最新|取消|其实|搞错|没去|还是用|办完|截止|延期/u
const relative = /原来|之前|后来|上次|那[件个天次]|还记得|到底|现在|本来|还是|上回|说过|之前|当时|记错|多久|什么时候|能不能|是不是|要不要|该不该|哪[天个里]/u
const unrelated = /写代码|翻译成|帮我解释|代码示例|只输出|不要额外|不要提醒|别再提|别提/u

export function atlasIntent(text:string) {
  if (!/\p{Script=Han}/u.test(text)||unrelated.test(text)) return 'simple'
  // A request to calculate a final value need not involve multiple transactions.
  if (aggregate.test(text.replace(/算[算下一]/gu,''))) return 'aggregate'
  if (/(?:现在|最终|最新|后来|变化|更正|改成|之前.{0,14}还是|先后|还有效|还算数|哪天|多久|几号|什么时候)/u.test(text)) return 'state'
  return relative.test(text)?'recall':'simple'
}

function grams(text:string) {
  const keys=new Set<string>()
  for(const word of text.toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu)??[]) {
    if(/^[a-z0-9]+$/u.test(word)){if(word.length>2)keys.add(word);continue}
    for(let i=1;i<word.length;i++)keys.add(word.slice(i-1,i+1))
  }
  return keys
}

type Node = { terms:Set<string>; value:boolean; revision:boolean }
export class AtlasEvidence {
  private readonly rows = new Map<number,Node>()
  private readonly postings = new Map<string,number[]>()

  add(p:Passage) {
    const keys=grams(p.user)
    this.rows.set(p.seq,{terms:keys,value:quantities.test(p.user),revision:changes.test(p.user)})
    for(const term of keys) {
      const found=this.postings.get(term)??[]
      found.push(p.seq)
      this.postings.set(term,found)
    }
  }

  // Expand only through terms attested by multiple sources or by the question itself.
  join(text:string,rank:number[],dense:number[]) {
    const kind=atlasIntent(text)
    const grouped=kind==='aggregate'
    const terms=grams(text)
    const anchors=new Map<string,number>()
    const seeds=[...new Set([...rank.slice(0,6),...dense.slice(0,4)])]
    const max=Math.min(180,Math.max(10,this.rows.size*0.06))
    for(const seq of seeds)for(const k of this.rows.get(seq)?.terms??[]) {
      const size=this.postings.get(k)?.length??0
      if(size>=2&&size<=max)anchors.set(k,(anchors.get(k)??0)+1)
    }
    const votes=new Map<number,number>()
    for(const k of new Set([...terms,...anchors.keys()])) {
      const ids=this.postings.get(k)
      if(!ids||ids.length>max)continue
      const hits=anchors.get(k)??0
      if(!terms.has(k)&&hits<2)continue
      const weight=(terms.has(k)?1:0.28)*Math.log(1+this.rows.size/ids.length)*(1+Math.min(hits,4)/5)
      for(const i of ids)votes.set(i,(votes.get(i)??0)+weight)
    }
    const ordered=[...votes].map(([i,weight])=>{
      const node=this.rows.get(i)!
      const boost=grouped&&node.value?1.9:kind==='state'&&node.revision?1.45:1
      return { i,weight:weight*boost }
    }).sort((a,b)=>b.weight-a.weight||b.i-a.i)
    const top=ordered[0]?.weight??0
    const linked=ordered.filter(x=>x.weight>=Math.max(2,top*(grouped?0.19:0.36))).map(x=>x.i)
    const frontier=grouped?8:kind==='state'?4:3
    const support=linked.filter(i=>!rank.slice(0,grouped?3:6).includes(i)).slice(0,frontier)
    const prefix=grouped?3:6
    const orderedRank=[...new Set([...rank.slice(0,prefix),...support,...rank,...linked])].slice(0,48)
    return { rank:orderedRank,kind,linked:linked.slice(0,12) }
  }
}

export function reviewEvidence(text:string, active:number[], expected:number[], agenda:boolean) {
  const kind=atlasIntent(text)
  const have=new Set(active)
  const missing=expected.some(i=>!have.has(i))
  const hints:string[]=[]
  if(agenda)hints.push('The arrangements below may be due today. Check the date in the original words. If it really is today and not done yet, answer first, then point out that today is the agreed date, who promised what and the exact time. Say nothing if it is done, cancelled, its condition is not met or the moment is wrong, and never claim to have done it for the user.')
  if(!active.length||unrelated.test(text))return hints.join(' ')
  if(kind==='aggregate')hints.push('List every event and amount within the scope of the question, separate quoted prices, actual payments, things that never happened and repeated mentions, and check the total.')
  if(kind==='state')hints.push('Follow the time of each message to check the old value, later corrections and conditions for the same matter. Separate what was true then from what is true now, and count relative dates from the day they were said.')
  if(missing&&kind!=='simple')hints.push('The material may be incomplete. Separate confirmed subtotals from what is unknown and make nothing up.')
  if(!agenda||kind!=='simple')hints.push('First check which past details bear directly on the current topic. Even if the user does not ask, naturally mention the specific facts, people, times, numbers and reasons you remember instead of generic advice. Keep who said what and known versus unknown apart, correct wrong premises and respect confidentiality. If nothing is relevant, just reply normally.')
  return hints.join(' ')
}

