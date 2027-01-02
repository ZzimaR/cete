import type { SEA_CREATURE_PRESETS } from './avatars.ts'
import type { Language } from './language.ts'
import type { TeamDraft } from './types.ts'

export type StudioKind = 'research' | 'analysis'

// Member order is shared by both locales and the guided workflow.
export const studioAvatars = {
  research: ['blue-whale', 'narwhal', 'octopus', 'jellyfish', 'orca'],
  analysis: ['sperm-whale', 'dolphin', 'pufferfish'],
} as const satisfies Record<StudioKind, readonly (keyof typeof SEA_CREATURE_PRESETS)[]>

interface StudioProfile {
  name: string
  description: string
  example: string
  roles: [name: string, responsibility: string][]
}

export const studioCatalog: Record<StudioKind, Record<Language, StudioProfile>> = {
  research: {
    zh: {
      name: '科研工作室', description: '核查文献、比较证据、设计实验',
      example: '请核查这句论文草稿“新界面能让所有人更快完成任务”。材料 A 为自选调查，新版 30/50 人完成，旧版 20/40 人完成。B 是 A 的新闻稿。C 为独立试点，新版 12/30 人完成，旧版 15/30 人完成。先列证据，再给带编号的修订稿。',
      roles: [
        ['研究负责人', '聚焦可回答的问题与决策，明确证据边界和可推翻结论的条件。'],
        ['文献研究员', '核对出处、研究对象和材料覆盖范围，识别重复来源和不适用的结论。'],
        ['方法分析员', '从原始材料提取方法与指标，核验计算口径、可比性和混杂因素。'],
        ['研究作者', '综合原始证据，写出让读者能复查并采取行动的报告。'],
        ['独立审稿人', '找出证据与结论的落差，复算数字、寻找反例，提出可执行的修订意见。'],
      ],
    },
    en: {
      name: 'Research Studio', description: 'Check sources, compare evidence and plan experiments.',
      example: 'Check this draft claim: “The new interface helps everyone finish faster.” In self-selected survey A, 30/50 people finished with the new version and 20/40 with the old one. B is a press release about A. In separate pilot C, 12/30 finished with the new version and 15/30 with the old one. List the evidence, then revise the claim with source IDs.',
      roles: [
        ['Research Lead', 'Frame an answerable question, define the decision and state what would overturn the conclusion.'],
        ['Literature Scout', 'Check provenance, populations and coverage. Flag duplicate sources and findings that do not apply.'],
        ['Methods Analyst', 'Extract methods and metrics. Check calculations, comparability and confounders.'],
        ['Research Writer', 'Synthesize primary evidence into a report readers can verify and act on.'],
        ['Peer Reviewer', 'Check claims against evidence, recalculate figures, look for counterexamples and suggest concrete revisions.'],
      ],
    },
  },
  analysis: {
    zh: {
      name: '数据分析工作室', description: '清理表格、复算指标、解读图表',
      example: '帮我查这份订单表的客单价。每行是订单号、状态、金额（元）。A 已付 120，B 已付 80，B 已付 80，C 退款 60，D 已付但金额缺失，E 已付 0。按唯一已付订单计算，缺失不补零。先查异常，再复算并说明能否给出全量结果。',
      roles: [
        ['分析负责人', '确认问题、度量、可比范围，写清可据此作出的决策。'],
        ['数据分析员', '检查重复、缺失、零值和异常行，解释纳入规则及其对结果的影响。'],
        ['统计复核员', '核对计算、分母、选择偏差与因果假设，提出验证办法。'],
      ],
    },
    en: {
      name: 'Data Analysis Studio', description: 'Clean tables, verify metrics and explain trends with charts.',
      example: 'Check the average order value. Rows show order ID, status and amount in yuan. A paid 120, B paid 80, B paid 80, C refunded 60, D paid with amount missing, E paid 0. Count unique paid orders, without filling missing amounts with zero. Check anomalies, recalculate and explain whether the overall average is known.',
      roles: [
        ['Analysis Lead', 'Define the question, metrics and scope of comparison. Explain which decisions the data can support.'],
        ['Data Analyst', 'Check for duplicates, missing values, zeros and outliers. Explain which rows count and how they affect the results.'],
        ['Stats Reviewer', 'Verify calculations, denominators, selection bias and causal assumptions. Suggest ways to test the findings.'],
      ],
    },
  },
}

// Only guided reports run a fixed plan with chat-only members.
export function studioDraft(template: StudioKind, language: Language, report?: { name: string }): TeamDraft {
  const spec = studioCatalog[template][language]
  return {
    name: report?.name ?? spec.name,
    description: spec.description,
    roles: spec.roles.map(([role, description], index) => {
      const [title, responsibility] = studioCatalog[template].en.roles[index]!
      return {
        name: role, description, avatarPreset: studioAvatars[template][index]!, mode: report ? 'chat' : 'agent',
        systemPrompt: `You are the ${title}. ${responsibility}` +
          (report ? ' Follow the current stage. When assigned a verdict, return only that verdict and its basis.' : ''),
      }
    }),
  }
}

type Stage = [file: string, owner: number, reviewer: number, instruction: string, criterion: string]

