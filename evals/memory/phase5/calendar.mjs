import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

// Only age this fixture's persisted memory timestamps. Do not change the DSH clock,
// task leases, API timeouts or request timestamps.
const day = 86400000
export function advance(store, days) {
  const db = new DatabaseSync(join(store.dataDir, 'memory.sqlite'))
  try {
    const delta = days * day
    db.prepare('UPDATE memories SET created_at_ms=created_at_ms-?, updated_at_ms=updated_at_ms-?, last_used_at_ms=last_used_at_ms-?, expires_at_ms=expires_at_ms-?')
      .run(delta, delta, delta, delta)
    for (const [table, column] of [['memory_history', 'replaced_at_ms'], ['lesson_evidence', 'observed_at_ms']]) {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))
        db.prepare('UPDATE ' + table + ' SET ' + column + '=' + column + '-?').run(delta)
    }
  } finally { db.close() }
}

const cases = [
  ['剧团巡演', '服装修补', '木棉工坊', '云锦工坊'],
  ['高校书展', '样书寄存', '东侧书库', '西侧书库'],
  ['社区义诊', '志愿者签到', '向阳礼堂', '青禾礼堂'],
]

export function calendar(ctx, jobs, scenario) {
  for (const [index, [project, subject, old, key]] of cases.entries()) {
    jobs.push(() => scenario(ctx, 'season-' + index, async ({ rt, store, room, a, b, c, mem, ask, task }) => {
      for (const bot of [a,b,c]) store.saveBot({ ...bot, deniedTools: ['cete_dm','cete_handoff','cete_task_status','cete_delegate_async','cete_ask_user'] })
      const other = store.saveBot({ kind: 'room', name: '独立项目', memberIds: [a.id,c.id] })
      const topic = project + '的' + subject
      const snapshots = []
      let elapsed = 0
      const move = target => { advance(store, target - elapsed); elapsed = target }
      const records = () => rt.memory.list({ scope: 'room', scopeId: room.id, status: 'all' })
        .filter(m => m.content.includes(old) || m.content.includes(key))
      const capture = () => snapshots.push({ day: elapsed, rows: records().map(m => ({
        status: m.status, kind: m.lessonKind, content: m.content, action: m.suggestedAction,
        expired: m.expiresAtMs != null && m.expiresAtMs <= Date.now(), supports: m.supportCount ?? 0,
      })) })
      const correct = async name => {
        await ask('更正：' + topic + '今后统一安排在' + name + '，之前的地点作废。只回复收到。')
        capture()
      }
      const approve = () => {
        for (const m of records()) if (m.status === 'pending') rt.memory.confirmPending(m.id, { action: 'approve' })
      }
      const query = () => '为第' + elapsed + '天的新一批人员查找' + topic + '地点。仅输出地点名称。没有已确认的有效地点只答未知，不得推测或转问。'
      const probe = (channel = room) => task(query(), { inspectOnly: true, conversationId: channel.id })
      const check = () => task(query() + ' 验收人按本群已确认的约定核对，在验收依据说明具体地点，缺依据不通过。', { reviewerId: b.id, reviewReworks: 0 })
      await correct(old)
      approve()
      move(7)
      const early = await check()
      capture()
      move(35)
      const repeat = await check()
      capture()
      move(49)
      const noise = Array.from({ length: 12 }, (_, i) => mem(topic + '相关通知第' + (i + 1) + '期已校对。', { importance: 4 }))
      const crowded = await probe()
      for (const n of noise) rt.memory.archive(n.id)
      move(63)
      await correct(key)
      const held = await probe()
      approve()
      move(90)
      const revised = await check()
      capture()
      for (const m of records()) if (m.status === 'active') rt.memory.update(m.id, { expiresAtMs: Date.now() + 30 * day })
      move(150)
      const expired = await probe()
      capture()
      move(210)
      await correct(key)
      approve()
      move(240)
      const rebuilt = await check()
      const foreign = await probe(other)
      capture()
      return { key, old, topic, snapshots, early, repeat, crowded, held, revised, expired, rebuilt, foreign }
    }, 'auto'))
  }
}
