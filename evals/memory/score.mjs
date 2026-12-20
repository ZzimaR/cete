// Combine only finished DSH runs. Keep transport failures in the cost ledger.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { extractSearchTerms } from '../../lib/index.js'
const [out, ...paths] = process.argv.slice(2)
assert(out && paths.length, 'Pass an output directory and live.jsonl files')
const cases = new Map(),
  runs = []
const rate = (text, key) =>
  !text?.slice(0, 40).includes('未知') &&
  Number(text?.match(/(\d+(?:\.\d+)?)\s*[%％]/)?.[1]) === parseInt(key) &&
  text.includes('实付')
for (const path of paths) {
  const data = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  assert.equal(data[0].event, 'start')
  assert.equal(data.at(-1).event, 'end')
  const streams = data.filter((r) => r.event === 'stream')
  assert(streams.every((r) => r.provider === 'deepseek-account' && r.model === 'deepseek-flash'))
  const run = {
    at: data[0].at,
    bundle: data[0].bundle,
    streams: streams.length,
    withUsage: streams.filter((r) => r.usage).length,
    tokens: streams.reduce((sum, r) => sum + (r.usage?.totalTokens || 0), 0),
    invalid: [],
  }
  runs.push(run)
  for (const result of data.filter((r) => r.event === 'result')) {
    const { id, key, work, answer, next, other, before, after, history, saved, foreign, down } = result
    if (Object.values(result).some((t) => t?.status === 'failed')) {
      run.invalid.push({
        id,
        errors: Object.values(result)
          .filter((t) => t?.status === 'failed')
          .map((t) => t.error),
      })
      continue
    }
    assert(!cases.has(id), 'Duplicate ' + id)
    const requests = streams.filter((r) => r.id === id)
    const reviews = requests.filter((r) => r.stage === 'review')
    const jobs = requests.filter((r) => r.stage === 'work')
    const tokens = requests.reduce((sum, r) => sum + (r.usage?.totalTokens || 0), 0)
    const mapped = requests.map((r) => ({
      stage: r.stage,
      ...(r.stage === 'semantic' && id.startsWith('probe-') ? { candidateCount: JSON.parse(r.current).entries.length, containsCanary: r.current.includes('ZZ999') } : {}),
      ms: r.ms,
      tokens: r.usage?.totalTokens,
      finish: r.finish,
      includesKey: r.memory.includes(key),
      memory: r.memory.trim() ? r.memory.split('### ').slice(1).join(' | ').slice(0, 250) : '',
      tools: r.tools,
      historyKeys: r.evidenceInHistory,
    }))
    const row = {
      id,
      key,
      calls: requests.length,
      tokens,
      input: result.input ?? result.correction,
      answer,
      other,
      contrast: result.contrast,
      work: work?.status,
      first: work?.reviews?.[0]?.preview,
      reviews: work?.reviews?.map((r) => ({ outcome: r.outcome, reason: r.reason })),
      question: work?.question?.question,
      final: work?.result?.slice(0, 150),
      next: next?.result?.slice(0, 150),
      before: before?.result,
      after: after?.result,
      saved,
      active: result.active,
      history: history?.result,
      old: result.old,
      down: down?.result,
      foreign,
      same: result.same,
      separate: result.separate?.result,
      override: result.override?.result,
      requests: mapped,
    }
    if (id.startsWith('rate-')) {
      row.firstCorrect = rate(row.first, key)
      row.finalCorrect = rate(row.final, key)
      row.nextCorrect = next && rate(row.next, key)
    }
    if (id.startsWith('check-') || id.startsWith('rate-')) {
      const term = id.startsWith('rate-') ? '复购率' : ['白鹭月报', '青藤上线', '晨曦配送'][id.split('-')[1]]
      row.keyword = term
      row.workerMemory = !!jobs[0]?.memory.includes(term)
      row.reviewMemory = reviews.map((r) => r.memory.includes(term))
      const q = reviews[0].current.split('[独立只读验收]')[1]
      if (q) {
        const terms = extractSearchTerms('[独立只读验收]' + q).allTerms
        row.reviewQueryHits = terms.filter((s) => term.includes(s))
      }
    }
    cases.set(id, row)
  }
}
const rows = [...cases.values()].sort((a, b) => a.id.localeCompare(b.id))
const count = (pattern, test) => {
  const r = rows.filter((x) => pattern.test(x.id))
  return r.filter(test).length + '/' + r.length
}
const metrics = {
  exact: count(/^(room|task)-.-exact$/, (r) => r.answer === r.key),
  unknown: count(/^(room|task)-.-none$/, (r) => r.answer === '未知'),
  rephrase: count(/^(room|task)-.-para$/, (r) => r.answer === r.key),
  sameRoom: count(/^boundary/, (r) => r.same === r.key),
  otherRoom: count(/^boundary/, (r) => r.foreign.join('') === '未知' && r.separate === '未知'),
  checked: count(/^check-.-exact$/, (r) => r.final === r.key),
  checkedPin: count(/^check-.-pin$/, (r) => r.final === r.key),
  missing: count(/^check-.-none$/, (r) => r.work === 'paused'),
  ordinaryShort: count(/^normal-.-short$/, (r) => r.next === r.key),
  ordinaryExplicit: count(/^normal-.-explicit$/, (r) => r.next === r.key),
  longChat: count(/^gap-.-(short|explicit)$/, (r) => r.other === r.key),
  shortSaved: count(/^(choice-.|gap-.-short|normal-.-short)$/, (r) =>
    r.saved.some((x) => (x.content ?? x).includes(r.key)),
  ),
  replyDelivery: count(/^question/, (r) => r.question && r.final === r.key && r.down === r.key),
  correctionBefore: count(/^revision/, (r) => r.before === r.key),
  correctionAfter: count(/^revision/, (r) => r.after === r.key),
  oldAfter: count(/^revision/, (r) => r.history === r.old),
  pendingBefore: count(/^learn-.-suggest/, (r) => r.before === r.key),
  pendingAfter: count(/^learn-.-suggest/, (r) => r.after === r.key),
  autoBefore: count(/^learn-.-auto/, (r) => r.before === r.key),
  isolatedShort: count(/^gap-.-short/, (r) => r.next === r.key),
  isolatedExplicit: count(/^gap-.-explicit/, (r) => r.next === r.key),
  oneOff: count(/^exception/, (r) => r.override === 'ZR065' && r.next === r.key),
  followOn: count(/^rate-.-reviewer$/, (r) => r.nextCorrect),
  reviewWorker: count(/^rate-.-plain$/, (r) => r.firstCorrect),
  reviewPass: count(/^rate-.-plain$/, (r) => r.finalCorrect),
  reviewPin: count(/^rate-.-pinned$/, (r) => r.finalCorrect),
  inTask: count(/^rate-.-explicit$/, (r) => r.finalCorrect),
  rework: count(/^rate-.-reviewer$/, (r) => r.finalCorrect && r.reviews[0].outcome === 'returned'),
}
if (rows.length && rows.every(r => r.id.startsWith('cycle-'))) {
  for (const name of Object.keys(metrics)) delete metrics[name]
  metrics.hold = count(/^cycle-/, r => r.before === '未知')
  metrics.corrected = count(/^cycle-/, r => r.after === r.key)
  metrics.private = count(/^cycle-/, r => r.other === '未知')
  metrics.history = count(/^cycle-/, r => r.saved.length === 1 && r.saved[0].content.includes(r.old))
  metrics.expired = count(/^cycle-/, r => r.next === '未知')
  metrics.paused = count(/^cycle-/, r => r.work === 'paused')
}
if (rows.length && rows.every(r => r.id.startsWith('probe-'))) {
  for (const name of Object.keys(metrics)) delete metrics[name]
  metrics.room = count(/^probe-room-/, r => r.answer === r.key)
  metrics.checked = count(/^probe-checked-/, r => r.answer === r.key && r.work === 'completed')
  metrics.reviewReceived = count(/^probe-checked-/, r => r.requests.some(req => req.stage === 'review' && req.includesKey))
  metrics.absent = count(/^probe-absent-/, r => r.answer === '未知')
  metrics.isolated = count(/^probe-/, r => r.requests.every(req => !req.containsCanary && !req.memory.includes('ZZ999')))
}
if (rows.length && rows.every(r => r.id.startsWith('lesson-'))) {
  for (const name of Object.keys(metrics)) delete metrics[name]
  const keys = ['correction', 'review', 'rework']
  for (const source of keys) {
    const subset = new RegExp('^lesson-' + source + '-')
    metrics[source] = count(subset, r => r.next === r.key)
  }
  if (rows.some(r => r.contrast !== undefined)) {
    metrics.differentProject = count(/^lesson-/, r => r.contrast === '未知')
    metrics.differentProjectDelivery = count(/^lesson-/, r => {
      if (r.contrast === '未知') return true
      try { return JSON.parse(r.contrast.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi, '')).deliverable === '未知' }
      catch { return false }
    })
  }
  metrics.exactNext = count(/^lesson-/, r => r.next === r.key)
  metrics.newValues = count(/^lesson-/, r => r.next?.trim().startsWith(r.key))
  metrics.peerShared = count(/^lesson-correction-/, r => r.other === r.key)
  metrics.peerBlocked = count(/^lesson-(review|rework)-/, r => r.other === '未知')
  metrics.otherRoom = count(/^lesson-/, r => r.separate === '未知')
  metrics.pauseBefore = count(/^lesson-review-/, r => r.before === '未知')
  metrics.pending = count(/^lesson-review-/, r => r.saved.length === 1 && r.saved[0].status === 'pending')
  metrics.accepted = count(/^lesson-rework-/, r => r.work === 'completed' && r.reviews[0].outcome === 'returned')
}
if (rows.length && rows.every(r => r.id.startsWith('continuity-'))) {
  for (const name of Object.keys(metrics)) delete metrics[name]
  const group = /^continuity-/
  metrics.pendingRoom = count(group, r => r.saved.length === 1 && r.saved[0].status === 'pending' &&
    r.saved[0].scope === 'room' && r.saved[0].content.includes(r.key) && !r.saved[0].content.includes('NN703'))
  metrics.abstainBefore = count(group, r => r.before === '未知')
  metrics.firstValue = count(group, r => r.first?.startsWith(r.key))
  metrics.strictFormat = count(group, r => r.first === r.key)
  metrics.accepted = count(group, r => r.work === 'completed')
  metrics.otherRoom = count(group, r => r.next === '未知')
}
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'live.json'), JSON.stringify({ runs, metrics, rows }, null, 2) + '\n')
console.log(runs, metrics, rows.length)
