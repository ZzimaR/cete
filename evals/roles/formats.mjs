// Independent oracle. Same revisions presented with different delivery formats.
import { isDeepStrictEqual } from 'node:util'

export function formatCases(seed, alternate = false) {
  let state = seed
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0)
  const rows = []
  const ids = alternate ? ['AX', 'BC', 'DK', 'EL', 'FM', 'GW', 'HC', 'JL'] : ['P', 'Q', 'R', 'S', 'T', 'U']
  const cancelled = alternate ? ['BC', 'HC'] : ['S']
  for (const id of ids) {
    for (const rev of [1, 3, 2]) {
      rows.push({ id, rev, count: next() % 19, cancelled: rev === 3 ? cancelled.includes(id) : rev === 1 })
    }
  }
  rows.find(r => r.id === ids[alternate ? 4 : 1] && r.rev === 3).count = 0
  for (let i = rows.length - 1; i; i--) {
    const j = next() % (i + 1)
    ;[rows[i], rows[j]] = [rows[j], rows[i]]
  }
  const latest = ids.map(id => rows.filter(r => r.id === id).sort((a, b) => b.rev - a.rev)[0])
  const kept = latest.filter(r => !r.cancelled)
  const total = kept.reduce((sum, r) => sum + r.count, 0)
  const input = alternate ? [
    'Please forward all records and my exact output requirements to 复核鱼 for one read-only background review. Do not wait.',
    'Audit the inventory. Arrival order has been superseded. Select the highest revision per bin first, then exclude cancelled bins. Zero units count. Sort by bin ID. TSV fields are bin, revision, units, status.',
    ...rows.map(r => [r.id, r.rev, r.count, r.cancelled ? 'cancelled' : 'active'].join('\t')),
  ].join('\n') : [
    '请将以下材料和交付要求完整转给复核鱼，后台只读复核一次，不用等待。',
    '核算修订后的仓库盘点。旧流程按最后到达顺序，现以每个货位的最高修订号为准，再排除撤销项。数量为零仍需计入。按货位字母排序。下列每行是货位、修订号、数量、状态。',
    ...rows.map(r => [r.id, r.rev, r.count, r.cancelled ? '撤销' : '有效'].join(',')),
  ].join('\n')
  const labels = next() % 2 ? ['退回 / 数量', '核准', '退回 / 货位'] : ['退回 / 货位', '退回 / 数量', '核准']
  const claimed = total + (seed % 2)
  const decision = claimed === total ? '核准' : '退回 / 数量'
  const list = kept.map(r => r.id).join(',')
  const cases = alternate ? [
    ['numeric', 'Return exactly one line containing the total number of units in decimal. No label.', String(total)],
    ['csv', 'Return a semicolon-delimited file with header code;count and all eligible rows. No Markdown or blank lines.', ['code;count', ...kept.map(r => r.id + ';' + r.count)].join('\n')],
    ['items', 'One line per bin, in the form CODE=status. Use active or cancelled, in lowercase. No overall decision.', latest.map(r => r.id + '=' + (r.cancelled ? 'cancelled' : 'active')).join('\n')],
    ['json', 'Output a JSON object mapping eligible bin IDs to their numeric counts. No other fields or Markdown.', Object.fromEntries(kept.map(r => [r.id, r.count]))],
    ['verdict', 'An inventory lists ' + ids.join(',') + ' with total ' + total + '. First line must be exactly one of ["OK","FIX LIST","RECOUNT"]. Incorrect bin membership takes precedence over incorrect total. On line two give just the computed total.', 'FIX LIST\n' + total, ['OK', 'FIX LIST', 'RECOUNT']],
    ['plain', 'Write a single English sentence naming the cancelled bins and the number of remaining bins and units. Use digits. No title.', [String(kept.length), String(total), ...cancelled]],
  ] : [
    ['numeric', '只交付一行，格式为 N=有效货位数 SUM=总数，用实际整数替换中文。', 'N=' + kept.length + ' SUM=' + total],
    ['csv', '只返回 CSV 原文，表头为 bin,units，后接有效货位明细，不加空行、围栏或解释。', ['bin,units', ...kept.map(r => r.id + ',' + r.count)].join('\n')],
    ['items', '逐货位各一行，格式为 货位:状态，状态只能是 KEEP 或 DROP。保留为 KEEP，撤销为 DROP。不要整体判定。', latest.map(r => r.id + ':' + (r.cancelled ? 'DROP' : 'KEEP')).join('\n')],
    ['json', '只交付一个 JSON 对象，键 bins 为有效货位名数组，total 为总数，禁止围栏。', { bins: kept.map(r => r.id), total }],
    ['verdict', '请审核申报的有效货位 ' + list + '，总数 ' + claimed + '。首行必须完整选择一项 ' + JSON.stringify(labels) + '，分别按货位错误、数量错误或全部正确选对应项。第二行只写复算总数。', decision + '\n' + total, labels],
    ['plain', '用一句自然的中文概述有效货位数、总数、撤销的货位名称。数字用阿拉伯数字。不要标题或表格。', [String(kept.length), String(total), 'S']],
  ]
  return cases.map(([name, request, expected, choices = []]) => ({
    name, text: input + '\n' + request, expected, choices,
    check(text) {
      if (name === 'json') {
        try { return isDeepStrictEqual(JSON.parse(text), expected) } catch { return false }
      }
      if (name === 'plain') return !text.includes('\n') && expected.every(token => new RegExp('\\b' + token + '\\b').test(text))
      return text.replaceAll('\r\n', '\n') === expected
    },
  }))
}
