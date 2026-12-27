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
  if(agenda)hints.push('下列是可能今天到期的安排。核对原话日期，确为今天且未办，先接话，再主动点明今天正是约定日期、谁答应做什么和具体时间。已完成、取消、条件未满足或不适合打扰时不提，不得声称已代办。')
  if(!active.length||unrelated.test(text))return hints.join('')
  if(kind==='aggregate')hints.push('按问题的范围逐项列出相关事件和数值，区分报价、实付、未执行和重复提及，核算合计。')
  if(kind==='state')hints.push('按发言时间核对同一事项的旧值、后续更正和生效条件，区分曾经与现在；相对日期从原话当天算。')
  if(missing&&kind!=='simple')hints.push('材料可能不全，区分确定的小计和未知部分，不补造。')
  if(!agenda||kind!=='simple')hints.push('先核对历史与当前话题直接相关的细节。即使用户没明问，也自然说出记得的具体事实、人物、时间数字和原因，别只给通用建议。区分谁说过什么、确定与未知，纠正错误前提，尊重保密边界。不相关就正常接话。')
  return hints.join('')
}

