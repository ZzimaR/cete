import { strToU8, zipSync } from 'fflate'
import { studioCatalog, studioDraft, studioWorkflows, type StudioInput, type StudioSnapshot } from '@cete/contracts/studios.ts'
import type { BotRecord } from '@cete/contracts/types.ts'
import type { CeteRuntime } from '../engine.ts'
import { bounded, studioText, requireStudio, validateReportLimit } from './report.ts'
import { analyze, csv, escapeHtml } from './analysis.ts'
import { readSources } from './sources.ts'
import { readableEvidence } from './templates.ts'

export async function startStudio(runtime: CeteRuntime, input: StudioInput, signal: AbortSignal) {
  const template = input.template
  requireStudio(template === 'analysis' || template === 'research', '未知的工作室。')
  const store = runtime.getStore()
  const language = input.language === undefined ? store.language() : input.language
  requireStudio(language === 'zh' || language === 'en', '请选择中文或英文。')
  const spec = studioCatalog[template][language]
  const reportLimit = validateReportLimit(input.reportLimit)
  const objective = studioText(input.objective, 4000)
  const maxTurns = bounded(input.maxTurns, 22, studioWorkflows[template].length * 2, 24)
  const maxReworks = bounded(input.maxReworks, 2, 0, 3)
  const timeoutSec = bounded(input.timeoutSec, 1800, 1, 86400)
  signal.throwIfAborted()
  requireStudio(!runtime.isDisposed, '工作室已关闭，请重新打开。')
  let room: BotRecord | undefined
  if (input.conversationId !== undefined) {
    requireStudio(typeof input.conversationId === 'string' && input.conversationId, '无效的群聊 ID。')
    room = store.getBot(input.conversationId)
    requireStudio(room?.kind === 'room' && room.id === input.conversationId && room.memberIds.length === spec.roles.length,
      '复用群聊时需按模板角色顺序提供相同数量的成员。')
    store.resolveSessionId(room.id, input.sessionId, true)
  } else {
    requireStudio(input.sessionId === undefined, '新建工作室不接受已有会话 ID。')
    if (input.name !== undefined) studioText(input.name, 60)
  }
  const analysis = input.table === undefined ? undefined : analyze(input.table, language)
  requireStudio(template !== 'analysis' || analysis, '数据分析需要提供表格。')
  const sources = await readSources(input.sources === undefined ? [] : input.sources)
  const hasEvidence = () => sources.some(readableEvidence)
  let discovery: StudioSnapshot['discovery']
  if (input.discovery !== undefined) {
    requireStudio(template === 'research' && input.discovery, '仅科研工作室支持检索。')
    const { provider } = input.discovery
    requireStudio(provider !== 'deepseek' || hasEvidence(), '网页搜索只提供线索，请先添加论文材料或单独调用检索。')
    const query = studioText(input.discovery.query, 300)
    signal.throwIfAborted()
    const matches = await runtime.searchStudio(provider, query, signal)
    const hits = matches.map(m => ({ title: studioText(m.title, 400), url: studioText(m.url, 1000) }))
    discovery = { query, provider, hits }
    // Only promote abstracts when the user requested a topic-only study.
    if (!sources.length && provider === 'crossref') {
      const seen = new Set<string>()
      const papers = matches.filter(m => {
        const id = m.title.trim().toLowerCase()
        if (!m.text || seen.has(id) || !m.doi || seen.has(m.doi)) return false
        seen.add(id)
        seen.add(m.doi)
        return true
      })
      sources.push(...await readSources(papers))
    }
  }
  requireStudio(template !== 'research' || hasEvidence(),
    '请至少提供一份摘要、论文或原文摘录。搜索摘要只能用于发现文献。')
  signal.throwIfAborted()
  requireStudio(!runtime.isDisposed, '工作室已关闭，请重新打开。')
  if (!room) {
    const name = input.name === undefined ? spec.name : studioText(input.name, 60)
    room = store.saveTeamDraft(studioDraft(template, language, { name }), { numberDuplicates: true }).at(-1)!
  } else {
    // A search or PDF extraction can outlive a roster edit. Never send the evidence to a replacement member.
    const current = store.getBot(room.id)
    const members = room.memberIds
    requireStudio(current?.id === room.id && current.memberIds.length === members.length &&
      current.memberIds.every((id, i) => id === members[i]), '工作室成员已变更，请核对后重试。')
  }
  return runtime.studioRuns.create({ conversationId: room.id, sessionId: input.sessionId, objective, reportLimit, maxTurns, maxReworks,
    timeoutSec }, { template, language, sources, analysis, discovery })
}

