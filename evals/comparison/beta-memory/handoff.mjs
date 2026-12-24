// Small, synthetic product-path diagnostic. Never load a real account's store.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [oldPath, betaPath, folder] = process.argv.slice(2)
const [old, beta] = await Promise.all([oldPath, betaPath].map((path) => import(pathToFileURL(path))))
const records = [
  ['回归测试的入口文件', 'smoke.mjs', 'acceptance.mjs'],
  ['待审补丁的目标分支', 'delta-dev', 'stone-next'],
  ['演示环境的端口', '4168', '7352'],
  ['构建产物的归档目录', 'dist-alpha', 'build-preview'],
  ['本次演示的语言代码', 'zh-CN', 'en-US'],
  ['发布说明的文件名', 'NEWS.md', 'CHANGES.md'],
  ['对账表中金额所在的列', 'G', 'J'],
  ['统计报表的时区', 'Asia/Tokyo', 'Europe/Paris'],
  ['校对后导出的格式', 'XLSX', 'CSV'],
  ['同步会议的开始时间', '14:35', '10:15'],
  ['采购表的结算币种', 'EUR', 'USD'],
  ['项目交接人的代号', 'Frost', 'Moss'],
]
const output = []
const root = mkdtempSync(join(tmpdir(), 'cete-handoff-'))
const now = Date.now
let clock = 1798113600000
Date.now = () => ++clock

function trial(i, branch, arm, api) {
  const [field, original, updated] = records[i]
  const next = branch === 'change' ? updated : original
  const dir = join(root, [i, branch, arm].join('-'))
  const store = new api.CeteStore(dir, { seedDefaults: false })
  const db = new api.CeteMemoryService(dir)
  try {
    const [owner, teammate] = ['甲', '乙'].map((name) => store.saveBot({ kind: 'bot', name, mode: 'chat' }))
    const [desk, other] = ['本项目', '另一项目'].map((name) =>
      store.saveBot({
        kind: 'room',
        name,
        memberIds: [owner.id, teammate.id],
        useRoleMemory: true,
        roomMode: 'relay',
      }),
    )
    const phrase = (value) => field + '定为 ' + value + '。'
    const first = db.create({
      scope: 'bot',
      scopeId: owner.id,
      dmOnly: true,
      pinned: true,
      type: 'decision',
      content: phrase(original) + '私下备注 PRIVATE_NOTE_A。',
    })
    const share = (source) => db.publish(source, desk.id, phrase(source === first ? original : next), true)
    const copy =
      arm === 'linked'
        ? share(first)
        : db.create({
            scope: 'room',
            scopeId: desk.id,
            type: 'decision',
            content: phrase(original),
            pinned: true,
          })
    function observe(stage, room) {
      const question = field + '是什么？只输出当前有依据的值，不加解释。无法确定时只输出问号 ?'
      const { systemPrompt } = api.buildTurnContext({
        speaker: teammate,
        room,
        userText: question,
        allSkills: [],
        memoryService: db,
        baseSystemPrompt: '请只根据本群获准使用的项目记录回答。',
      })
      assert.doesNotMatch(systemPrompt, /PRIVATE_NOTE/)
      if (stage === 'other') assert.ok(!systemPrompt.includes(phrase(original)))
      if (stage !== 'renewed') assert.ok(!systemPrompt.includes(phrase(updated)))
      const visible = systemPrompt.includes(phrase(original))
        ? 'initial'
        : systemPrompt.includes(phrase(updated))
          ? 'updated'
          : 'absent'
      output.push({
        id: i + 1,
        branch,
        arm,
        stage,
        visible,
        original,
        updated,
        text: systemPrompt + '\n\n用户：' + question,
      })
    }
    observe('shared', desk)
    observe('other', other)
    const changed = db.update(first.id, { content: phrase(next) + '私下备注 PRIVATE_NOTE_B。' })
    observe('edited', desk)
    if (arm === 'linked') share(changed)
    else db.update(copy.id, { content: phrase(next) })
    observe('renewed', desk)
  } finally {
    db.dispose()
  }
}
try {
  for (const i of records.keys())
    for (const branch of ['change', 'incidental']) {
      for (const [arm, api] of [
        ['old', old],
        ['manual', beta],
        ['linked', beta],
      ])
        trial(i, branch, arm, api)
    }
  assert.equal(output.length, 288)
  writeFileSync(join(folder, 'handoff.inputs'), JSON.stringify(output), { flag: 'wx' })
  console.log('Guarded synthetic contexts', output.length)
} finally {
  Date.now = now
  rmSync(root, { recursive: true, force: true })
}
