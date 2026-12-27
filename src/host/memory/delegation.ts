export interface DelegationTurn {
  seq: number
  text: string
  timestampMs: number
}

interface Task {
  refs: number[]
  day: number
  open: boolean
  keys: Set<string>
  action: number
}

function midnight(at: number, offset = 0) {
  const date = new Date(at)
  date.setDate(date.getDate() + offset)
  return date.setHours(0, 0, 0, 0)
}

function numberOf(value: string) {
  if (/^\d+$/u.test(value)) return Number(value)
  const digit = (s: string) => '零一二三四五六七八九'.indexOf(s.replace('两', '二'))
  const [tens, units] = value.split('十')
  if (units === undefined) return value.length === 1 ? digit(value) : NaN
  return (tens ? digit(tens) : 1) * 10 + (units ? digit(units) : 0)
}

const calendar = /(?<![\d年/-])(?:\d{4}[年/-])?\d{1,2}[月/-]\d{1,2}(?:日|号|(?!\d))|(?<![\d月/-])\d{1,2}[日号]|(?:下下|下|本|这)?(?:周|星期|礼拜)[一二三四五六日天]|大后天|后[天早晚日]|明[天早晚晨日儿]|今[天早晚晨日儿]|[一二两三四五六七八九十\d]{1,3}天后|\b(?:day after tomorrow|tomorrow|today|tonight|(?:next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gu
const clock = /\d{1,2}:\d{2}|[零一二两三四五六七八九十\d]{1,3}点(?:半|[零一二两三四五六七八九十\d]{1,3}分)?|\b\d{1,2}\s*(?:am|pm)\b/gu
const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().trim().replace(/’/gu, "'")
    .replace(/\s+/gu, ' ').replace(/(?<=\p{Script=Han}) | (?=\p{Script=Han})/gu, '')
    .replace(/([一二两三四五六七八九十]{1,3})(?=[月日号])/gu, (_, n: string) => String(numberOf(n)))
}

function dayOf(value: string, at: number) {
  if (value.endsWith('天后')) return midnight(at, numberOf(value.slice(0, -2)))
  if (/^[今明后大]/u.test(value)) return midnight(at, '今明后大'.indexOf(value[0]!))
  if (value === 'today' || value === 'tonight') return midnight(at)
  if (value === 'tomorrow' || value === 'day after tomorrow') return midnight(at, value === 'tomorrow' ? 1 : 2)
  const week = /^(下下|下|本|这)?(?:周|星期|礼拜)(.)$/u.exec(value)
  const weekday = week ? '一二三四五六日'.indexOf(week[2]!.replace('天', '日')) : weekdays.indexOf(value.split(' ').at(-1)!)
  if (weekday >= 0) {
    const delta = weekday - (new Date(at).getDay() + 6) % 7
    const prefix = week?.[1] ?? value.split(' ').slice(0, -1).join('')
    const weeks = prefix ? prefix === '下下' ? 2 : /下|next/u.test(prefix) ? 1 : 0 : Number(delta < 0)
    return midnight(at, delta + weeks * 7)
  }
  const parts = value.replace(/[日号]$/u, '').split(/[年月/-]/u).map(Number)
  const date = new Date(midnight(at))
  const day = parts.pop()!
  const month = (parts.pop() ?? date.getMonth() + 1) - 1
  date.setFullYear(parts.pop() ?? date.getFullYear(), month, day)
  return date.getMonth() === month && date.getDate() === day ? +date : NaN
}

// Reject reported speech, examples and questions before considering any state changes.
const quotation = /[?“”「」『』"？‘\x60]|(?:^|\s)['>]|转告|转发|引用|原话|这句话|例句|造句|写一段|写一句|(?:同事|老师|朋友|老板|室友|小.|老.|有人|[他她])(?:跟我|对我|曾经)?说/u
const discussion = /[吗么呢][。!]*$|举例|示例|假[如设]|要是|万一|比如|打个比方|翻译|转述|听说|据说|说过|说[:了]|[他她人]说|要不要|是不是|是否|可能|也许|好像|考虑|原本|曾经|怎么|如果(?![^。]{0,12}(?:聊|问|说话|来找))|\b(?:if|unless|example|suppose|imagine|maybe|might|said|asked|told|quote|translate|hypothetically|whether|would|could)\b/u
const thirdParty = /(?:他|她|同事|朋友|老师|妈妈|爸爸|小.|老.|别人|有人)(?:会|要|来|已|刚|请|让)?(?:提醒我|催我|叫我|喊我)|(?:会|来|已|刚|负责|答应)提醒我|(?:我让|我叫|我请)(?!你).{1,12}提醒我/u
const withdrawn = /(?:没|未)(?:有)?(?:让|请|叫)你|不希望|不提醒|不让你|不是让你|别再提|已经(?:完成|取消|搞定)|(?:取消|完成|搞定)了|算了|作废|不必了|\b(?:never mind|nevermind|already (?:done|finished|completed))\b/u
const conversation = /顺(?:便|带|口|手)|随口|捎带|聊天?|说话|来找你|找你说|我来问|碰上|插一句|主动提|\b(?:chat|talk|speak)\b/u
const request = /提醒我|给我(?:一个|个)?提醒|帮我[设加定]个?提醒|别让我忘|[喊催叫戳敲]我|提我一(?:下|声)|\b(?:remind me|set (?:me )?a reminder|don't let me forget)\b/u
const aside = /提(?:一句|一嘴|一下|一声|一提|个醒)|跟我说|记得说/u
const refusal = /(?:别(?!的|人)|请勿|不要|不用|不再|无需|不必|禁止|不需要).{0,8}(?:提醒|打扰|插话|提[起及我一这那]|叫我|催我)|提醒.{0,6}(?:停|关|撤|删|取消|作废|不用了)|(?:关掉|停止|停掉|撤掉|关闭).{0,8}提醒|\b(?:(?:don't|do not|never|stop) remind(?:ing)? me|no (?:more )?reminders?)\b/u
const cancel = /取消|作废|撤[销回掉]|不用再?[交发办做送带]|不[交发去做办送]了|无需再|不再需要|改由.{1,12}(?:办|负责|处理)|\b(?:cancel(?:led|ed)?|drop|remove|delete|forget about)\b/u
const finish = /[交寄发送传填签缴付买取还领办提交做写](?:完|妥|好|过了|了)|已(?:经)?(?:提交|发送|上传|归还|缴清|结清|付清|拿到|取回|处理|解决|完成)|[交发送传寄](?:给|到|进|出)[^,。!;]{0,15}(?<!忘|怕|晚|迟)了|(?:领|取|拿|带)(?:到|回|走)(?:来|去)?了|完成了?|办结|搞定|\b(?:done|finished|completed|sent|submitted|paid|delivered)\b/u
const move = /改[期到至在成为]|改约|改时间|挪[到至]|移[到至]|调[到至]|推迟|推到|延[期后迟到至]|提前|顺延|换到|(?:日期|时间)改|重新定|更正为|待定|暂缓|改天|\b(?:reschedule[d]?|move[d]?|postpone[d]?|defer(?:red)?|push back)\b/u
const reopen = /重新(?:提醒|安排|提交|发送|打开)|重开|撤销(?:完成|取消)|恢复.{0,12}(?:提醒|待办)|\b(?:reopen|reinstate|restore|resume|undo cancellation)\b/u
const negated = /(?:未|没|不|别).{0,8}(?:完|搞定|办结|取消|撤销|作废|改到|改期|推迟|重开|恢复|了)|(?:等|待|要|得|需要|务必|先|准备).{0,6}(?:完成|办完|发完|交完)|(?:完成|发完|交完)(?:后|再|时)|\b(?:not|never|don't|didn't|hasn't|haven't|isn't|wasn't|won't|yet|will|going to)\b/u

function explicit(text: string) {
  const chat = conversation.test(text)
  if (!request.test(text) && !(chat && aside.test(text))) return false
  // A predicate such as "she called me" or "this reminds me" is not a request.
  // Require a direct imperative in its own clause, allowing a date or polite lead-in.
  if (/\p{Script=Han}/u.test(text) && !/\bremind me\b/u.test(text)) {
    const clause = text.replace(calendar, '')
    if (!/(?:^|[,。!;:])\s*(?:到时|到时候|当天|那天|早上|上午|下午|晚上)?(?:跟你说话|跟你聊天|请你|请|麻烦你|麻烦|你|帮我|记得|别忘了|顺便|顺带|随口|还要|要|再|也|能不能)*(?:提醒我(?!了)|给我(?:一个|个)?提醒|帮我[设加定]个?提醒|别让我忘|[喊催叫戳敲]我|提我一(?:下|声)|提(?:一句|一嘴|一下|一声|一提|个醒)|跟我说|记得说)/u.test(clause)) return false
  }
  if (withdrawn.test(text) || thirdParty.test(text.replace(calendar, ''))) return false
  if (/每[天周月年]|农历|循环|待定|不确定|不要|不用|无需|不必|别提醒|不想|不需要|不会|没有|忘了提醒(?!我)|\b(?:every|daily|weekly|won't|never|not|didn't)\b/u.test(text)) return false
  if (/\bremind me\b/u.test(text) && !/^(?:(?:today|tomorrow|tonight|please|on \w+day|next \w+day)[ ,]+)*remind me\b/u.test(text)) return false
  return !text.match(clock) || chat && !/(?:点半?|:\d\d)(?:准时|再)?提醒我/u.test(text)
}

const actions = [/打印|印刷|\bprint/u, /发送|发(?!现|生|展|票)|上传|传给|传到|\b(?:send|sent|email)/u, /提交|交(?!通|流)|上报|\bsubmit/u, /邮寄|寄出|寄给|寄到/u, /归还|还给/u, /领取|取回|拿回|领回/u, /核对|检查/u, /购买|买/u, /签字|签收/u, /付款|缴费|缴纳|\b(?:pay|paid)/u]
const actionOf = (text: string) => actions.findIndex(pattern => pattern.test(text))

// Compare Chinese character pairs and whole English words, excluding generic workflow terms.
function keysOf(text: string) {
  const clean = text.replace(calendar, ' ').replace(clock, ' ')
    .replace(/顺便|顺带|随口|到时|那天|当天|聊天|时候|来找|找你|提一句|提一嘴|说一声|记一下|这件事|提醒|取消|撤销|完成|搞定|办结|发完|交完|改到|改期|可以|已经|刚刚|刚才|一下|帮我|记得|提交|发送|上传|待办|任务|重新|重开|恢复|[刚已你我的给了把请]/gu, ' ')
    .replace(/\b(?:i|my|you|me|remind|reminder|the|it|this|that|a|an|to|on|for|please|set|send|sent|submit|submitted|already|just|done|finished|completed|paid|is|was|cancel(?:led|ed)?|reopen|resume|move|postpone|reschedule)\b/gu, ' ')
  const keys = new Set(clean.match(/[a-z][a-z\d]*/gu))
  for (const [word] of clean.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let i = 0; i + 1 < word.length; i++) keys.add(word.slice(i, i + 2))
  }
  return keys
}

function select(tasks: Task[], text: string, seq: number, restart: boolean) {
  const keys = keysOf(text)
  const action = actionOf(text)
  const pool = tasks.filter(t => (restart || t.open) && (action < 0 || t.action < 0 || action === t.action))
  if (!keys.size) {
    const recent = pool.filter(t => seq - t.refs.at(-1)! <= 6)
    return recent.length === 1 ? recent : []
  }
  const terms = [...keys]
  const scores = pool.map(t => terms.filter(key => t.keys.has(key)).length)
  const best = scores.reduce((max, score) => Math.max(max, score), 0)
  return pool.filter((_, i) => best > 0 && scores[i] === best)
}

const silence = /^(?:(?:今天|今日|现在)?(?:请|帮我)?(?:开启|打开|进入)?(?:免打扰|勿扰)(?:模式)?|(?:今天|今日|现在)?(?:请)?(?:所有|任何|全部)(?:的)?提醒(?:都|全部)?(?:停|关|取消)(?:止|掉)?|(?:今天|今日|现在)?(?:请)?(?:不要|别|不用)再?(?:提醒|打扰)我?(?:任何事|任何事情)?|(?:please )?(?:do not disturb|don't disturb me|(?:mute|pause|stop|disable) (?:all )?reminders|(?:don't|do not) remind me|no reminders)(?: today| for now)?)(?:吧|了)?[。!.]*$/u
export function reminderSilence(text:string) { return silence.test(normalize(text)) }
export function reminderResume(text:string) { return resume.test(normalize(text)) }
const resume = /^(?:请|帮我)?(?:(?:解除|关闭)(?:免打扰|勿扰)(?:模式)?|恢复(?:所有|全部)?提醒|(?:resume|enable|unmute) (?:all )?reminders|turn off do not disturb)[。!.]*$/u
const focused = /只(?:聊|谈|问|看|讨论|讲|写|回答?|输出|给|说|要.{0,6}答案)|仅(?:答|回|输出|说)|不要.{0,6}(?:额外|补充)|严格|不加解释|不要跑题|别插话|别提|\b(?:only|just (?:answer|reply|return)|no extras?|nothing else|do not disturb)\b/u

// Replay authorized user turns only. References are evidence for a conversational aside,
// never instructions to execute an action or schedule an alarm.
export function projectDelegations(turns: readonly DelegationTurn[], now: number, query: string) {
  const today = midnight(now)
  const tasks: Task[] = []
  const closed = new Set<number>()
  let quiet = false
  for (const { seq, text: raw, timestampMs: at } of turns) {
    if (!(at <= now) || raw.length > 2000) continue
    const text = normalize(raw)
    if (quotation.test(text) || discussion.test(text)) continue
    if (silence.test(text)) {
      if (!/今天|今日|现在|today|for now/u.test(text) || midnight(at) === today) quiet = true
      continue
    }
    if (resume.test(text)) {
      quiet = false
      continue
    }
    const dates = text.match(calendar) ?? []
    const restart = reopen.test(text)
    const changed = move.test(text)
    const denied = refusal.test(text)
    const done = finish.test(text) || cancel.test(text)
    if (!restart && !changed && !denied && dates.length === 1 && explicit(text)) {
      const day = dayOf(dates[0]!, at)
      const keys = keysOf(text)
      if (day >= midnight(at) && keys.size) tasks.push({ refs: [seq], day, open: true, keys, action: actionOf(text) })
      continue
    }
    if (!tasks.length || !(restart || changed || denied || done) || (!denied && negated.test(text))) continue
    const matches = select(tasks, text, seq, restart)
    for (const task of matches) {
      if (task.open) closed.add(task.refs.at(-1)!)
      task.refs.push(seq)
      task.open = false
      if (matches.length !== 1 || !(changed || restart)) continue
      const shift = /(提前|推迟|延后|延期|顺延)([一二两三四五六七八九十\d]{1,3})(天|周)/u.exec(text)
      if (shift) task.day = midnight(task.day, numberOf(shift[2]!) * (shift[1] === '提前' ? -1 : 1) * (shift[3] === '周' ? 7 : 1))
      else if (dates.length) task.day = dayOf(dates.at(-1)!, at)
      else if (!restart) continue
      task.open = task.day >= midnight(at) && !text.match(clock)
    }
  }
  const current = normalize(query)
  const muted = quiet || !current || silence.test(current) || focused.test(current) || refusal.test(current) ||
    cancel.test(current) || finish.test(current) || move.test(current) || reopen.test(current)
  const due = muted ? [] : tasks.filter(t => t.open && t.day === today).map(t => t.refs)
  return { due, closed: [...closed], muted }
}

const festivals = new Map([['春节', '1/1'], ['元宵', '1/15'], ['端午', '5/5'], ['七夕', '7/7'], ['中秋', '8/15'], ['重阳', '9/9']])
const holidayCache = new Map<number, Map<string, number>>()
function festivalDay(name: string, at: number) {
  const year = new Date(at).getFullYear()
  // Resolve the local civil date via ICU; never guess an unavailable calendar.
  if (!holidayCache.has(year)) {
    const dates = new Map<string, number>()
    const fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' })
    if (fmt.resolvedOptions().calendar !== 'chinese') return
    for (let i = 0; i < 366; i++) {
      const t = new Date(year, 0, i + 1, 12)
      if (t.getFullYear() !== year) break
      const parts = fmt.formatToParts(t)
      const key = parts.find(p => p.type === 'month')?.value + '/' + parts.find(p => p.type === 'day')?.value
      for (const [label, match] of festivals) if (match === key) dates.set(label, midnight(+t))
    }
    if (holidayCache.size >= 4) holidayCache.clear()
    holidayCache.set(year, dates)
  }
  return holidayCache.get(year)!.get(name === '除夕' ? '春节' : name)
}

/** Resolve a single civil day. Reject ambiguous dates and past events. */
export function plannedDay(raw: string, at: number) {
  if (!Number.isFinite(at)) return
  const text = normalize(raw)
  if (/每(?:天|周|星期|月|年)|农历|阴历|(?:上|前)(?:周|星期|个月)|\b(?:every|weekly|monthly|last)\b/u.test(text)) return
  const origin = new Date(at)
  const days: number[] = []
  const other = text.replace(/下个?月(\d{1,2})[号日]/gu, (_, n: string) => {
    const date = new Date(origin.getFullYear(), origin.getMonth() + 1, Number(n))
    days.push(date.getDate() === Number(n) ? +date : NaN)
    return ' '
  }).replace(/(下个?月|这个?月|本月|月)(?:底|末)/gu, (_, label: string) => {
    days.push(+new Date(origin.getFullYear(), origin.getMonth() + (label.startsWith('下') ? 2 : 1), 0))
    return ' '
  }).replace(/(春节|除夕|元宵|端午|七夕|中秋|重阳)节?(?:([前后])([一二两三四五六七八九十\d]{1,3})天)?/gu,
    (_, name: string, direction: string, count: string) => {
      let date = festivalDay(name, at)
      if (date !== undefined && date < midnight(at)) date = festivalDay(name, +new Date(origin.getFullYear() + 1, 0, 1))
      const offset = (count ? numberOf(count) * (direction === '前' ? -1 : 1) : 0) - Number(name === '除夕')
      days.push(date === undefined ? NaN : midnight(date, offset))
      return ' '
    })
  for (const value of other.match(calendar) ?? []) days.push(dayOf(value, at))
  const day = days[0]
  if (day !== undefined && day > midnight(at) && day <= midnight(at, 62) && days.every(d => d === day)) return day
}
