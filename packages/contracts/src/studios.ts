import type { GoalInput } from './goals.ts'

export type StudioKind = 'research' | 'analysis'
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
  sources: SourceRecord[]
  discovery?: Discovery & { hits: { title: string; url: string }[] }
  analysis?: {
    description: string
    csv: string
    summary: string
    figure: string
  }
}
