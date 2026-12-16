// The reference implementation operates on raw records without using SQLite.
export const files = ['clean', 'cohort', 'outcomes', 'report']
export const schema = {
  events: ['id', 'rev', 'received', 'uid', 'ts', 'kind', 'cents', 'deleted'],
  assignments: ['seq', 'uid', 'ts', 'arm', 'region', 'bot'],
  config: ['cutoff', 'days'],
  clean: ['id', 'uid', 'ts', 'kind', 'cents'],
  cohort: ['uid', 'start', 'arm', 'region'],
  outcomes: ['uid', 'arm', 'region', 'buyer', 'retained', 'net'],
  report: ['region', 'arm', 'n', 'buyers', 'retained', 'net', 'rate_bp', 'lift_bp'],
}
export const specs = [
  '每个事件 id 在 received <= cutoff 的版本中按 rev 最大、再按 received 最大取一条（保证唯一），之后才排除 deleted=1 或 ts >= cutoff。保留所有其他事件，不按入组过滤。',
  '每个 uid 按 ts 最早、再按 seq 最小选首次随机分组，跨组也固定首次。随后排除首次 bot=1 和随访不足者。start 为首次 ts，完整随访要求 start + days*86400 <= cutoff。',
  '每个 cohort 用户一行，无事件也保留。只用 clean 中 [start,start+days*86400) 的事件。buyer 为有 purchase 的 0/1 指示，retained 为窗口最后 24 小时内有 visit 的 0/1 指示。net 为所有 purchase 的 cents 减所有 refund 的 cents，可负，不算 visit。',
  '按 region 和 arm 汇总 outcomes，加上跨地区 region="ALL" 的各组汇总。只输出非空组。n 为人数，buyers、retained、net 为三列合计。rate_bp 为 10000*buyers/n 四舍五入到整数。lift_bp 为同地区本组减 C 组的已取整 rate_bp，C 自己为 0，缺 C 则 NULL。',
]
export function sample(seed, size, days) {
  const rand = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * n)
  }
  const day = 86400, cutoff = 100 * day
  const events = [], assignments = []
  let seq = 0, id = 0
  for (let uid = 1; uid <= size; uid++) {
    const start = cutoff - (uid % 9 === 0 ? 14 : uid % 11 === 0 ? 7 : 3 + rand(28)) * day
    const region = ['E', 'W', 'N', 'S', 'X'][rand(5)]
    const arm = region === 'X' || rand(2) ? 'T' : 'C'
    assignments.unshift([++seq, uid, start, arm, region, Number(rand(15) === 0)])
    if (rand(3) === 0) assignments.unshift([++seq, uid, start + rand(2), arm === 'C' ? 'T' : 'C', 'W', 0])
    if (uid % 13 === 0) continue
    for (const offset of [-1, 0, rand(14)*day, 6*day, 7*day, 13*day, 14*day]) {
      const ts = start + offset
      const kind = ['visit', 'visit', 'refund', 'purchase'][rand(4)]
      const row = [++id, 1, ts + 1, uid, ts, kind, 1 + rand(5000), 0]
      events.push(row)
      if (rand(3) === 0) {
        events.push([id, 2, ts + 2, uid, ts, 'visit', 0, 0])
        events.push([id, 2, ts + 3, uid, ts, kind, 93, rand(2)])
      }
      if (rand(4) === 0) events.push([id, 3, cutoff + 1, uid, ts, 'purchase', 999, 1])
    }
  }
  return { events: events.reverse(), assignments, config: [[cutoff, days]] }
}

export function reference({ events, assignments, config: [[cutoff, days]] }) {
  const latest = new Map(), first = new Map(), users = new Map()
  for (const row of events) {
    const [id, rev, received] = row, old = latest.get(id)
    if (received <= cutoff && (!old || rev > old[1] || (rev === old[1] && received > old[2]))) latest.set(id, row)
  }
  for (const row of assignments) {
    const [seq, uid, ts] = row, old = first.get(uid)
    if (!old || ts < old[2] || (ts === old[2] && seq < old[0])) first.set(uid, row)
  }
  const clean = [], cohort = [], totals = new Map()
  const duration = days * 86400
  for (const [, uid, start, arm, region, bot] of first.values()) {
    if (bot || start + duration > cutoff) continue
    cohort.push([uid, start, arm, region])
    users.set(uid, [uid, arm, region, 0, 0, 0])
  }
  for (const [id,,,uid,ts,kind,cents,deleted] of latest.values()) {
    if (deleted || ts >= cutoff) continue
    clean.push([id, uid, ts, kind, cents])
    const user = users.get(uid), elapsed = ts - first.get(uid)[2]
    if (!user || elapsed < 0 || elapsed >= duration) continue
    if (kind === 'purchase') { user[3] = 1; user[5] += cents }
    if (kind === 'refund') user[5] -= cents
    if (kind === 'visit' && elapsed >= duration - (days === 14 ? 3 : 1) * 86400) user[4] = 1
  }
  const outcomes = [...users.values()]
  for (const [, arm, region, buyer, retained, net] of outcomes) {
    for (const key of [region, 'ALL']) {
      const group = totals.get(key + arm) ?? [key, arm, 0, 0, 0, 0]
      group[2]++
      group[3] += buyer
      group[4] += retained
      group[5] += net
      totals.set(key + arm, group)
    }
  }
  const report = [...totals.values()]
  for (const row of report) row.push(Math.round(10000 * row[3] / row[2]))
  for (const row of report) {
    const base = totals.get(row[0] + 'C')
    row.push(base ? row[6] - base[6] : null)
  }
  return { clean, cohort, outcomes, report }
}

// The randomized public sample may miss the gap between 48h and 72h.
export function retentionBoundary(days) {
  const cutoff = days * 86400
  const offsets = [0, 1, 86400, 86401, 172801, 259200, 259201]
  return {
    config: [[cutoff, days]],
    assignments: offsets.map((_, i) => [i, i, 0, 'C', 'E', 0]),
    events: offsets.map((offset, i) => [i, 1, cutoff, i, cutoff - offset, 'visit', 0, 0]),
  }
}
