import { ROLE_TEMPLATES } from '@cete/contracts/roles.ts'
import { teams } from '@cete/contracts/teams.ts'

export const roleStrings: Record<string, string> = {
  ...Object.fromEntries(teams.flatMap(team => [
    [team.title, team.en.title], [team.goal, team.en.goal], [team.agreement, team.en.agreement],
    ...('example' in team ? [[team.example, team.en.example]] : []),
    ...('briefs' in team ? Object.values(team.briefs).flatMap(brief =>
      [...('name' in brief ? [[brief.name, brief.en.name]] : []),
        [brief.description, brief.en.description], [brief.prompt, brief.en.prompt]]) : []),
  ])),
  ...Object.fromEntries(ROLE_TEMPLATES.flatMap(({ en, ...role }) =>
    [[role.name, en.name], [role.description, en.description], [role.prompt, en.prompt]])),
  "工程开发": "Engineering",
  "产品设计": "Product design",
  "数据与研究": "Data & research",
  "写作与文档": "Writing & docs",
  "视频创作": "Video production",
  "日常生活": "Everyday life",
  "视频剪辑": "Video editing",
  "视频脚本": "Video scripting",
  "数据核对": "Data quality",
  "日常问答": "Everyday questions",
  "日常规划": "Everyday planning",
  "逐字稿剪辑单与转场建议": "Transcript cut list and transitions",
  "分镜脚本与补拍清单": "Shot script and pickup list",
  "异常行与核查规则": "Flagged rows and validation rules",
  "简短解释与操作步骤": "Short answer and practical steps",
  "日程表与备选方案": "Day plan and fallbacks",
  "项目管理 任务分配 进度": "project management delegation progress",
  "代码 编程 修复 bug": "code programming debugging fixes",
  "测试 回归 复现 QA": "testing regression reproduction QA",
  "代码审查 审核 验收": "code review audit acceptance",
  "文献 资料 事实核查": "literature references fact checking",
  "数据分析 统计 数据处理 指标": "data analysis statistics processing metrics",
  "写作 校对 改稿 润色": "writing editing proofreading revision",
  "产品经理 用户需求 PRD": "product management requirements PRD",
  "界面 原型 交互 UI UX": "interface prototype interaction UI UX",
  "说明书 教程 文档 README": "manual tutorial documentation README",
  "视频剪辑 剪片 剪辑脚本 逐字稿 字幕 时间码": "video editing cut plan transcript subtitles timecodes",
  "视频脚本 视频文案 分镜 短视频 拍摄 口播": "video script storyboarding shorts filming narration",
  "数据清洗 表格 查重 去重 Excel CSV": "data cleaning spreadsheet deduplication Excel CSV",
  "日常问题 百科 怎么做 对比选择": "everyday questions how to explain compare options",
  "日程 时间管理 行程 旅行 待办 家务": "daily schedule time management itinerary travel errands chores"
}
