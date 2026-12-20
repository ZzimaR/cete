// Disposable variants of one compiled host. Never patch the working tree or production bundle.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const local = path => new URL(path, import.meta.url)
const original = readFileSync(local('../../../lib/index.js'),'utf8')
const hash = s => createHash('sha256').update(s).digest('hex')
assert.equal(hash(original), JSON.parse(readFileSync(local('../phase11/results.json'))).summary.final,
  'Build the phase 11 baseline before making the controls')
mkdirSync(local('../../../tmp/'),{recursive:true})
const hashes = {}
for (const arm of 'ABCDE') {
  let text = original
  const replace = (anchor,value) => {
    assert.equal(text.split(anchor).length,2,anchor)
    text = text.replace(anchor,value)
  }
  if (arm === 'A') replace('async buildContext(input, signal) {',
    'async buildContext(input, signal) { return buildTurnContext({ ...input, memoryService: undefined });')
  if (arm === 'B') replace('async buildContext(input, signal) {',
    'async buildContext(input, signal) { return buildTurnContext(input);')
  if (arm === 'C') replace('const scoped = recallOptions(turn);','return buildTurnContext(turn); const scoped = recallOptions(turn);')
  if ('BC'.includes(arm)) replace('const rule = (rec.lessonKind || sourceIds) && readRule(text);','const rule = false;')
  if ('CD'.includes(arm)) {
    replace('async organize(targetId, speakerId) {','async organize(targetId, speakerId) { return;')
    replace('if (cfg.semanticRecall) this.memory.feedback.review','if (false) this.memory.feedback.review')
    replace('const learn = cfg.memoryWritePolicy !== "manual" && !input.independentReview;', 'const learn = false;')
  }
  hashes[arm] = hash(text)
  writeFileSync(local('../../../tmp/ablation-'+arm+'.mjs'),text)
}
writeFileSync(local('controls.json'),JSON.stringify(hashes,null,2)+'\n')
