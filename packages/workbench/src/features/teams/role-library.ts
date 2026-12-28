import type { SEA_CREATURE_PRESETS } from '@cete/contracts/avatars.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import type { RoomMode, TeamDraft } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'

export type Role = TeamDraft['roles'][number]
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

export const specialties = {
  coordinator: { category: 'engineering', avatar: 'blue-whale', output: '分工表与交付清单', keywords: '项目管理 任务分配 进度' },
  developer: { category: 'engineering', avatar: 'octopus', output: '实现改动与自测记录', keywords: '代码 编程 修复 bug' },
  tester: { category: 'engineering', avatar: 'pufferfish', output: '复现步骤与回归用例', keywords: '测试 回归 复现 QA' },
  reviewer: { category: 'engineering', avatar: 'orca', output: '独立复核报告', keywords: '代码审查 审核 验收' },
  researcher: { category: 'research', avatar: 'narwhal', output: '来源与证据清单', keywords: '文献 资料 事实核查' },
  analyst: { category: 'research', avatar: 'dolphin', output: '计算步骤与结果表', keywords: '数据分析 统计 数据处理 指标' },
  editor: { category: 'writing', avatar: 'jellyfish', output: '校订稿与待核实项', keywords: '写作 校对 改稿 润色' },
  product: { category: 'product', avatar: 'humpback', output: '需求稿与验收样例', keywords: '产品经理 用户需求 PRD' },
  ux: { category: 'product', avatar: 'beluga', output: '界面状态表与交互流程', keywords: '界面 原型 交互 UI UX' },
  docs: { category: 'writing', avatar: 'sperm-whale', output: '分步指南与版本说明', keywords: '说明书 教程 文档 README' },
  'video-editor': { category: 'video', avatar: 'octopus', output: '逐字稿剪辑单与转场建议', keywords: '视频剪辑 剪片 剪辑脚本 逐字稿 字幕 时间码' },
  'video-script': { category: 'video', avatar: 'jellyfish', output: '分镜脚本与补拍清单', keywords: '视频脚本 视频文案 分镜 短视频 拍摄 口播' },
  'data-quality': { category: 'research', avatar: 'pufferfish', output: '异常行与核查规则', keywords: '数据清洗 表格 查重 去重 Excel CSV' },
  'daily-qa': { category: 'daily', avatar: 'beluga', output: '简短解释与操作步骤', keywords: '日常问题 百科 怎么做 对比选择' },
  'daily-planner': { category: 'daily', avatar: 'dolphin', output: '日程表与备选方案', keywords: '日程 时间管理 行程 旅行 待办 家务' },
} as const satisfies Record<RoleId, {
  category: CategoryId
  avatar: keyof typeof SEA_CREATURE_PRESETS
  output: string
  keywords: string
}>

type TeamBriefs = Partial<Record<RoleId, { description: string; prompt: string }>>

