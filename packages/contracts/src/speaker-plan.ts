import { createMentionIndex, NAME_JOINER } from './mentions.ts'

/** How the members addressed in one message take the floor. */
export type ReplyOrder = 'together' | 'in-order'

/** Members of one stage answer at the same time. A later stage reads what the earlier ones wrote. */
export type SpeakerStages<T> = T[][]

const JOINED = new RegExp('^(?:' + NAME_JOINER + ')*$', 'iu')
const ALTERNATIVE = /^[\s,，、]*(?:或(?:者)?|or)\s*$/iu
const NEW_TASK = /^[\s,，:：]*(?:请|来|负责|帮忙|修复|回答|回复|(?:please|fix|answer|reply|write)\b)/iu
const CLAUSE_END = /[，,。；;！!？?：:\n(（]|\.\s/u
const THANKED = /(?:感谢|谢谢|\bthanks?(?: to)?)\s*$/iu

const CALL = '(?:请|让|由|叫|ask|have|get|let|please)?'
// The user rules this member out, or sends another member to them.
const EXCLUDED = /(?:不要|不用|不必|不需要|无需|(?<![分特区个类级])别|禁止|除了|\b(?:without|except(?: for)?|don['’]?t|do not|not|no need (?:to|for)))\s*(?:再|请|让|由|叫|找|问|交给|转给|ask|have|get|let|involve|tell|hand (?:it )?(?:off |over )?to)*\s*$/iu
const HANDED_OVER = /(?:完(?:成)?(?:后|了)?(?:再)?(?:发)?给|交给|转给|传给|接力给|交由|hand(?:ing)?(?: it| this)?(?: off| over)? to|pass(?: it| this)?(?: on)? to)\s*$/iu
const CONSULTED = /(?:私信|代问|转问|问问|问一下|问|咨询|请教|联系|通知|告诉|找|帮|替|给|跟|和|与|同|对|向|把|比|按照|按|参考|根据|基于|关于|引用|感谢|谢谢|通过|\b(?:tell|dm|message|consult|ping|contact|with|by|from|about|of|than|like|for|against|to|thank|thanks|see|what|that|whether|if))\s*$/iu
const RELAYED = /\b(?:ask|have|get|let)\s*$/iu
const AFTERWARDS = new RegExp('(?:然后|再|接着|随后|最后|接下来|后|做完|写完|完成|→|->|=>|\\b(?:then|afterwards?|after that|next|finally|when done|once done))[\\s,，]*' + CALL + '\\s*$', 'iu')
const CLAUSE_START = new RegExp('^\\s*(?:[-*•]\\s*|\\d+[.、)]\\s*)?(?:(?:先|首先|第一步|同时|另外|并且|并|还有|也|\\b(?:first|meanwhile|also|and|hey|hi))[\\s,，]*)*' + CALL + '\\s*$', 'iu')
const STARTS_ORDER = /(?:先|首先|第一步|\bfirst)[\s,，]*(?:请|让|由|叫|ask|have|get|let|please)?\s*$/iu
// The name belongs to something the member already did.
const POSSESSIVE = /^\s*的/u
const REFERRED = /^\s*(?:的|所|(?:写|说|做|提|发|改|提供|提到|整理)(?:出|过|到)?的|之前|刚才|刚刚|上次|昨天|(?:said|wrote|mentioned|suggested|proposed|made|did|has|had|was|is)\b)/iu
// Work that needs an earlier member's result. Waiting when unsure costs time, not a wasted reply.
const DEPENDS = /^[\s:：,，]*(?:(?:来|去|负责|帮忙|请|再|to|please|will)\s*)*(?:复核|验收|审核|审查|评审|审阅|检查|核对|验证|测试|汇总|总结|点评|补充|修改|润色|根据|基于|等|(?:review|verify|check|validate|test|summari[sz]e|approve|critique|merge|polish|based on|after|once|when)\b)/iu
const ONE_BY_ONE = /依次|按顺序|逐个|轮流(?:回答|回复|发言|说|讲|来)|先后(?:回答|回复|发言)|one by one|one at a time|\bin turn\b|\bin order\b(?! to\b)|take turns/iu
const AT_ONCE = /同时(?:回答|回复|开始|进行)|分别|各自|at the same time|in parallel|simultaneously|independently|separately/iu

const NEXT_STEP = '(?:(?:然后|再|接着|随后|最后|接下来)[\\s,，]*(?:请|让|由|叫)|\\b(?:then|afterwards?|next|finally)[\\s,]+(?:ask|have|get|let))\\s*'

/** People often leave out the @ for the last step ("最后由 Lumi 汇总"). Without it that step would be lost. */
function markNamedSteps(text: string, members: readonly { name: string }[]): string {
  const names = members.map(member => member.name.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (/\w$/.test(name) ? '(?!\\w)' : ''))
  if (!names.length || !/[@＠]/u.test(text)) return text
  return text.replace(new RegExp('(' + NEXT_STEP + ')(' + names.join('|') + ')', 'giu'), (whole, step: string, name: string, at: number) =>
    REFERRED.test(text.slice(at + whole.length)) ? whole : step + '@' + name)
}

export function maskQuotedText(text: string): string {
  return text.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|「[^」]*」|『[^』]*』|“[^”]*”|"[^"\n]*"|`[^`\n]*`/gu, '…')
}

/**
 * Read who should answer, and in what order, from the mentions in a message.
 *
 * Every mention addresses that member unless the wording only refers to them ("what @Lumi wrote",
 * "private message @Lumi"). An empty result means that nobody is addressed.
 */
export function planSpeakers<T extends { id: string; name: string }>(
  text: string, members: readonly T[], order?: ReplyOrder,
): SpeakerStages<T> {
  return planRoomReply(text, members, order).stages
}

/** Keep exclusions even when no one was addressed and the room needs a fallback speaker. */
export function planRoomReply<T extends { id: string; name: string }>(
  text: string, members: readonly T[], order?: ReplyOrder,
): { stages: SpeakerStages<T>; excluded: ReadonlySet<T> } {
  // A quoted @Name is an example, not an address.
  const source = markNamedSteps(maskQuotedText(text), members)
  const mentioned = new Set<T>()
  const excluded = new Set<T>()
  let excluding = false
  const stages: SpeakerStages<T> = []
  const inParallel = AT_ONCE.test(source)
  const called = new Set<T>()
  let ordered = false
  let previousEnd = 0
  let previousAddressed = false
  for (const [position, { member, index, end }] of createMentionIndex(members).matchNames(source).entries()) {
    const before = source.slice(previousEnd, index)
    const after = source.slice(end)
    const segment = before.split(CLAUSE_END).at(-1)!
    const bounded = segment !== before || position === 0
    // A bare comma can introduce a new request: "Without @A, @B please review".
    const newTask = excluding && /^\s*[,，]\s*$/u.test(before) && (NEW_TASK.test(after) || DEPENDS.test(after))
    const joined = position > 0 && !newTask && (JOINED.test(before) || (excluding && ALTERNATIVE.test(before)))
    const clauseStart = bounded && CLAUSE_START.test(segment)
    previousEnd = end

    // A negative instruction covers the whole list in "without @A and @B".
    if (!joined) excluding = EXCLUDED.test(before)
    if (excluding) {
      excluded.add(member)
      previousAddressed = false
      continue
    }
    mentioned.add(member)
    let addressed = true
    let later = false
    if (joined) {
      addressed = previousAddressed && !(POSSESSIVE.test(after) && !/[和与跟及]|and/iu.test(before))
    } else if (HANDED_OVER.test(before)) {
      later = true
    } else if (CONSULTED.test(before) || (position > 0 && !clauseStart && RELAYED.test(before) && !AFTERWARDS.test(before))) {
      addressed = false
    } else if (AFTERWARDS.test(before)) {
      later = true
    } else if (index > source.search(/\S/u) && REFERRED.test(after)) {
      addressed = false
    } else if (clauseStart || /\band\s*$/iu.test(before)) {
      later = ordered || (!inParallel && DEPENDS.test(after))
    } else {
      later = true
    }
    previousAddressed = addressed
    if (!addressed) {
      if (!THANKED.test(before) && !POSSESSIVE.test(after)) called.add(member)
      continue
    }
    if (STARTS_ORDER.test(before)) ordered = true

    const current = stages.at(-1)
    if (!current || (later && !(current.length === 1 && current[0]!.id === member.id))) {
      stages.push([member])
    } else if (!stages.some(stage => stage.some(other => other.id === member.id))) {
      current.push(member)
    }
  }
  // "Ask @Lumi about this" with nobody else addressed is a request to Lumi.
  const initial = stages.length || !called.size ? stages : [[...called]]
  const eligible = (member: T) => !excluded.has(member)
  const planned = excluded.size ? initial.map(stage => stage.filter(eligible)).filter(stage => stage.length) : initial
  if (order) {
    // An explicit choice can invite a member who was only mentioned, but never one ruled out.
    const addressed = [...new Set(planned.flat())]
    const speakers = addressed.length > 1 ? addressed : [...mentioned].filter(eligible)
    return { stages: !speakers.length ? [] : order === 'in-order' ? speakers.map(member => [member]) : [speakers], excluded }
  }
  const sequential = stages.length && ONE_BY_ONE.test(source)
  return { stages: sequential ? planned.flatMap(stage => stage.map(member => [member])) : planned, excluded }
}
