import assert from 'node:assert/strict'
import { test } from 'node:test'
import temml from 'temml'
import { DISPLAY_MATH, INLINE_MATH, isFormula } from '../packages/workbench/src/components/markdown/mathRules.ts'
import { sanitizeMessageQuote } from '../packages/contracts/src/quote.ts'

const inline = (text: string) => [...text.matchAll(new RegExp(INLINE_MATH, 'g'))].map(m => m[1] ?? m[2]!).filter(isFormula)

test('formulas are told apart from prices and shell variables', () => {
  assert.deepEqual(inline('勾股定理 $a^2+b^2=c^2$，其中 \\(c\\) 是斜边。'), ['a^2+b^2=c^2', 'c'])
  assert.deepEqual(inline('速度是$v = \\frac{s}{t}$。'), ['v = \\frac{s}{t}'])
  assert.deepEqual(inline('$P(\\text{下雨}) = 0.3$'), ['P(\\text{下雨}) = 0.3'])
  for (const text of ['It costs $5 and $10.', '$5-$10', '费用是$5，比$3便宜', '$5，另一个$', 'US$5, US$6', '$HOME/$USER', 'cd $HOME/bin:$PATH',
    '\\$5 和 \\$6', '费用 $5（约 36 元）、$', '$ a $']) {
    assert.deepEqual(inline(text), [], text)
  }
  assert.deepEqual([...'前\n$$\nE=mc^2\n$$\n后 \\[x\\]'.matchAll(DISPLAY_MATH)].map(m => (m[1] ?? m[2])!.trim()), ['E=mc^2', 'x'])
})

test('formulas become native MathML and bad TeX is reported', () => {
  const tree = temml.__renderToMathMLTree('\\frac{a}{b}', { displayMode: true, throwOnError: true })
  assert.equal(tree.type, 'math')
  assert.throws(() => temml.__renderToMathMLTree('\\frac{a}{', { throwOnError: true }))
})

test('a passage selected in a reply is quoted in full', () => {
  const preview = '一段被选中的话。'.repeat(60)
  assert.equal(sanitizeMessageQuote({ messageId: 'm1', role: 'bot', senderName: 'Moby', preview })?.preview, preview)
  assert.equal(sanitizeMessageQuote({ messageId: 'm1', role: 'bot', senderName: 'Moby', preview: 'x'.repeat(3000) })?.preview.length, 1000)
})
