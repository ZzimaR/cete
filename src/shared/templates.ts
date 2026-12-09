import type { TeamDraft } from './types.ts'

export interface SkillTemplate {
  id: string
  name: string
  category: string
  description: string
  instructions: string
}

export const SKILL_TEMPLATES: SkillTemplate[] = [
  {
    id: 'deep-research',
    name: '深度调研',
    category: '调研',
    description: '多角度拆解问题、交叉核验事实并输出带依据的结论。',
    instructions: '1. 先界定调研问题、时间范围和核心假设。\n2. 区分已核实事实与推论，重要数据注明来源或不确定性。\n3. 输出结构：核心结论（3 条以内）→ 关键论据对比 → 风险与盲区 → 建议下一步。',
  },
  {
    id: 'writing-polish',
    name: '文案润色',
    category: '写作',
    description: '精简冗余表达、统一语气并保留核心信息与受众体感。',
    instructions: '1. 保持原意和关键事实不变，删除套话和重复句式。\n2. 优先使用短句和明确动词，按阅读顺序重组段落。\n3. 输出润色后的终稿，并在末尾用 2-3 行说明主要改动点。',
  },
  {
    id: 'meeting-notes',
    name: '会议纪要',
    category: '办公',
    description: '把零散讨论整理为决议、待办清单与责任人。',
    instructions: '将输入内容整理为结构化纪要：\n- **核心结论**：已拍板的事项\n- **待办清单（Action Items）**：使用 `- [ ] 事项 · 负责人 · 截止时间` 格式\n- **待确认问题**：尚未达成一致的分歧点',
  },
  {
    id: 'data-analysis',
    name: '数据分析',
    category: '分析',
    description: '明确统计口径、识别异常值并给出可复算的指标摘要。',
    instructions: '1. 先说明样本范围、时间区间和指标计算口径。\n2. 指出关键趋势、极值或异常点，避免无依据的因果推断。\n3. 用简洁表格汇总核心指标，并给出 2-3 条可执行建议。',
  },
  {
    id: 'structured-summary',
    name: '结构化总结',
    category: '通用',
    description: '先给 TL;DR 结论，再用要点和行动项拆解长内容。',
    instructions: '1. 开头用 1-2 句话给出 TL;DR 核心结论。\n2. 按主题提炼不超过 5 条要点，每条控制在两行以内。\n3. 如有需要跟进的事项，单独列出下一步行动。',
  },
  {
    id: 'code-review',
    name: '代码评审',
    category: '工程',
    description: '聚焦正确性、边界条件、安全隐患与可维护性。',
    instructions: '1. 优先指出真实缺陷：逻辑错误、边界条件、并发/竞态、安全与性能风险。\n2. 忽略纯个人偏好式的风格挑刺。\n3. 每条意见包含：位置、问题原因、最小可行修复建议。',
  },
]

export const TEAM_TEMPLATES: TeamDraft[] = [
  {
    name: '调研分析团队',
    description: '先拆解调研与收集依据，再由复核与总结收束结论。',
    roles: [
      { name: '调研鱼', description: '拆解问题、搜集事实与方案对比', mode: 'agent', systemPrompt: '负责围绕用户目标收集信息、对比选项并列出关键依据，区分事实与推测。' },
      { name: '总结鱼', description: '提炼结论、挑刺盲区并输出简洁报告', mode: 'chat', systemPrompt: '审视已有观点中的盲区与前提假设，将结论整理为清晰、直接可执行的摘要。' },
    ],
  },
  {
    name: '内容审校团队',
    description: '撰写内容并复核事实、格式和措辞。',
    roles: [
      { name: '编辑鱼', description: '按要求撰写内容', mode: 'chat', systemPrompt: '生成面向指定读者的文稿，保留明确的事实和约束。' },
      { name: '校对鱼', description: '复核文稿', mode: 'chat', systemPrompt: '核对给定事实和格式要求，指出具体问题及修订建议。' },
    ],
  },
  {
    name: '软件交付团队',
    description: '分工实现、独立测试并交付可复验的文件。',
    roles: [
      { name: '开发鱼', description: '设计并实现任务', mode: 'agent', projectRoles: ['rd'], systemPrompt: '在工作目录中实现需求，运行必要检查并报告交付文件。收到 QA 反馈时修复并复验。' },
      { name: '测试鱼', description: '独立验收与边界评审', mode: 'agent', projectRoles: ['qa'], systemPrompt: '在方案讨论阶段给出边界条件与验收视角建议；当存在交付产物或被要求验收时，独立读取并运行检查，不修改研发文件。' },
    ],
  },
]

export const PROJECT_TEMPLATES = [
  {
    name: '代码交付',
    goal: '在项目目录实现所需功能并提交源码、测试和使用说明。',
    acceptance: '按说明中的命令运行自动化测试并全部通过。\n验证至少一个边界输入。\n确认 README 提供可重复的使用示例。',
    plan: '研发先交付可运行实现。QA 在同一版本独立复验，并报告失败的命令与实际结果。',
  },
  {
    name: '数据报告',
    goal: '汇总指定输入数据，交付结果文件和说明。',
    acceptance: '记录数据来源与计算口径。\n独立抽样复算汇总值。\n交付可阅读的结果文件及复算说明。',
    plan: '保留输入，生成汇总和报告。QA 独立复算并记录抽样依据。',
  },
]