export function studioArchive({ g, snapshot, results }: ReturnType<CeteRuntime['studioRuns']['delivery']>) {
  const { sources, analysis, template } = snapshot
  const files: Record<string, Uint8Array> = {}
  const put = (name: string, value: string) => { files[name] = strToU8((name.endsWith('.csv') ? '\uFEFF' : '') + value) }
  const language = snapshot.language ?? 'zh'
  const spec = studioCatalog[template][language]
  const stages = studioWorkflows[template]
  const references = language === 'en' ? 'References' : '资料索引'
  if (snapshot.discovery) {
    const { provider, query, hits } = snapshot.discovery
    put('discovery.csv', csv([['provider', 'query', 'title', 'url'], ...hits.map(h => [provider, query, h.title, h.url])]))
    put('discovery.json', JSON.stringify(snapshot.discovery, null, 2))
  }
  stages.forEach(([file], i) => put(file, results[i]!))
  const bibliography = sources.map(s => '[' + s.id + '] ' + [s.title, s.authors, s.year, s.url || s.doi, s.access].filter(Boolean).join(' · '))
  if (analysis) bibliography.push('[D1] ' + analysis.description + ' · analysis/clean.csv · analysis/statistics.json')
  put('report.md', results.at(-1)! + '\n\n## ' + references + '\n\n' + bibliography.join('\n\n'))
  put('audit.json', JSON.stringify({ goal: g.objective, template, attempts: g.attempts, reviews: g.accepted,
    stages: stages.map(([file, owner, reviewer]) => ({ file, owner: spec.roles[owner]![0], reviewer: spec.roles[reviewer]![0] })) }, null, 2))
  if (sources.length) {
    put('references.csv', csv([['id', 'title', 'authors', 'year', 'doi', 'url', 'access', 'sha256'],
      ...sources.map(s => [s.id, s.title, s.authors, s.year, s.doi, s.url, s.access, s.sha256])]))
    if (template === 'research') {
      const rows = results[3]!.split(/\r?\n/).filter(s => s.trim()).map(s => [s.match(/\[(S\d+)\]/)?.[1] ?? '', s])
      put('evidence.csv', csv([['source', 'evidence'], ...rows]))
    }
  }
  if (analysis) {
    put('analysis/clean.csv', analysis.csv)
    put('analysis/statistics.json', JSON.stringify(JSON.parse(analysis.summary), null, 2))
    put('figures/comparison.svg', analysis.figure)
  }
  // Treat model text as plain text, including Markdown with embedded HTML.
  const body = results.at(-1)!.split(/\r?\n/).map(line => {
    const tag = /^#{1,3} /.test(line) ? 'h2' : 'p'
    return '<' + tag + '>' + escapeHtml(line.replace(/^#{1,3} /, '').replaceAll('**', '')) + '</' + tag + '>'
  }).join('')
  put('report.html', `<!doctype html><html lang="${language === 'en' ? 'en' : 'zh-CN'}"><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
  <title>${spec.name}</title><style>@page{size:A4;margin:18mm}body{max-width:760px;margin:30px auto;color:#152f40;font:15px/1.7 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
  header{color:#117567;letter-spacing:2px;border-bottom:2px solid;padding-bottom:8px}h2{font-size:19px;break-after:avoid;color:#145465}p{white-space:pre-wrap;margin:8px 0;orphans:3;widows:3}
  section{break-inside:avoid;font-size:12px}svg{width:100%;height:auto} @media print{body{margin:0;font-size:10.5pt}h2{font-size:14pt}}</style>
  <header>CETE　 /　 ${spec.name}</header><main>${body}</main>
  ${analysis ? '<section><h2>' + (language === 'en' ? 'Calculations' : '计算结果') + ' [D1]</h2>' + analysis.figure + '</section>' : ''}
  <section><h2>${references}</h2>${bibliography.map(s => '<p>' + escapeHtml(s) + '</p>').join('')}</section></html>`)
  return zipSync(files)
}
