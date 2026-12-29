import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractExplicitRoomMentions, isDirectAssignment } from '../packages/contracts/src/mentions.ts'
import { planSpeakers, type ReplyOrder } from '../packages/contracts/src/speaker-plan.ts'

const members = ['Moby', 'Lumi', 'Orca'].map(name => ({ id: name, name }))
// "Moby+Lumi > Orca" is Moby and Lumi at the same time, then Orca.
const plan = (text: string, order?: ReplyOrder) =>
  planSpeakers(text, members, order).map(stage => stage.map(member => member.name).join('+')).join(' > ')

function check(cases: Record<string, string>) {
  for (const [text, expected] of Object.entries(cases)) assert.equal(plan(text), expected, text)
}

test('Names listed together answer at the same time, whatever joins them', () => {
  for (const joiner of [' ', ', ', '，', '、', ' 和 ', '和', ' 与 ', '跟', '及', ' 以及 ', ' and ', ', and ', ' & ', '&']) {
    const text = `@Moby${joiner}@Lumi 比较两个方案`
    assert.equal(plan(text), 'Moby+Lumi', text)
    assert.equal(isDirectAssignment(text, extractExplicitRoomMentions(text, members), true), true, text)
  }
  check({
    '@Moby、@Lumi 和 @Orca 各自给出意见': 'Moby+Lumi+Orca',
    '让 @Moby 和 @Lumi 比较两个方案': 'Moby+Lumi',
    'Hey @Moby and @Lumi, compare both options': 'Moby+Lumi',
    '这个方案 @Moby @Lumi 怎么看？': 'Moby+Lumi',
    '@Moby 你好': 'Moby',
  })
})

test('Separate jobs in one message run at the same time', () => {
  check({
    '@Moby 修复登录，@Lumi 写文档': 'Moby+Lumi',
    '@Moby fix login, @Lumi write the docs': 'Moby+Lumi',
    '@Moby fix login and @Lumi write the docs': 'Moby+Lumi',
    '@Moby: fix login. @Lumi: write the docs': 'Moby+Lumi',
    '- @Moby 修复登录\n- @Lumi 写文档\n- @Orca 查资料': 'Moby+Lumi+Orca',
    '@Moby 修复登录，同时请 @Lumi 写文档': 'Moby+Lumi',
    '@Moby 审查代码，@Lumi 检查文档，分别回复': 'Moby+Lumi',
  })
})

test('An order in the message makes later members wait', () => {
  check({
    '@Moby 写方案，然后 @Lumi 复核': 'Moby > Lumi',
    '@Moby 写方案，然后 @Lumi 和 @Orca 复核': 'Moby > Lumi+Orca',
    '@Moby 和 @Lumi 分别写方案，最后请 @Orca 汇总': 'Moby+Lumi > Orca',
    '先 @Moby 写方案，@Lumi 写实现': 'Moby > Lumi',
    '先由 @Moby 写，再由 @Lumi 审': 'Moby > Lumi',
    '@Moby 写方案，@Lumi 复核': 'Moby > Lumi',
    '@Moby 写方案 @Lumi 复核': 'Moby > Lumi',
    '@Moby 写完交给 @Lumi 复核': 'Moby > Lumi',
    '@Moby → @Lumi 写方案': 'Moby > Lumi',
    '@Moby fix login, then @Lumi review it': 'Moby > Lumi',
    '@Moby fix login and @Lumi review it': 'Moby > Lumi',
    '@Moby fix login, then ask @Lumi to review': 'Moby > Lumi',
    '@Moby fix login and hand it over to @Lumi': 'Moby > Lumi',
    '@Moby @Lumi 依次回答': 'Moby > Lumi',
    '@Orca 查资料，然后由 @Moby 写方案，最后由 Lumi 汇总': 'Orca > Moby > Lumi',
    '@Moby fix login, then ask Lumi to review': 'Moby > Lumi',
    '@Moby and @Lumi, answer one by one': 'Moby > Lumi',
    '@Moby and @Lumi list this in order to compare': 'Moby+Lumi',
    '@Moby 写方案，然后 @Lumi 复核，然后 @Moby 修改': 'Moby > Lumi > Moby',
    '@Moby 写方案，然后 @Moby 写测试': 'Moby',
  })
})

