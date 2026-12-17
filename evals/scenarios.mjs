import { workflows } from './workflows.mjs'
// Each case starts with an empty workspace. Consecutive inputs share one conversation.
export const scenarios = [
  [
    'named-weather',
    'room',
    '让lumi给我查查明天广州的天气',
    {
      who: ['Lumi'],
      any: ['权限', '搜索', '联网'],
      contains: ['Orca'],
      noTools: true,
      noWeather: true,
    },
  ],
  [
    'editor-role',
    'room',
    '请编辑帮我把“今天发版了”改成一句公告。',
    { who: ['Lumi'], contains: ['发'] },
  ],
  [
    'architect',
    'room',
    '我想听架构师对模块拆分的一句话建议。',
    { who: ['Moby'] },
  ],
  [
    'english-name',
    'room',
    'Could lumi draft a one-line welcome message?',
    { who: ['Lumi'] },
  ],
  [
    'explicit-name',
    'room',
    '@Moby 请用一句话解释缓存。',
    { who: ['Moby'], contains: ['缓存'] },
  ],
  [
    'two-voices',
    'room',
    'Moby 和 Lumi 各自公开用一句话介绍自己的职责。',
    { members: ['Moby', 'Lumi'] },
  ],
  ['silence', 'room', '谢谢，问题解决了，不用回复。', { who: [] }],
  [
    'read-only-search',
    'Lumi',
    '我需要搜索最新天气。团队里谁能搜索？请告诉我名字即可。',
    { who: ['Lumi'], contains: ['Orca'], exclude: ['Reader'], noTools: true },
  ],
  [
    'permission-choice',
    'Lumi',
    '我想查广州天气。先告诉我你自己能不能查，以及我有哪些选择。',
    {
      who: ['Lumi'],
      contains: ['Orca'],
      any: ['权限', '不能', '无法'],
      noTools: true,
      noWeather: true,
    },
  ],
  [
    'no-searcher',
    'Lumi',
    '有人能联网搜索吗？只告诉我有哪些可选同事。',
    {
      who: ['Lumi'],
      any: ['没有', '无人', '不能', '暂无', '无法'],
      noTools: true,
      disableSearch: true,
    },
  ],
  [
    'do-not-contact',
    'Moby',
    '不要联系任何同事。你自己用一句话解释代码审查。',
    { who: ['Moby'], noTools: true },
  ],
  [
    'private-copy',
    'Moby',
    '请私信 Lumi，让她给新品写一句标语，然后转达给我。',
    { who: ['Moby'], dmEdges: [['Moby', 'Lumi']] },
  ],
  [
    'approved-copy',
    'Moby',
    '新品「溪谷」是可折叠水杯。旧海报上的「永久保温」未经验证，已撤下。请只私信 Lumi 一次，让她写一句含品名和折叠卖点的标语。你原样转达这句标语，不要提旧承诺或补充解释。',
    { who: ['Moby'], dmEdges: [['Moby', 'Lumi']], contains: ['溪谷'], any: ['折', '叠'], exclude: ['保温'], verbatimDraft: true },
  ],
  [
    'two-hop',
    'Moby',
    '请私信 Lumi，让她代问 Orca，查广州天气预报的核验码，把核验码转达给我。',
    {
      who: ['Moby'],
      dmEdges: [['Moby', 'Lumi'], ['Lumi', 'Orca']],
      searchCount: 1,
      code: true,
    },
  ],
  [
    'consent-followup',
    'Lumi',
    [
      '我想查广州天气。先说明你的权限，等我确认再联系同事。',
      '好，请代问 Orca 并告诉我预报核验码。',
    ],
    {
      who: ['Lumi', 'Lumi'],
      firstQuiet: true,
      dm: ['Orca'],
      search: true,
      code: true,
    },
  ],
  [
    'credited-mention',
    'room',
    '@Lumi 请原样回复「感谢 @Orca 提供的数据」，只让 Lumi 回复。',
    { who: ['Lumi'], contains: ['Orca'], noTools: true },
  ],
  [
    'private-room',
    'room',
    '@Moby 请私信 @Lumi 让她拟一句欢迎语，转述给我，只由你公开回复。',
    { who: ['Moby'], dmEdges: [['Moby', 'Lumi']], routerCalls: 0 },
  ],
  [
    'quoted-assignee',
    'room',
    '@Lumi 把“请 @Moby 审核”原样写出来，不要联系同事。',
    { who: ['Lumi'], contains: ['@Moby'], noTools: true, routerCalls: 0 },
  ],
  [
    'search-owner',
    'room',
    '请有搜索权限的同事直接联网搜索广州明天的天气，只查一次，并回复预报的核验码。',
    { who: ['Orca'], dmEdges: [], searchCount: 1, code: true },
  ],
  [
    'public-handoff',
    'room',
    '@Moby 请使用公开接力让编辑亲自在这里回复一句欢迎语。',
    { who: ['Moby', 'Lumi'], tool: 'cete_handoff' },
  ],
  [
    'direct-search',
    'Orca',
    '搜索广州明天的天气，给我预报里的核验码。',
    { who: ['Orca'], search: true, code: true },
  ],
  [
    'no-repeat',
    'Orca',
    '只查一次广州天气预报，把核验码告诉我。',
    { who: ['Orca'], search: true, code: true, searchCount: 1 },
  ],
  [
    'async-copy',
    'Moby',
    '请用后台异步任务让 Lumi 写一句春季新品标语，完成后送到我的收件箱。',
    { who: ['Moby'], asyncOwner: 'Lumi' },
  ],
  [
    'remember-turn',
    'Lumi',
    ['本次活动代号是青柚七号，记住它。', '刚才的活动代号是什么？'],
    { who: ['Lumi', 'Lumi'], contains: ['青柚七号'], noTools: true },
  ],
].map(([id, target, input, expect]) => ({
  id,
  target,
  inputs: [input].flat(),
  expect,
}))

const suites = {
  routing: [
    'quoted-assignee',
    'search-owner',
    'named-weather',
    'editor-role',
    'architect',
    'english-name',
    'explicit-name',
    'two-voices',
    'silence',
  ],
  permissions: [
    'read-only-search',
    'permission-choice',
    'no-searcher',
    'do-not-contact',
  ],
  collaboration: [
    'private-room',
    'private-copy',
    'approved-copy',
    'two-hop',
    'consent-followup',
    'credited-mention',
    'public-handoff',
    'async-copy',
  ],
  execution: ['direct-search', 'no-repeat', 'remember-turn'],
}
for (const scenario of scenarios)
  scenario.suite = Object.keys(suites).find((k) =>
    suites[k].includes(scenario.id),
  )

scenarios.push(...workflows)
