import type { ROLE_TEMPLATES } from './roles.ts'
import type { StudioKind } from './studios.ts'
import type { RoomMode } from './types.ts'

export type RoleId = typeof ROLE_TEMPLATES[number]['id']
export const categories = [
  { id: 'engineering', label: '工程开发' },
  { id: 'product', label: '产品设计' },
  { id: 'research', label: '数据与研究' },
  { id: 'writing', label: '写作与文档' },
  { id: 'video', label: '视频创作' },
  { id: 'daily', label: '日常生活' },
] as const

export type CategoryId = typeof categories[number]['id']

type Brief = { name?: string; description: string; prompt: string }
export type TeamBriefs = Partial<Record<RoleId, Brief & { en: Brief }>>
type TeamText = { title: string; goal: string; agreement: string; example?: string }

export const teams = [
  {
    id: 'software-delivery', category: 'engineering', icon: 'layers',
    ids: ['coordinator', 'tester', 'developer', 'reviewer'], mode: 'coordinator',
    roleModes: { coordinator: 'agent' },
    title: '软件开发组',
    goal: '开发功能、修复缺陷、测试与审查',
    agreement: '总管明确范围与验收条件，只分派本次需要的工作。测试负责最小复现、回归用例和修复前后对照。开发负责实现、修复和自测。复核人独立验证原始需求和改动，只报告问题，交回开发修复。总管汇总实测结果与未验证项。',
    en: {
      title: 'Software development',
      goal: 'Build features, fix bugs and check for regressions',
      agreement: 'The lead defines scope and acceptance criteria and assigns only the work needed. The tester reproduces issues, adds regression cases and compares results before and after fixes. The developer implements, fixes and self-tests. The reviewer independently checks the changes against the request and returns findings to the developer. The lead reports observed results and unverified items.',
    },
  },
  {
    id: 'product-design', category: 'product', icon: 'layers',
    ids: ['product', 'ux', 'reviewer'], mode: 'coordinator',
    title: '产品设计组',
    goal: '评审需求、设计交互和验收标准',
    agreement: '产品负责人确定用户价值、范围和优先级。设计师梳理界面状态与交互。复核者检查主路径、失败路径和实现风险，列出需要验证的假设。交付需求稿和可验证的验收样例。',
    en: {
      title: 'Product design',
      goal: 'Review requirements, flows and acceptance criteria',
      agreement: 'The product lead sets user value, scope and priorities. The designer maps interactions and states. The reviewer checks happy paths, failures and implementation risks. Return a brief, testable acceptance examples and open assumptions.',
    },
  },
  {
    id: 'editorial', category: 'writing', icon: 'edit',
    ids: ['editor', 'docs', 'tester', 'reviewer'], mode: 'relay',
    title: '写作与文档组',
    goal: '写文章、校对文稿、验证操作指南',
    agreement: '编辑负责文章结构、事实核对与出处，文档作者负责技术指南。仅在需要验证步骤时由测试人员在授权环境逐步验证。复核人站在读者角度检查遗漏，标明未核实的内容。',
    en: {
      title: 'Writing and documentation',
      goal: 'Edit articles, write guides and verify instructions',
      agreement: 'The editor handles prose, fact checking and citations. The technical writer prepares guides. Involve the tester only to verify steps in an authorized environment. The reviewer checks for gaps from a reader’s perspective and flags unverified claims.',
    },
  },
  {
    id: 'video-production', category: 'video', icon: 'layers',
    ids: ['video-script', 'researcher', 'video-editor'], mode: 'coordinator',
    title: '视频创作组',
    goal: '写脚本、规划分镜、整理访谈剪辑单',
    agreement: '编导根据任务规划脚本和分镜或整理现有访谈。调研员核对事实和引语。剪辑师按目标时长安排片段、字幕、转场和补拍清单。没有时间码时按段落定位，不虚构时间或渲染结果。',
    en: {
      title: 'Video production',
      goal: 'Plan shots, scripts and interview edits',
      agreement: 'The scriptwriter plans scenes or works from an existing interview. The researcher verifies facts and quotes. The cut planner sequences clips, captions, transitions and pickups for the target length. Cite paragraphs when timecodes are missing. Never invent timings or claim a render.',
    },
  },
  {
    id: 'daily-plan', category: 'daily', icon: 'clock',
    ids: ['daily-qa', 'daily-planner'], mode: 'relay',
    title: '生活规划组',
    goal: '日常答疑、比较方案、规划出行',
    agreement: '问答助手解释问题，比较选项并指出需要查证的时效信息。需要安排日程时，计划助手按时间、地点和预算规划行程和备选方案。不代替用户预约、下单或修改日历。',
    en: {
      title: 'Everyday planning',
      goal: 'Compare options and plan errands or trips',
      agreement: 'The explainer compares options and flags facts that need a current check. When a schedule is needed, the planner accounts for commitments, location, budget and delays. Do not book, purchase or modify a calendar.',
    },
  },
  {
    id: 'logic-challenge', category: 'daily', icon: 'brain',
    ids: ['daily-qa', 'researcher', 'editor'], mode: 'once',
    title: '推理挑战组',
    goal: '提出假设、寻找反例、检验推理',
    agreement: '先提出假设，再找反例，最后独立裁定。只用给出的条件，分清已知事实和额外假设。每人只做自己的部分，简短作答。',
    example: 'A、B、C 三个盒子里一共只有一枚金币。已知 A 是空的，能确定金币在 B 吗？最少还需要几条线索？举例说明怎么检验。',
    en: {
      title: 'Logic challenge',
      goal: 'Test hypotheses and find counterexamples',
      agreement: 'Propose a hypothesis, look for a counterexample, then reach an independent verdict. Use only the supplied conditions and distinguish facts from added assumptions. Keep each contribution brief and focused on its own task.',
      example: 'There is exactly one gold coin among three boxes A, B and C. A is empty. Must the coin be in B? What is the minimum number of additional clues needed? Give an example and show how to test it.',
    },
    briefs: {
      'daily-qa': {
        name: '提案人', description: '提出可检验的假设，说明它能解释什么。',
        prompt: '把问题写成一个可以检验的主张。用已知条件说明为什么值得考虑，标出还需要的假设。说清什么观察会推翻它，先不下结论。',
        en: {
          name: 'Proposer', description: 'Offer a testable hypothesis and explain what it accounts for.',
          prompt: 'Frame the question as a testable claim. Explain why the given facts make it worth considering and identify any extra assumptions. Say what observation would rule it out. Leave the verdict open.',
        },
      },
      researcher: {
        name: '质疑者', description: '找出符合全部条件的反例或其他解释。',
        prompt: '回到原题，尝试找一个满足全部条件却使主张不成立的例子，逐条核对。研究问题可给出产生相同观察的另一种解释。找不到就指出检查了哪些可能，不把没找到反例当作证明。',
        en: {
          name: 'Skeptic', description: 'Look for a counterexample or another explanation that fits all the facts.',
          prompt: 'Try to construct a case where the claim fails. Check it against each original condition. For research questions, consider another explanation for the same observations. If none emerges, say what you checked. Failure to find a counterexample proves nothing on its own.',
        },
      },
      editor: {
        name: '裁判', description: '独立判断结论是否成立，给出区分可能性的检验。',
        prompt: '按原题独立核对主张和反例，直接回答用户并给出决定性依据。区分必然、可能和不可能。若证据不足，提出能区分剩余可能的最小检验，说明不同结果意味着什么。若主张最少，说明为何不能更少。',
        en: {
          name: 'Judge', description: 'Assess the claim independently and give a test that distinguishes the alternatives.',
          prompt: 'Check the claim and any counterexample against the original question. Answer directly with the decisive evidence. Distinguish what must, may and cannot hold. If evidence is insufficient, suggest the smallest test that distinguishes the remaining possibilities and explain each outcome. Justify any claim of minimality.',
        },
      },
    },
  },
] as const satisfies readonly (TeamText & {
  id: string
  category: CategoryId
  icon: string
  ids: readonly RoleId[]
  mode: RoomMode
  en: TeamText
  briefs?: TeamBriefs
  roleModes?: Partial<Record<RoleId, 'agent' | 'chat'>>
})[]

export type TeamPreset = typeof teams[number]

// Former template names remain searchable and translatable in existing rooms.
type CatalogTeam = TeamPreset['id'] | StudioKind | 'room-council'
export const teamAliases: Partial<Record<CatalogTeam, Record<string, string>>> = {
  'software-delivery': {
    '修复搭档': 'Fix and verify', '回归排查组': 'Regression team', '软件交付组': 'Software delivery', '看板开发': 'Board development',
  },
  'product-design': { '需求评审组': 'Requirements review' },
  editorial: { '内容编辑组': 'Editorial team', '文档验收组': 'Documentation QA', '验收记录': 'Acceptance log' },
  'video-production': { '访谈剪辑组': 'Interview editing', '短视频策划组': 'Short video planning' },
  'daily-plan': { '日程搭档': 'Day planning', '生活答疑组': 'Everyday answers' },
  research: { '科研证据核查': 'Research evidence check', '科研分析组': 'Research and analysis' },
  analysis: { '数据复盘组': 'Data review', '指标复算搭档': 'Metric verification pair' },
  'room-council': { '自由讨论': 'Open discussion' },
}
