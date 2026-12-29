import type { Language } from './language.ts'
import type { GoalInput } from './goals.ts'

export type StudioKind = 'research' | 'analysis'
interface StudioProfile {
  name: string
  description: string
  roles: [name: string, responsibility: string][]
}

export const studioCatalog: Record<StudioKind, Record<Language, StudioProfile>> = {
  research: {
    zh: {
      name: '科研工作室', description: '核对文献，写出有据可查的报告并规划后续实验。',
      roles: [
        ['研究负责人', '聚焦可回答的问题与决策，明确证据边界和可推翻结论的条件。'],
        ['文献研究员', '核对出处、研究对象和材料覆盖范围，识别重复来源和不适用的结论。'],
        ['方法分析员', '从原始材料提取方法与指标，核验计算口径、可比性和混杂因素。'],
        ['研究作者', '综合原始证据，写出让读者能复查并采取行动的报告。'],
        ['独立审稿人', '找出证据与结论的落差，复算数字、寻找反例，提出可执行的修订意见。'],
      ],
    },
    en: {
      name: 'Research Studio', description: 'Review sources and plan experiments in a cited report.',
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
      name: '数据分析工作室', description: '从原始表格到可复算的统计、图表与行动建议。',
      roles: [
        ['分析负责人', '确认问题、度量、可比范围，写清可据此作出的决策。'],
        ['数据分析员', '检查完整行、异常值和成对差异，解释图表与统计摘要。'],
        ['统计复核员', '核对计算、分母、选择偏差与因果假设，提出验证办法。'],
      ],
    },
    en: {
      name: 'Data Analysis Studio', description: 'Turn a table into reproducible statistics, a chart and recommendations.',
      roles: [
        ['Analysis Lead', 'Define the question, metrics and scope of comparison. Explain which decisions the data can support.'],
        ['Data Analyst', 'Inspect complete rows, outliers and paired differences. Explain the chart and summary statistics.'],
        ['Stats Reviewer', 'Verify calculations, denominators, selection bias and causal assumptions. Suggest ways to test the findings.'],
      ],
    },
  },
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

export interface StudioInput extends Pick<GoalInput, 'objective' | 'maxTurns' | 'maxReworks' | 'timeoutSec' | 'sessionId'> {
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
