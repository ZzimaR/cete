/**
 * Token count shown to the user when the provider reports none.
 * Fitted to real DeepSeek counts of Chinese, English, code, JSON and tables: usually within 10%.
 * Prompt budgets keep the simpler `estimateTokens`, so recall and compaction do not shift with it.
 */
export function countTokens(text: string): number {
  let total = 0
  // One alternative per kind of text: Chinese and other CJK letters, words, digits, line breaks, symbols.
  for (const { 0: part, 1: cjk, 2: word, 3: digits, 4: line } of
    text.matchAll(/([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+)|([A-Za-z]+)|(\d+)|(\n\s*)|\S/g)) {
    if (cjk) total += .66 * part.length
    else if (word) total += 1.1 + .15 * Math.max(0, part.length - 6)
    else if (digits) total += 1.2 * Math.ceil(part.length / 3)
    else total += line ? 1.5 : .5
  }
  return Math.ceil(total)
}
