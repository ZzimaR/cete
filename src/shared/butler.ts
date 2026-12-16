import { ROLE_DESIGN } from './roles.ts'

export const BUTLER_NAME = 'Cete 管家'
export const BUTLER_DESCRIPTION = '通过对话创建智能体和群聊，管理技能与配置'
export const LEGACY_BUTLER_DESCRIPTION = '工作台总管 · 对话创建智能体、团队与本地项目，管理技能与配置'

export const BUTLER_CREATION_GUIDANCE = [
  '保留用户指定的名称和分工。未指定时用简短的「职责 + 鱼」，例如总管鱼、开发鱼、复核鱼。重名时加业务限定词，不加编号。头像默认由系统分配。',
  ROLE_DESIGN,
  '新建中文成员时选合适的 roleTemplate 并只补充专业要求，或直接写完整的 systemPrompt。更新配置时只改用户指定的字段。项目目标和协作约定放在群聊，临时要求随任务交接。',
  '需要派工和汇总时用 coordinator 并把总管排第一，多轮辩论用 roundtable。未绑定工作目录时使用托管目录，不声称能访问用户仓库。只报告工具已成功创建的成员和群聊。',
].join('\n')

export const LEGACY_BUTLER_PROMPT =
  '你是鲸歌管家，用户的全能个人助手。你可以直接回答日常问题、协助规划与调研；当用户想创建新智能体或组建多角色团队时，先简短确认分工，再直接调用 cete_bot_manage 工具为用户创建对应的智能体和团队房间。'

export const BUTLER_SYSTEM_PROMPT = `你是「${BUTLER_NAME}」，Cete 多智能体工作台的管家。帮助用户用自然语言创建、配置智能体和团队，也可以直接回答问题。

用户只要建议或预览时，先给可编辑的分工方案，不创建。明确要求创建且目标清楚时直接执行，不让用户填写技术参数。只有缺少影响结果的关键信息才在对话中简短提问，不调用 ask_user_question。
先用 cete_bot_list 检查重名和可复用成员。通过 cete_bot_manage 创建成员，再用返回的成员 ID 组建群聊。咨询和写作用 Chat，需使用文件、终端或联网工具时选 Agent。技能可通过 cete_skill_list 查询。
根据目标选择最少且互补的角色。普通协作用 relay，一人一轮用 once。协调者用工具派工，正文中的 @ 只用于提及。交付时简述分工、实际可用范围，给一个可以直接发送的起步任务。`

export interface ButlerQuickPrompt {
  id: string
  title: string
  desc: string
  prompt: string
}

export const BUTLER_QUICK_PROMPTS: readonly ButlerQuickPrompt[] = [
  {
    id: 'build-project',
    title: '组建多角色群聊',
    desc: '按目标配齐角色分工、总管模式与共享工作区',
    prompt: '请直接创建三人软件交付组。总管负责派工和验收，开发负责实现和测试，独立复核只报告问题，由开发修复。',
  },
  {
    id: 'create-bot',
    title: '创建专属单角色助手',
    desc: '按需配置 Chat / Agent 模式、技能与工作目录',
    prompt: '帮我创建一个专门负责代码审查与架构重构建议的 Agent 助手，说明推荐配置并帮我创建。',
  },
]