export const studioWorkflows: Record<StudioKind, Stage[]> = {
  research: [
    ['research_plan.md', 0, 4, 'Outline the question, eligibility criteria, metrics and decision rules. Leave experiment design to the report.', 'Match the scope to the available evidence and identify questions it cannot answer.'],
    ['inventory.md', 1, 0, 'List the provenance, accessible material and relevance of every source.', 'Cover every source and distinguish abstracts, selected pages and full texts.'],
    ['screening.md', 1, 4, 'Record inclusion or exclusion reasons for each source and identify selection bias.', 'Do not treat metadata or search snippets as research findings.'],
    ['evidence.md', 2, 1, 'For each included paper, write one line starting with its [S1]-style ID. Give a page or excerpt location, methods, results and limitations.', 'Citations and numbers must be traceable. Do not sum results from different baselines.'],
    ['analysis/comparison.md', 2, 4, 'Compare study conditions and outcomes. Verify samples, denominators, units and differences against any calculation record.', 'Use comparable measures and acknowledge uncertainty and counterexamples.'],
    ['draft.md', 3, 0, 'Draft a brief cited report answering the question. Separate findings from recommendations.', 'Support conclusions with evidence and make recommendations testable.'],
    ['review.md', 4, 2, 'Review the draft claims, citations, calculations and counterexamples. List what to correct or retain.', 'Tie each revision to specific evidence.'],
    ['report.md', 3, 4, 'Write a standalone final report incorporating the review. Include conclusions, evidence, limitations and an actionable validation plan. A bibliography is appended automatically.', 'Answer the original question, check each key claim against its source and address review findings.'],
  ],
  analysis: [
    ['analysis_plan.md', 0, 2, 'Define the question, observation unit and metrics.', 'Use a question the available columns can answer.'],
    ['quality.md', 1, 2, 'Check data quality, omitted rows and selection bias.', 'Verify row counts and distinguish the preview from the full dataset.'],
    ['analysis/comparison.md', 1, 0, 'Interpret means, medians, differences and exceptions in the calculation record.', 'Check direction, units and figures against the calculations.'],
    ['review.md', 2, 1, 'Independently review the analysis. Explain alternative interpretations and unsupported conclusions.', 'Check the specific measures and describe uncertainty.'],
    ['report.md', 0, 2, 'Deliver a standalone report with key findings, limitations and next steps.', 'Answer the question directly. Verify conclusions against the calculation record.'],
  ],
}

export const studioStages: Record<StudioKind, number> = {
  research: studioWorkflows.research.length,
  analysis: studioWorkflows.analysis.length,
}

export type Discovery = { provider: 'deepseek' | 'crossref'; query: string }
export interface ResearchSource {
  title: string
  url?: string
  doi?: string
  authors?: string
  year?: string
  text?: string
  pdfBase64?: string
  pages?: number[]
  access?: 'abstract' | 'snippet' | 'excerpt' | 'metadata'
}

export interface StudioTable {
  csv?: string
  xlsxBase64?: string
  label: string
  value: string
  compare?: string
  description?: string
}

export type ReportLimit = { max: number; unit: 'words' | 'characters' }

export interface StudioInput {
  reportLimit?: ReportLimit
  objective: string
  maxTurns?: number
  maxReworks?: number
  timeoutSec?: number
  sessionId?: string
  template: StudioKind
  language?: Language
  conversationId?: string
  name?: string
  discovery?: Discovery
  sources?: ResearchSource[]
  table?: StudioTable
}

export interface SourceRecord {
  id: string
  title: string
  url: string
  doi: string
  authors: string
  year: string
  access: string
  text: string
  sha256: string
}

export interface StudioSnapshot {
  template: StudioKind
  language?: Language
  sources: SourceRecord[]
  discovery?: Discovery & { hits: { title: string; url: string }[] }
  analysis?: {
    description: string
    csv: string
    summary: string
    figure: string
  }
}

export interface StudioStep {
  ownerId: string
  reviewerId: string
  instruction: string
  criterion: string
}

export type StudioPhase = 'work' | 'review'
export type StudioStatus = 'running' | 'paused' | 'completed' | 'cancelled'
export interface StudioAttempt {
  taskId: string
  phase: StudioPhase
  step: number
  ownerId: string
  atMs: number
  outcome?: 'accepted' | 'submitted' | 'rejected' | 'cancelled' | 'failed'
  recoveredAtMs?: number[]
  detail?: string
}

export interface StudioRun {
  reportLimit?: ReportLimit
  studio: StudioKind
  conversationId: string
  sessionId?: string
  objective: string
  id: string
  status: StudioStatus
  phase: StudioPhase
  members: string[]
  steps: StudioStep[]
  index: number
  currentTaskId?: string
  candidateId?: string
  accepted: { taskId: string; reviewId: string; evidence: string }[]
  attempts: StudioAttempt[]
  maxTurns: number
  maxReworks: number
  timeoutSec: number
  reworks: number
  recoveries: number
  feedback?: string
  guidance?: string
  pauseReason?: 'user' | 'blocked' | 'stalled' | 'budget' | 'timeout' | 'interrupted' | 'failed' | 'invalidated'
  detail?: string
  createdAtMs: number
  updatedAtMs: number
  deadlineMs: number
}

/** Minimum turns to finish from this phase, including the next dispatch. */
export function studioTurnsNeeded(run: StudioRun) {
  if (run.index >= run.steps.length) return 0
  // Pause cancels active tasks. A retained task settled before the pause and
  // will be consumed on resume. Recovering a running run still costs a turn.
  const settled = run.status === 'paused' && run.currentTaskId
  return (run.steps.length - run.index) * 2 - (run.phase === 'review' ? 1 : 0) - (settled ? 1 : 0)
}

export function studioTurnsLeft(run: StudioRun) {
  return run.maxTurns - run.attempts.length - run.recoveries
}
