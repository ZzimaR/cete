import type { SEA_CREATURE_PRESETS } from '@cete/contracts/avatars.ts'
import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import type { TeamDraft } from '@cete/contracts/types.ts'
import type { CategoryId, RoleId, TeamBriefs, TeamPreset } from '@cete/contracts/teams.ts'
import { t } from '../../i18n/index.ts'

export { categories, teams, type CategoryId, type RoleId, type TeamPreset } from '@cete/contracts/teams.ts'
export type Role = TeamDraft['roles'][number]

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

// Resolve translations only when creating a draft, so changing locale also changes its content.
export function makeRole(id: RoleId): Role {
  const item = ROLE_TEMPLATES.find(template => template.id === id)!
  return {
    name: t(item.name), avatarPreset: specialties[id].avatar, mode: item.mode,
    description: t(item.description), systemPrompt: t(item.prompt),
  }
}

export function teamBrief(team: TeamPreset, id: RoleId) {
  const briefs: TeamBriefs = 'briefs' in team ? team.briefs : {}
  return briefs[id]
}

export function makeTeam(team: TeamPreset): TeamDraft {
  return {
    name: t(team.title), description: t(team.goal), channelMemory: t(team.agreement),
    roles: team.ids.map(id => {
      const role = makeRole(id)
      const brief = teamBrief(team, id)
      return brief ? { ...role, name: brief.name ? t(brief.name) : role.name,
        description: t(brief.description), systemPrompt: t(brief.prompt) } : role
    }),
    roomMode: team.mode,
  }
}
