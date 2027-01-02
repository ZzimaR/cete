import { quotesOf } from '@cete/contracts/quote.ts'
import type { MessageRecord } from '@cete/contracts/types.ts'
import { confidential, restrictHistory, withdrawing } from './decision.ts'
import { isOneOff } from '../learning/extraction.ts'
import { personalSource } from '../sources.ts'

const sentences = new Intl.Segmenter('und', { granularity: 'sentence' })

// These are consent and attribution checks, not a classifier for durable facts.
export function localConsent(message: MessageRecord, bot: string, now: number) {
  return personalSource(message, bot, now) && !quotesOf(message).length &&
    permitsRecall(message.text)
}

export function permitsRecall(text: string) {
  return !restrictHistory(text) && !confidential.test(text) && !isOneOff(text) &&
    !/(?:不要|别|不许|无需|禁止|不用|请勿).{0,6}(?:记住|记下|记录|保存|存储|留存|记忆)|仅供本轮|只在本次|\b(?:do not|don't|don’t|never|without)\s+(?:save|store|record|remember|saving|storing|recording|remembering)\b|off the record/iu.test(text)
}

// Keep source coordinates in UTF-16. Questions and quoted examples cannot
// become a user's assertion. Preserve the rest verbatim, including negation.
export function statementView(message: MessageRecord) {
  const text = message.text.trim()
  if (withdrawing(text)) return ''
  let view = ''
  for (const { segment } of sentences.segment(text)) {
    let n = segment.length
    if (/[“”「」"]|(?:^|\s)>|^\s*\x60\x60\x60/u.test(segment)) n = 0
    else if (/[?？]/u.test(segment)) {
      const pos = segment.lastIndexOf('，')
      n = pos >= 0 && !/如果|假如|要是|除非|假设/u.test(segment) ? pos + 1 : 0
    }
    view += segment.slice(0, n) + ' '.repeat(segment.length - n)
  }
  return view.trim() ? view : ''
}