test('A member who is only talked about does not answer', () => {
  check({
    '@Moby review what @Lumi wrote': 'Moby',
    '@Moby 看看 @Lumi 写的方案': 'Moby',
    '@Moby 评价一下 @Lumi 的观点': 'Moby',
    '@Moby @Lumi compare this with @Orca': 'Moby+Lumi',
    '@Moby 请私信 @Lumi 核对，随后只由你回复。': 'Moby',
    '@Moby ask @Lumi about the login page': 'Moby',
    '@Moby 修复登录，不要让 @Lumi 参与': 'Moby',
    '@Moby fix login without @Lumi': 'Moby',
    '@Moby 看看最后由 Lumi 写的方案': 'Moby',
    '然后由 Lumi 汇总': '',
    '@Moby 请原样回复「感谢 @Lumi 提供的数据」': 'Moby',
    '@Moby 解释 `@Lumi 你好` 的含义': 'Moby',
    '谢谢 @Lumi 的帮助': '',
    '不要 @Lumi 回复': '',
    '大家怎么看？': '',
    // Nobody else is addressed, so the mention is the request.
    '问一下 @Lumi 登录页怎么改': 'Lumi',
    'What does @Lumi think?': 'Lumi',
  })
})

test('A chosen order overrides the wording', () => {
  assert.equal(plan('@Moby 写方案，然后 @Lumi 复核', 'together'), 'Moby+Lumi')
  assert.equal(plan('@Moby 和 @Lumi 比较方案', 'in-order'), 'Moby > Lumi')
  assert.equal(plan('@Moby 看看 @Lumi 写的方案', 'together'), 'Moby+Lumi')
  assert.equal(plan('@Moby @Lumi compare this with @Orca', 'in-order'), 'Moby > Lumi')
  assert.equal(plan('大家怎么看？', 'together'), '')
})

test('choosing a reply order never invites explicitly excluded members', () => {
  for (const order of ['together', 'in-order'] as const) {
    for (const text of [
      '@Moby fix login without @Lumi',
      '@Moby 修复，不要让 @Lumi 参与',
      '@Moby fix login without @Lumi and @Orca',
      '@Moby review what @Lumi wrote without @Lumi',
      '@Moby 修复，不要让 @Lumi 和 @Orca 参与',
    ]) assert.equal(plan(text, order), 'Moby', text)
    assert.equal(plan('不要让 @Lumi 和 @Orca 参与', order), '')
  }
  assert.equal(plan('@Moby review what @Lumi wrote without @Orca', 'together'), 'Moby+Lumi')
  assert.equal(plan('@Moby 看看 @Lumi 写的方案，不要让 @Orca 参与', 'in-order'), 'Moby > Lumi')
  assert.equal(plan('@Moby and @Lumi fix login without @Orca', 'in-order'), 'Moby > Lumi')
})

test('a later exclusion removes earlier assignments and empty stages', () => {
  for (const order of [undefined, 'together', 'in-order'] as const) {
    assert.equal(plan('@Moby @Lumi fix login without @Lumi', order), 'Moby')
    assert.equal(plan('@Moby 写方案，然后 @Lumi 复核，不要让 @Lumi 参与', order), 'Moby')
    assert.equal(plan('问问 @Lumi，不要让 @Lumi 参与', order), '')
  }
})

test('a request after a comma ends an exclusion while linked alternatives stay excluded', () => {
  for (const order of [undefined, 'together', 'in-order'] as const) {
    for (const text of [
      'Without @Moby, @Lumi please review',
      '除了 @Moby，@Lumi 来复核',
      'Without @Moby or @Orca, @Lumi please fix login',
    ]) assert.equal(plan(text, order), 'Lumi', text)
    for (const text of [
      '@Moby fix without @Lumi or @Orca',
      '@Moby 修复，不要让 @Lumi 或 @Orca 参与',
      '@Moby fix without @Lumi, @Orca',
      '@Moby 修复，不要让 @Lumi，@Orca 参与',
    ]) assert.equal(plan(text, order), 'Moby', text)
  }
})