export const teams = [
  {
    id: 'fix-pair', category: 'engineering',
    title: '修复搭档', icon: 'wrench', ids: ['developer', 'reviewer'], mode: 'relay',
    goal: '修小问题，核对改动', agreement: '先复现再修复，由另一人独立验证。说明哪些测试还没跑。',
  },
  {
    id: 'regression', category: 'engineering',
    title: '回归排查组', icon: 'search', ids: ['tester', 'developer', 'reviewer'], mode: 'relay',
    goal: '定位反复出现的问题，验证修复', agreement: '测试先复现并留下可重跑的用例，开发修复，复核按原始要求核对修复前后的结果。说明尚未运行的检查。',
  },
  {
    id: 'software-delivery', category: 'engineering',
    title: '软件交付组', icon: 'layers', ids: ['coordinator', 'developer', 'reviewer'], mode: 'coordinator',
    goal: '拆分需求，汇总交付', agreement: '先明确验收条件，再实施和自测。复核时按原需求检查，单列未解决的问题。',
  },
  {
    id: 'evidence-check', category: 'research',
    briefs: {
      researcher: {
        description: '提取原始数字，标记同源报道和缺失证据。',
        prompt: '你负责第一步，下一位会写终稿。只摘录用户原文中的来源编号、研究设计、测量指标和原始数字，标出重复来源和空缺。每条材料一行，不作结论、不写改稿，不调用工具或分派任务。',
      },
      editor: {
        description: '复算并核对测量指标，交付带出处和局限的修订稿。',
        prompt: '你负责终稿。回到用户原文复算各组及所需合计，核查同事的摘录。检查主张与实际测量的指标是否一致。只交一段可直接引用的修订稿，带编号、关键数字、反证和局限。未测的量明确写未测。遵守用户字数，省去标题、分工和重复清单。不调用工具。',
      },
    },
    title: '科研证据核查', icon: 'search', ids: ['researcher', 'editor'], mode: 'once',
    goal: '先核对文献摘录，再写可引用的结论',
    agreement: '仅根据用户提供的材料工作。调研员先逐条列出来源编号、原始数字、重复来源和证据缺口。编辑再对照原文复算，交付独立可读的结论，保留出处、反例和局限。材料不足就说明缺什么，不编造引用。',
    example: '请核查这句论文草稿“新界面能让所有人更快完成任务”。材料 A 为自选调查，新版 30/50 人完成，旧版 20/40 人完成。B 是 A 的新闻稿。C 为独立试点，新版 12/30 人完成，旧版 15/30 人完成。先列证据，再给带编号的修订稿。',
  },
  {
    id: 'metric-check', category: 'research',
    briefs: {
      'data-quality': {
        description: '列出重复、缺失和零值，说明哪些记录应计入。',
        prompt: '你负责第一步，下一位会计算。只列原始记录的标识和处理规则。区分重复、排除、缺失、有效零值。保留分组和原始数字。最多四行，不计算最终指标，不调用工具或分派任务。',
      },
      researcher: {
        description: '复算分子和分母，区分已知部分与整体结果。',
        prompt: '你是最后的复算员。以用户给的原始记录和口径为准，核查上一条，不重复异常清单。合计比例用分子之和除以分母之和。分别写明已知部分与整体的公式和结论。若有缺失，用变量保留未知项，只指出真正缺少的值。最多三行，不调用工具或分派任务。',
      },
    },
    title: '指标复算搭档', icon: 'search', ids: ['data-quality', 'researcher'], mode: 'once',
    goal: '先查异常行，再复算分母和指标',
    agreement: '核数员先按原始行列明重复、缺失、零值及纳入规则。调研员再独立检查原始数字，给出分子、分母、公式和结果。区分已知部分与全量，明确无法确定的量和所缺数据。只用提供的材料。',
    example: '帮我查这份订单表的客单价。每行是订单号、状态、金额（元）。A 已付 120，B 已付 80，B 已付 80，C 退款 60，D 已付但金额缺失，E 已付 0。按唯一已付订单计算，缺失不补零。先查异常，再复算并说明能否给出全量结果。',
  },
  {
    id: 'research', category: 'research',
    title: '科研分析组', icon: 'brain', ids: ['coordinator', 'researcher', 'analyst', 'reviewer'], mode: 'coordinator',
    goal: '查证来源，复算数据', agreement: '结论附来源和计算依据。把尚未验证的推测单独列出。',
  },
  {
    id: 'editorial', category: 'writing',
    title: '内容编辑组', icon: 'edit', ids: ['researcher', 'editor', 'reviewer'], mode: 'relay',
    goal: '整理材料，撰写和校对', agreement: '先核实素材再成稿。保留出处，标明待核实的说法。',
  },
  {
    id: 'product-design', category: 'product',
    title: '产品设计组', icon: 'layers', ids: ['product', 'ux', 'reviewer'], mode: 'coordinator',
    goal: '把需求变成界面流程和验收样例', agreement: '产品负责人确认范围，设计师交付界面状态表，复核者独立走查主路径和失败路径。汇总时交付需求稿、界面状态表和待决项。',
  },
  {
    id: 'docs-review', category: 'writing',
    title: '文档验收组', icon: 'edit', ids: ['docs', 'tester', 'reviewer'], mode: 'relay',
    goal: '让另一位成员照着指南完成一次安装', agreement: '文档作者整理步骤，测试人员在授权环境逐步验证，复核者列出阻碍首次使用的缺口。交付修订稿和每一步的验证记录。',
  },
  {
    id: 'requirements', category: 'product',
    title: '需求评审组', icon: 'brain', ids: ['product', 'developer', 'tester', 'reviewer'], mode: 'roundtable',
    goal: '分别评估用户价值、实现成本和测试风险', agreement: '产品、研发和测试分别给出判断依据。复核者找出冲突和遗漏，列出必须先验证的假设。交付优先级、风险和下一步验证计划。',
  },
  {
    id: 'transcript-edit', category: 'video',
    title: '访谈剪辑组', icon: 'edit', ids: ['video-editor', 'editor', 'researcher'], mode: 'relay',
    goal: '从访谈逐字稿整理出短片剪辑单', agreement: '剪辑师按目标时长挑选片段并标注原片位置。编辑检查衔接和字幕，调研员对照上下文核实引语和限定条件。交付有序剪辑单和待核对段落。没有时间码时按段落定位，不虚构时间或渲染结果。',
  },
  {
    id: 'video-production', category: 'video',
    title: '短视频策划组', icon: 'layers', ids: ['video-script', 'researcher', 'video-editor'], mode: 'coordinator',
    goal: '从选题到分镜，列出拍摄与剪辑安排', agreement: '编导先确定受众和核心信息。调研员核对脚本中的数字与事实，剪辑师检查节奏、素材缺口和转场。编导汇总分镜、口播、预估时长和补拍清单，注明哪些素材尚未拍摄。',
  },
  {
    id: 'data-review', category: 'research',
    title: '数据复盘组', icon: 'search', ids: ['data-quality', 'analyst', 'reviewer'], mode: 'relay',
    goal: '核对表格、重算关键指标并解释差异', agreement: '核数员先说明表格范围、单位和异常行。分析师保留原值，列出每个指标的分母、公式和结果。复核员用独立样例验算并记录分歧。交付异常表、指标对照表和未解决的问题。',
  },
  {
    id: 'daily-answers', category: 'daily',
    title: '生活答疑组', icon: 'brain', ids: ['daily-qa', 'researcher'], mode: 'relay',
    goal: '弄懂生活中的疑问，比较可行的做法', agreement: '问答助手先简明解释并提出可行做法。调研员按提供的材料核对关键事实和例外。最后给出适用条件、下一步操作和需要用户自行确认的时效信息。',
  },
  {
    id: 'daily-plan', category: 'daily',
    title: '日程搭档', icon: 'clock', ids: ['daily-planner', 'daily-qa'], mode: 'relay',
    goal: '安排一天的待办和出行，准备延误预案', agreement: '计划助手根据固定安排、地点和预算给出时间表。问答助手检查冲突、遗漏和延误时的选择。交付一份留有缓冲的日程和准备清单，不代替用户预约、下单或修改日历。',
  },
] as const satisfies readonly {
  id: string
  category: CategoryId
  title: string
  icon: string
  ids: readonly RoleId[]
  mode: RoomMode
  goal: string
  agreement: string
  example?: string
  briefs?: TeamBriefs
}[]

export type TeamPreset = typeof teams[number]

// Resolve translations only when creating a draft, so changing locale also changes its content.
export function makeRole(id: RoleId): Role {
  const item = ROLE_TEMPLATES.find(template => template.id === id)!
  return {
    name: t(item.name), avatarPreset: specialties[id].avatar, mode: item.mode,
    description: t(item.description), systemPrompt: t(item.prompt),
  }
}

export function makeTeam(team: TeamPreset): TeamDraft {
  const briefs: TeamBriefs = 'briefs' in team ? team.briefs : {}
  return {
    name: t(team.title), description: t(team.goal), channelMemory: t(team.agreement),
    roles: team.ids.map(id => {
      const role = makeRole(id)
      const brief = briefs[id]
      return brief ? { ...role, description: t(brief.description), systemPrompt: t(brief.prompt) } : role
    }),
    roomMode: team.mode,
  }
}
