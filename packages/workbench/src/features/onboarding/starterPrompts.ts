import type { DispatchMode } from '@cete/contracts/types.ts'
import type { IconName } from '../../components/ui/icons.tsx'

/** A task to try. Choosing one fills the message box and never sends. */
export interface StarterPrompt {
  icon: IconName
  label: string
  prompt: string
  /** The user pastes their own text below the prompt. */
  paste?: true
  /** How a room divides the work. */
  mode?: DispatchMode
  /** The first member has to work with files. */
  files?: true
}

export const STARTER_PROMPTS: Record<'butler' | 'chat' | 'agent' | 'room', readonly StarterPrompt[]> = {
  butler: [
    { icon: 'users', label: '组一个写代码、能互相复核的小组', prompt: '请直接创建三人软件交付组。总管负责派工和验收，开发负责实现和测试，独立复核只报告问题，由开发修复。' },
    { icon: 'check', label: '创建一个代码审查助手', prompt: '帮我创建一个专门负责代码审查与架构重构建议的 Agent 助手，说明推荐配置并帮我创建。' },
    { icon: 'edit', label: '组一个内容小组：写稿、润色、核对', prompt: '请创建一个三人内容小组：一人写初稿，一人润色，一人核对事实。建好后给我一个可以直接发送的起步任务。' },
    { icon: 'chart', label: '创建一个整理周报的助手', prompt: '帮我创建一个整理周报的 Chat 智能体，把零散记录整理成进展、风险和下周计划。' },
    { icon: 'book', label: '组一个学习小组：讲解、出题、批改', prompt: '请创建一个三人学习小组：一人讲解，一人出题，一人批改并指出薄弱处。先问我想学什么。' },
    { icon: 'search', label: '看看现在的分工还缺什么角色', prompt: '看看我现有的智能体和群聊，说说分工有没有重复、还缺什么角色，先不要改动。' },
  ],
  chat: [
    { icon: 'edit', label: '把一段话改得更简洁', prompt: '把下面这段话改得更简洁，保留原意和关键信息：', paste: true },
    { icon: 'file', label: '把会议记录整理成待办', prompt: '把下面的会议记录整理成要点和待办，标明负责人和截止日期：', paste: true },
    { icon: 'alert', label: '给我的方案挑挑毛病', prompt: '评审下面这个方案，指出最可能出问题的三处，再给出改法：', paste: true },
    { icon: 'ask', label: '用大白话讲清楚一个概念', prompt: '用大白话解释一个概念，再举一个生活里的例子。我想弄懂的是：' },
    { icon: 'mail', label: '写一封简短得体的邮件', prompt: '帮我写一封邮件，语气礼貌、简短。收件人和要说的事是：' },
    { icon: 'globe', label: '翻译成自然的英文', prompt: '把下面的内容翻译成自然的英文，专有名词保留原文：', paste: true },
    { icon: 'layers', label: '两个选择，帮我比一比', prompt: '比较两个选择，列出各自的好处、代价和适合的情况，最后给出建议。这两个选择是：' },
    { icon: 'clock', label: '把这周的事排成计划', prompt: '把这周要做的事排成计划，每天不超过三件，最重要的先做。要做的事有：' },
  ],
  agent: [
    { icon: 'folder', label: '看看这个项目怎么跑起来', prompt: '看看当前目录，说明这个项目是做什么的、怎么启动、有哪些注意事项，先不要修改文件。' },
    { icon: 'code', label: '做一个能在浏览器里玩的小游戏', prompt: '在当前目录做一个能在浏览器里打开的小游戏，只用一个 HTML 文件。先问我想玩什么类型。' },
    { icon: 'chart', label: '把表格数据做成图表', prompt: '读取一份 CSV 表格，找出值得注意的变化，做成一个带图表的 HTML 页面。文件路径是：' },
    { icon: 'search', label: '找出项目里所有 TODO', prompt: '找出项目里所有 TODO 和 FIXME，按重要程度排序，注明所在文件，先不要修改。' },
    { icon: 'image', label: '把一批照片做成相册页', prompt: '把一个文件夹里的照片做成可以在浏览器里翻看的相册页，不要改动原图。照片所在的文件夹是：' },
    { icon: 'check', label: '检查依赖有没有过期', prompt: '检查项目的依赖版本，列出过期或有安全风险的，说明升级会影响什么，先不要升级。' },
    { icon: 'wrench', label: '把最难懂的一条报错改清楚', prompt: '检查项目里的错误提示，改善最难理解的一条，保持原有行为并补上测试。' },
    { icon: 'book', label: '给项目写一份 README', prompt: '阅读这个项目，写一份简短的 README：它是什么、怎么安装、怎么使用。写好后先给我看，再保存。' },
  ],
  room: [
    { icon: 'users', label: '一起出主意，选出最值得试的那个', prompt: '我们想做一个让人愿意每天打开的工具。大家各提一个想法，再选出最值得试的那个。', mode: 'chat' },
    { icon: 'layers', label: '分头开工：发布文案和上线清单', prompt: '准备一次产品发布，第一位起草发布文案，第二位列出上线前的检查清单。', mode: 'parallel' },
    { icon: 'check', label: '一人动手，另一人验收', prompt: '检查项目里的错误提示，改善最难理解的一条，保持原有行为并补上测试。', mode: 'review', files: true },
    { icon: 'relay', label: '接力：先列访谈提纲，再写邀请', prompt: '第一位整理用户访谈提纲，第二位根据提纲写一封访谈邀请。', mode: 'sequence' },
    { icon: 'alert', label: '互相挑毛病，找出方案的漏洞', prompt: '大家从各自的角度挑一挑下面这个方案的毛病，每人只说最重要的一条：', paste: true, mode: 'chat' },
    { icon: 'search', label: '分头调研两个选择，再对比', prompt: '调研两个备选方案，第一位负责第一个，第二位负责第二个，都写清成本、风险和上手难度。两个方案是：', mode: 'parallel' },
    { icon: 'file', label: '一人写周报，另一人把关', prompt: '写一份周报，列出进展、风险和下周计划。', mode: 'review' },
    { icon: 'edit', label: '接力写文章：先提纲，再成稿', prompt: '第一位为一篇短文列出提纲，第二位根据提纲写成五百字以内的正文。主题是：', mode: 'sequence' },
  ],
}
