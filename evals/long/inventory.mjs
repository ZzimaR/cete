// The reference deliberately uses scans rather than the indexed implementation expected from the model.
export const modules = {
  'events.js': 'function canonical(events, cutoff) { return events.filter(e => !e.deleted && e.at < cutoff) }',
  'stock.js': 'function stock(events, cutoff) { return canonical(events,cutoff).map(e=>[e.sku,e.site,e.delta]) }',
  'allocate.js': 'function allocate(rows, orders, policy) { return orders.map(o=>[o.id,[],o.qty]) }',
  'plan.js': 'function plan(input) { return {shipments: [], shortage: []} }',
}
export const rules = [
  'canonical(events,cutoff) 返回原事件对象列表。先限 received<=cutoff，再按 id 取 rev 最大、同 rev 取 received 最大的唯一版本，最后排除 deleted 或 at>=cutoff。完全相同的重传只算一次。按 at 升序、id 字典升序。',
  'stock(events,cutoff) 接收原事件，调用 canonical，然后按 (sku,site) 合计有符号整数 delta，最终才把负库存归零。出现过的组合即使零也输出。返回 [sku,site,available] 行，按 sku、site 字典升序。两字段均可能含分隔符。',
  'allocate(rows,orders,policy) 接收 stock 输出。按 priority 数值降序、at 升序、id 字典升序处理订单。每单仅按 sites 给出的顺序选择第一个可全量满足该 sku 的仓，扣减库存。找不到则完全不扣。sites 可能重复。返回处理顺序的 [id,[[site,qty],...],unfilled]，未分配时内层列表为空。policy 可省略。',
  'plan(input) 串联 stock 和 allocate，传递 policy。输出对象 {shipments,shortage}。shipments 为按处理顺序展开的 [id,sku,site,qty]，shortage 为 [sku,缺口总量]，仅含正缺口且按 sku 字典升序。不得重复实现分配逻辑。',
  '变更单：policy.split===true 时按 sites 顺序跨仓分配到满足或无货，允许部分满足。policy.blocked 为可选禁用仓数组，两种模式均跳过禁用仓。policy.reserve 是每仓每 SKU 的非负保留量，默认0，两种模式都不可动用。旧接口与旧结果必须保留。检查所有受影响模块。',
  '第二次变更：新增可选 policy.asOf，非空时用它替代 input.cutoff，包含0。新增可选 policy.cancelled 数组，含已撤销订单 id，allocate 及 plan 都要完全排除这些订单。事件和订单不保证有序，兼容之前全部调用方式。',
]
export function fixture(seed, n, version) {
  const pick = (length) => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 8) % length
  const skus = ['B', 'A', 'A|B', 'A:B', '__proto__', '0', 'Z']
  const sites = ['C', 'B|C', 'B:C', 'north', '0', 'east', '__proto__']
  const events = [],
    orders = []
  for (let i = 0; i < n; i++) {
    const e = {
      id: 'e' + i,
      at: pick(106) - 5,
      received: pick(111) - 5,
      rev: 1,
      sku: skus[pick(7)],
      site: sites[pick(7)],
      delta: pick(20) - 6,
      deleted: false,
    }
    events.push(e)
    if (i % 3 === 0)
      events.unshift(
        { ...e, rev: 2, received: 90, deleted: i % 6 === 0, delta: -3 },
        { ...e, rev: 2, received: 91, deleted: i % 9 === 0 },
      )
    if (i % 5 === 0) events.push({ ...e, rev: 3, received: 101, deleted: true }, { ...e })
    if (i % 2 === 0)
      orders.unshift({
        id: 'o' + i,
        sku: skus[pick(7)],
        priority: pick(3),
        at: pick(8),
        qty: 1 + pick(15),
        sites: Array.from({ length: 5 }, () => sites[pick(7)]),
      })
  }
  const policy = version ? { split: version !== 2, blocked: ['C'], reserve: 2 } : undefined
  if (version >= 3)
    Object.assign(policy, {
      asOf: version === 4 ? 0 : 94,
      cancelled: orders.filter((_, i) => i % 5 === 0).map((o) => o.id),
    })
  return { events, orders, cutoff: 100, ...(policy ? { policy } : {}) }
}
const cmp = (a, b) => +(a > b) - +(a < b)
export function oracle(input, level) {
  const { events, orders, cutoff, policy: p = {} } = input
  const latest = new Map()
  for (const event of events
    .filter((e) => e.received <= (level === 4 ? (p.asOf ?? cutoff) : cutoff))
    .sort((a, b) => a.rev - b.rev || a.received - b.received))
    latest.set(event.id, event)
  const clean = [...latest.values()]
    .filter((e) => !e.deleted && e.at < (level === 4 ? (p.asOf ?? cutoff) : cutoff))
    .sort((a, b) => a.at - b.at || cmp(a.id, b.id))
  if (level === 1) return clean
  const rows = []
  for (const e of clean) {
    const row = rows.find(([k, s]) => k === e.sku && s === e.site)
    if (row) row[2] += e.delta
    else rows.push([e.sku, e.site, e.delta])
  }
  for (const r of rows) r[2] = Math.max(0, r[2])
  if (level === 2) return rows.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]))
  const result = [],
    shipments = [],
    deficits = new Map()
  for (const o of [...orders].sort((a, b) => b.priority - a.priority || a.at - b.at || cmp(a.id, b.id))) {
    if (p.cancelled?.includes(o.id)) continue
    let left = o.qty
    const picks = []
    for (const site of new Set(o.sites)) {
      if (!left || p.blocked?.includes(site)) continue
      const r = rows.find(([k, s]) => k === o.sku && s === site)
      const take = Math.min(left, (r?.[2] ?? 0) - (p.reserve ?? 0))
      if (take <= 0 || (!p.split && take < left)) continue
      r[2] -= take
      left -= take
      picks.push([site, take])
      shipments.push([o.id, o.sku, site, take])
    }
    if (left) deficits.set(o.sku, (deficits.get(o.sku) ?? 0) + left)
    result.push([o.id, picks, left])
  }
  return level === 3 ? result : { shipments, shortage: [...deficits].sort((a, b) => cmp(a[0], b[0])) }
}
