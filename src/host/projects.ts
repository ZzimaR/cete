import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, type Stats } from 'node:fs'
import { join, posix } from 'node:path'
import type {
  BotRecord,
  MessageUsage,
  QaCheck,
  ProjectPauseReason,
  ProjectRecord,
  ProjectRole,
  ProjectStageKind,
  ProjectStageRecord,
  ProjectStreamEvent,
  QaVerdict,
  ToolStep,
  WorkspaceSnapshot,
} from '../shared/types.ts'
import { CeteError, errorMessage, isAbortError, isApprovalError } from './errors.ts'
import { acquireProjectOwner } from './project-owner.ts'
import type { CeteStore } from './store.ts'

/**
 * Architectural note on DSH Teams integration:
 * Installed DSH host packages do not expose a native Teams task-board adapter, and Cete's
 * independent room bots do not form a single continuable native DSH team tree. This initial
 * project runner therefore persists explicit local workflow state (atomic JSON under
 * `$DSH_HOME/cete/projects/`) while reusing native DSH `ctx.agents` execution, presets,
 * and approval/sandbox policies.
 */

const SNAPSHOT_MAX_FILES = 2000
const SNAPSHOT_MAX_DEPTH = 16
const SNAPSHOT_MAX_TOTAL_BYTES = 32 * 1024 * 1024
const SNAPSHOT_MAX_SINGLE_FILE_BYTES = 4 * 1024 * 1024
const SNAPSHOT_FILE_LIST_LIMIT = 200
const MAX_PROJECT_MEMORY_CHARS = 16_000
const MAX_STAGE_PREVIEW_CHARS = 2400
const MAX_MEMORY_SUGGESTION_CHARS = 600

function readProjectLimit(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new CeteError(`Project limits must be integers between ${min} and ${max}.`, 'CETE_INVALID_ARGS')
  }
  return value
}

export interface ProjectStageTurnOutput {
  text: string
  steps?: ToolStep[]
  modelUsed?: string
  usage?: MessageUsage
}

export interface ProjectStageExecutor {
  isHostSupported(): { ok: boolean; reason?: string }
  isBotBusy?(botId: string): boolean
  runStageTurn(params: {
    bot: BotRecord
    role: ProjectRole
    workspaceDir: string
    systemPrompt: string
    promptText: string
    signal: AbortSignal
    onJob?: (id: string) => void
    onReasoningDelta?: (delta: string) => void
    onTextDelta?: (delta: string) => void
    onToolCall?: (step: ToolStep) => void
    onToolResult?: (step: ToolStep) => void
  }): Promise<ProjectStageTurnOutput>
  getProjectDefaults(): { maxQaReturns: number; maxTotalStages: number }
}

export interface CreateProjectInput {
  name: string
  goal: string
  acceptance: string
  plan?: string
  excludedPaths?: string[]
  teamRoomId?: string
  projectMemory?: string
  useRoleMemory?: boolean
  suggestMemory?: boolean
  maxQaReturns?: number
  maxTotalStages?: number
}

export interface UpdateProjectInput {
  id: string
  name?: string
  goal?: string
  acceptance?: string
  plan?: string
  excludedPaths?: string[]
  teamRoomId?: string
  projectMemory?: string
  useRoleMemory?: boolean
  suggestMemory?: boolean
  maxQaReturns?: number
  maxTotalStages?: number
}

function readBoundedFileBytes(filePath: string, expected: Stats, limit: number): { buf: Buffer; truncated: boolean } {
  const fd = openSync(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const opened = fstatSync(fd)
    if (!opened.isFile() || opened.ino !== expected.ino || opened.dev !== expected.dev) {
      throw new Error('Project file changed while it was being opened.')
    }
    const out = Buffer.allocUnsafe(limit)
    let total = 0
    while (total < limit) {
      const n = readSync(fd, out, total, limit - total, total)
      if (n <= 0) break
      total += n
    }
    // Check if at least one more byte exists beyond the cap
    const extra = Buffer.allocUnsafe(1)
    const hasMore = readSync(fd, extra, 0, 1, total) > 0
    const closed = fstatSync(fd)
    return {
      buf: out.subarray(0, total),
      truncated: hasMore || total !== limit || closed.size !== expected.size || closed.mtimeMs !== expected.mtimeMs,
    }
  } finally {
    closeSync(fd)
  }
}

/**
 * Compute a deterministic, bounded snapshot of a managed project workspace.
 * Uses `lstatSync` exclusively and NEVER follows symlinks, so links pointing
 * outside the managed workspace are never traversed or read.
 */
function normalizeExcludedPaths(input: unknown): string[] {
  if (input === undefined) return []
  if (!Array.isArray(input) || input.length > 32) {
    throw new CeteError('Provide up to 32 relative paths to exclude.', 'CETE_INVALID_ARGS')
  }
  return [...new Set(input.map(value => {
    const path = typeof value === 'string' ? value.trim().replaceAll('\\', '/').replace(/\/$/, '') : ''
    if (!path || path.length > 240 || /[:\x00-\x1f*?]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new CeteError('Exclusions must be relative workspace paths without wildcards.', 'CETE_INVALID_ARGS')
    }
    return path
  }))].sort()
}

export function snapshotWorkspace(workspaceDir: string, excludedPaths?: string[]): WorkspaceSnapshot {
  const excluded = new Set(normalizeExcludedPaths(excludedPaths))
  const fileDigests = Object.create(null) as Record<string, string>
  const hasher = createHash('sha256')
  const files: string[] = []
  let fileCount = 0
  let totalBytes = 0
  let truncated = false
  let symlinksSkipped = 0

  if (!existsSync(workspaceDir)) {
    hasher.update('missing-workspace\n')
    return {
      hash: hasher.digest('hex'),
      fileCount: 0,
      totalBytes: 0,
      files: [],
      truncated: false,
      symlinksSkipped: 0,
    }
  }

  const root = lstatSync(workspaceDir)
  const canonicalRoot = root.isDirectory() ? realpathSync(workspaceDir) : undefined
  if (!canonicalRoot) {
    return {
      hash: hasher.update('invalid-workspace').digest('hex'), fileCount: 0, totalBytes: 0,
      files: [], truncated: true, symlinksSkipped: root.isSymbolicLink() ? 1 : 0,
    }
  }

  const walk = (absDir: string, relPrefix: string, depth: number): void => {
    if (depth > SNAPSHOT_MAX_DEPTH) {
      truncated = true
      hasher.update(`depth-limit:${relPrefix}\n`)
      return
    }
    let names: string[]
    try {
      if (realpathSync(absDir) !== join(canonicalRoot, relPrefix)) {
        truncated = true
        return
      }
      names = readdirSync(absDir).sort()
    } catch {
      truncated = true
      return
    }
    for (const name of names) {
      if (name === '.DS_Store') continue
      const absPath = join(absDir, name)
      const relPath = relPrefix ? posix.join(relPrefix, name) : name
      if (excluded.has(relPath)) continue
      let st
      try {
        st = lstatSync(absPath)
      } catch {
        truncated = true
        continue
      }
      if (st.isSymbolicLink()) {
        symlinksSkipped += 1
        // Record symlink presence without ever following or resolving its target
        hasher.update(`S:${relPath}\n`)
        continue
      }
      if (st.isDirectory()) {
        hasher.update(`D:${relPath}\n`)
        walk(absPath, relPath, depth + 1)
        continue
      }
      if (!st.isFile()) continue

      if (fileCount >= SNAPSHOT_MAX_FILES) {
        truncated = true
        hasher.update(`file-limit:${relPath}\n`)
        continue
      }

      fileCount += 1
      if (files.length < SNAPSHOT_FILE_LIST_LIMIT) files.push(relPath)

      const remainingBudget = Math.max(0, SNAPSHOT_MAX_TOTAL_BYTES - totalBytes)
      const readLimit = Math.min(SNAPSHOT_MAX_SINGLE_FILE_BYTES, remainingBudget, st.size)
      const fileHash = createHash('sha256')
      if (readLimit > 0) {
        try {
          if (realpathSync(absPath) !== join(canonicalRoot, relPath)) {
            truncated = true
            continue
          }
          const { buf, truncated: fileTrunc } = readBoundedFileBytes(absPath, st, readLimit)
          fileHash.update(buf)
          totalBytes += buf.length
          if (fileTrunc || readLimit < st.size) truncated = true
        } catch {
          truncated = true
        }
      } else if (st.size > 0) {
        truncated = true
      }

      const digest = fileHash.digest('hex')
      fileDigests[relPath] = digest
      hasher.update(JSON.stringify(['file', relPath, st.size, digest]) + '\n')
    }
  }

  walk(canonicalRoot, '', 0)
  return {
    hash: hasher.digest('hex'),
    fileCount,
    totalBytes,
    files,
    fileDigests,
    truncated,
    symlinksSkipped,
  }
}

function extractJsonCandidates(rawText: string): string[] {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) return []
  const candidates: string[] = []
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    candidates.push(trimmed)
  }
  const fenceRe = /```(?:json)?\s*([\s\S]*?)\s*```/gi
  let match: RegExpExecArray | null
  const fenced: string[] = []
  while ((match = fenceRe.exec(trimmed)) !== null) {
    const body = match[1]?.trim()
    if (body && body.startsWith('{') && body.endsWith('}')) {
      fenced.push(body)
    }
  }
  // Prefer the last JSON block when the reviewer prints notes before the final JSON contract
  for (let i = fenced.length - 1; i >= 0; i -= 1) {
    candidates.push(fenced[i]!)
  }
  return candidates
}

/**
 * Strictly parse and validate a QA reviewer's structured JSON verdict contract.
 * Never infers pass/fail from free-form prose heuristics.
 */
export function parseAndValidateQaVerdict(
  rawText: string,
  expectedRevisionHash: string,
  criterionCount?: number,
): { ok: true; verdict: QaVerdict } | { ok: false; error: string } {
  const candidates = extractJsonCandidates(rawText)
  if (candidates.length === 0) {
    return {
      ok: false,
      error: 'QA response did not include a structured JSON verdict block.',
    }
  }

  let parsed: unknown = null
  for (const candidate of candidates) {
    try {
      const obj = JSON.parse(candidate)
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj
        break
      }
    } catch {
      // Try next candidate
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'QA verdict JSON could not be parsed as an object.',
    }
  }

  const obj = parsed as Record<string, unknown>
  const verdictVal = obj.verdict
  if (verdictVal !== 'pass' && verdictVal !== 'fail') {
    return {
      ok: false,
      error: `Invalid QA verdict "${String(verdictVal ?? '')}"; expected "pass" or "fail".`,
    }
  }

  const reviewedRevision = typeof obj.reviewedRevision === 'string' ? obj.reviewedRevision.trim() : ''
  if (!reviewedRevision) {
    return {
      ok: false,
      error: 'QA verdict is missing required "reviewedRevision" hash.',
    }
  }
  if (reviewedRevision !== expectedRevisionHash) {
    return {
      ok: false,
      error: `Stale QA verdict: reviewedRevision "${reviewedRevision.slice(0, 12)}" does not match expected workspace revision "${expectedRevisionHash.slice(0, 12)}".`,
    }
  }

  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : ''
  if (!summary) {
    return {
      ok: false,
      error: 'QA verdict is missing a non-empty "summary".',
    }
  }

  const rawEvidence = Array.isArray(obj.evidence) ? obj.evidence : []
  const evidence = rawEvidence
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
  if (evidence.length === 0) {
    return {
      ok: false,
      error: 'QA verdict must include at least one tangible item in "evidence".',
    }
  }

  const rawIssues = Array.isArray(obj.issues) ? obj.issues : []
  const issues = rawIssues
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)

  if (verdictVal === 'fail' && issues.length === 0) {
    return {
      ok: false,
      error: 'QA "fail" verdict must include at least one actionable item in "issues".',
    }
  }

  const checks: QaCheck[] = []
  if (obj.checks !== undefined) {
    if (!Array.isArray(obj.checks) || obj.checks.length > 100) {
      return { ok: false, error: 'QA checks must be a list of criterion results.' }
    }
    for (const check of obj.checks) {
      if (!check || !Number.isInteger(check.criterion) || check.criterion < 1 ||
          (criterionCount !== undefined && check.criterion > criterionCount) ||
          checks.some(item => item.criterion === check.criterion) ||
          !['pass', 'fail', 'unverified'].includes(check.outcome) ||
          typeof check.evidence !== 'string' || !check.evidence.trim()) {
        return { ok: false, error: 'QA checks must reference unique criterion numbers and include an outcome and evidence.' }
      }
      checks.push({ criterion: check.criterion, outcome: check.outcome, evidence: check.evidence.trim().slice(0, 1000) })
    }
    if (verdictVal === 'pass' && (checks.some(check => check.outcome !== 'pass') ||
        (criterionCount !== undefined && checks.length !== criterionCount))) {
      return { ok: false, error: 'A passing QA verdict must cover and pass every acceptance criterion.' }
    }
  }

  const suggestion = verdictVal === 'pass' && typeof obj.memorySuggestion === 'string'
    ? obj.memorySuggestion.trim()
    : ''

  return {
    ok: true,
    verdict: {
      verdict: verdictVal,
      reviewedRevision,
      summary,
      evidence,
      ...(checks.length ? { checks } : {}),
      ...(issues.length > 0 ? { issues } : {}),
      ...(suggestion && suggestion.length <= MAX_MEMORY_SUGGESTION_CHARS ? { memorySuggestion: suggestion } : {}),
    },
  }
}

export function isBotEligibleForRole(bot: BotRecord, role: ProjectRole): boolean {
  if (bot.kind !== 'bot') return false
  if (bot.mode !== 'agent') return false
  if (bot.modelConfig.source !== 'dsh') return false
  return Array.isArray(bot.projectRoles) && bot.projectRoles.includes(role)
}

/**
 * Deterministically select an eligible RD bot and a distinct eligible QA bot
 * based solely on explicitly configured `projectRoles` capabilities.
 */
export function selectProjectRoles(
  store: CeteStore,
  options: {
    teamRoomId?: string
    preferredRdBotId?: string
    preferredQaBotId?: string
  },
): { ok: true; rdBot: BotRecord; qaBot: BotRecord } | { ok: false; message: string } {
  const allBots = store.listBots()
  let pool: BotRecord[]

  if (options.teamRoomId) {
    const room = allBots.find(b => b.id === options.teamRoomId && b.kind === 'room')
    if (!room) {
      return {
        ok: false,
        message: `Selected team room "${options.teamRoomId}" no longer exists.`,
      }
    }
    const memberSet = new Set(room.memberIds)
    pool = allBots.filter(b => b.kind === 'bot' && memberSet.has(b.id))
  } else {
    pool = allBots.filter(b => b.kind === 'bot')
  }

  // Deterministic ordering: oldest created first, tie-break by id
  const ordered = [...pool].sort((a, b) => (a.createdAtMs - b.createdAtMs) || a.id.localeCompare(b.id))
  const rdCandidates = ordered.filter(b => isBotEligibleForRole(b, 'rd'))
  const qaCandidates = ordered.filter(b => isBotEligibleForRole(b, 'qa'))

  if (rdCandidates.length === 0) {
    return {
      ok: false,
      message: 'No eligible RD bot found. Configure an Agent-mode DSH bot with the explicit "rd" capability.',
    }
  }
  if (qaCandidates.length === 0) {
    return {
      ok: false,
      message: 'No eligible QA bot found. Configure an Agent-mode DSH bot with the explicit "qa" capability.',
    }
  }

  // Preserve existing valid distinct assignment when still eligible
  if (options.preferredRdBotId && options.preferredQaBotId && options.preferredRdBotId !== options.preferredQaBotId) {
    const prefRd = rdCandidates.find(b => b.id === options.preferredRdBotId)
    const prefQa = qaCandidates.find(b => b.id === options.preferredQaBotId)
    if (prefRd && prefQa) {
      return { ok: true, rdBot: prefRd, qaBot: prefQa }
    }
  }

  // Prefer dedicated single-role bots first so a dual-role bot does not block distinct pairing
  const rdRanked = [...rdCandidates].sort((a, b) => (a.projectRoles?.length ?? 2) - (b.projectRoles?.length ?? 2))
  const qaRanked = [...qaCandidates].sort((a, b) => (a.projectRoles?.length ?? 2) - (b.projectRoles?.length ?? 2))

  for (const rd of rdRanked) {
    if (options.preferredRdBotId && rd.id !== options.preferredRdBotId) continue
    for (const qa of qaRanked) {
      if (rd.id !== qa.id) {
        return { ok: true, rdBot: rd, qaBot: qa }
      }
    }
  }

  return {
    ok: false,
    message: options.preferredRdBotId
      ? 'The assigned RD is no longer available or has no distinct eligible QA.'
      : 'RD and QA must be distinct bots. Configure a second eligible bot.',
  }
}

function buildPrivateSkillsSection(store: CeteStore, bot: BotRecord): string {
  if (!bot.skillIds || bot.skillIds.length === 0) return ''
  const byId = new Map(store.listSkills().map(s => [s.id, s]))
  const assigned = bot.skillIds.map(id => byId.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
  if (assigned.length === 0) return ''
  const blocks = assigned.map(s => (s.description ? `### ${s.name} — ${s.description}\n${s.instructions}` : `### ${s.name}\n${s.instructions}`))
  return `\n\n[Assigned Private Skills (Instruction-Only)]\n${blocks.join('\n\n')}`
}

/**
 * Build isolated system prompt for a project stage.
 * - Includes per-role private memory ONLY when `bot.roleMemory.enabled === true`.
 * - Includes project memory scoped exclusively to this project.
 * - NEVER reads standalone DM history or room transcripts.
 */
export function buildProjectStageSystemPrompt(
  store: CeteStore,
  bot: BotRecord,
  project: ProjectRecord,
  stage: ProjectStageKind,
): string {
  const parts: string[] = []
  if (bot.systemPrompt.trim()) parts.push(bot.systemPrompt.trim())

  const skills = buildPrivateSkillsSection(store, bot)
  if (skills) parts.push(skills.trim())

  if (project.useRoleMemory !== false && bot.roleMemory?.enabled && bot.roleMemory.content.trim()) {
    parts.push(
      `[Private Role Instruction Memory — ${bot.name}]\n`
      + 'Follow these manually configured private instructions for your role only:\n'
      + bot.roleMemory.content.trim(),
    )
  }

  if (project.projectMemory.trim()) {
    parts.push(
      `[Project Notes — ${project.name}]\n`
      + project.projectMemory.trim(),
    )
  }

  if (stage === 'rd_implement' || stage === 'rd_fix') {
    parts.push(
      '[Project Runner Role: RD]\n'
      + `You are the assigned RD worker for isolated local project "${project.name}".\n`
      + `Work ONLY inside the managed project workspace: ${project.workspaceDir}\n`
      + 'Create or update tangible deliverable files in this workspace to satisfy the Goal and Acceptance Criteria, then summarize what you created and verified.',
    )
  } else {
    parts.push(
      '[Project Runner Role: Independent QA]\n'
      + `You are the independent QA reviewer for isolated local project "${project.name}".\n`
      + `Inspect the deliverables in: ${project.workspaceDir}\n`
      + 'CRITICAL RULES:\n'
      + '1. Do NOT modify, create, or delete any files in the workspace. Any workspace mutation invalidates your review.\n'
      + '2. Verify deliverables against the Acceptance Criteria and collect concrete evidence.\n'
      + '3. End your response with a strict JSON block matching this exact schema:\n'
      + '```json\n'
      + '{\n'
      + '  "verdict": "pass" | "fail",\n'
      + '  "reviewedRevision": "<exact expected revision hash provided in the task>",\n'
      + '  "summary": "<concise review summary>",\n'
      + '  "evidence": ["<concrete file/command/check observation>"],\n'
      + '  "checks": [{"criterion": 1, "outcome": "pass", "evidence": "<observed result>"}],\n'
      + '  "issues": ["<required non-empty actionable issue list when verdict is fail>"]\n'
      + '}\n'
      + '```',
    )
    if (project.suggestMemory) {
      parts.push(
        'For a passing review, optionally add "memorySuggestion" to the JSON verdict. ' +
        'Use at most two short bullets and under 600 characters. Capture only stable project invariants from the acceptance criteria and the smallest reproducible verification command you actually ran. ' +
        'Omit project IDs, absolute paths, exact test counts, fixture markers, README footers and incidental output. Do not infer permanent rules from the current file list. ' +
        'Exclude private role instructions and secrets. A person reviews the draft before it becomes project memory.',
      )
    }
  }

  return parts.join('\n\n')
}

export function buildProjectStagePrompt(
  project: ProjectRecord,
  stage: ProjectStageKind,
  snapshot: WorkspaceSnapshot,
): string {
  const lines: string[] = [
    `Project: ${project.name} (${project.id})`,
    `Stage: ${stage}`,
    `Managed Workspace: ${project.workspaceDir}`,
    '',
    '## Goal',
    project.goal,
    '',
    '## Acceptance Criteria',
    project.acceptance,
  ]

  if (project.plan.trim()) {
    lines.push('', '## Plan', project.plan.trim())
  }

  if (stage === 'rd_fix' && project.lastQaIssues && project.lastQaIssues.length > 0) {
    lines.push(
      '',
      `## QA Returned Issues (Return #${project.qaReturnCount} of ${project.maxQaReturns})`,
      ...project.lastQaIssues.map((issue, idx) => `${idx + 1}. ${issue}`),
      '',
      'Fix every listed issue by updating the deliverables in the managed workspace.',
    )
  }

  if (stage === 'qa_review') {
    lines.push(
      '',
      '## Numbered Acceptance Criteria',
      ...acceptanceCriteria(project.acceptance).map((criterion, index) => `${index + 1}. ${criterion}`),
      'Report one checks entry for each criterion, with outcome pass, fail, or unverified.',
      ...(project.excludedPaths?.length ? [`Excluded from revision: ${project.excludedPaths.join(', ')}`] : []),
      '',
      '## Revision Under Review',
      `expectedRevisionHash: ${project.deliverableRevisionHash ?? snapshot.hash}`,
      `fileCount: ${snapshot.fileCount}`,
      ...(snapshot.files.length > 0 ? ['files:', ...snapshot.files.map(f => `- ${f}`)] : ['files: (none)']),
      '',
      'Inspect the workspace without mutating it, verify every acceptance criterion, and output the required JSON verdict with the exact reviewedRevision hash above.',
    )
  }

  return lines.join('\n')
}

export function acceptanceCriteria(input: string): string[] {
  return input.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 100)
}

function clipPreview(text: string): string {
  const s = String(text || '').trim()
  return s.length <= MAX_STAGE_PREVIEW_CHARS ? s : `${s.slice(0, MAX_STAGE_PREVIEW_CHARS)}…`
}

export class ProjectRunner {
  private readonly activeProjects = new Map<string, AbortController>()
  private readonly busyBots = new Map<string, string>()
  private readonly pendingControl = new Map<string, 'pause' | 'stop'>()
  private readonly listeners = new Map<string, Set<(event: ProjectStreamEvent) => void>>()
  private releaseOwner?: () => void
  private disposed = false
  private tickScheduled = false

  subscribe(projectId: string, listener: (event: ProjectStreamEvent) => void): () => void {
    let set = this.listeners.get(projectId)
    if (!set) {
      set = new Set()
      this.listeners.set(projectId, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
      if (set && set.size === 0) this.listeners.delete(projectId)
    }
  }

  private emit(projectId: string, event: ProjectStreamEvent): void {
    const set = this.listeners.get(projectId)
    if (!set || set.size === 0) return
    for (const listener of set) {
      try { listener(event) } catch {}
    }
  }

  private persist(project: ProjectRecord): ProjectRecord {
    const saved = this.store.saveProject(project)
    this.emit(saved.id, { type: 'project-update', project: saved })
    return saved
  }

  constructor(
    private readonly store: CeteStore,
    private readonly executor: ProjectStageExecutor,
    options?: { autoStart?: boolean },
  ) {
    if (this.store.listProjects().length === 0) return
    try {
      this.ensureOwner()
    } catch (err) {
      if (err instanceof CeteError && (err.code === 'CETE_RUN_ACTIVE' || err.code === 'CETE_AGENT_UNAVAILABLE')) return
      throw err
    }
    if (options?.autoStart !== false) this.scheduleTick()
  }

  private ensureOwner(): void {
    if (this.disposed) throw new CeteError('Project runner is stopped.', 'CETE_ABORTED')
    if (this.releaseOwner) return
    const release = acquireProjectOwner(this.store.dataDir)
    try {
      this.recoverOnStartup()
      this.releaseOwner = release
    } catch (err) {
      release()
      throw err
    }
  }

  private releaseOwnerAfterDrain(): void {
    if (!this.disposed || this.activeProjects.size > 0) return
    this.releaseOwner?.()
    this.releaseOwner = undefined
  }

  getActiveRunsCount(): number {
    return this.activeProjects.size
  }

  isBotBusy(botId: string): boolean {
    return this.busyBots.has(botId)
  }

  listProjects(): ProjectRecord[] {
    return this.store.listProjects()
  }

  getProject(id: string): ProjectRecord | undefined {
    return this.store.getProject(id)
  }

  requireProject(id: string): ProjectRecord {
    return this.store.requireProject(id)
  }

  /**
   * Recover persisted project state on host startup:
   * - In-flight projects (`status === 'running'` or non-null `activeAttempt`) transition
   *   conservatively to `'interrupted'` and require explicit user resume.
   * - Queued projects (`status === 'queued'` with no `activeAttempt`) remain queued and
   *   automatically resume once `scheduleTick()` runs.
   */
  private recoverOnStartup(): void {
    const now = Date.now()
    for (const project of this.store.listProjects()) {
      if (project.status === 'running' || project.activeAttempt) {
        const activeStageId = project.activeAttempt?.stageId
        const timeline = project.timeline.map((entry) => {
          if (entry.status === 'running' || (activeStageId && entry.id === activeStageId)) {
            return {
              ...entry,
              status: 'interrupted' as const,
              endedAtMs: entry.endedAtMs ?? now,
              error: entry.error || 'Host restarted while stage was in flight.',
            }
          }
          return entry
        })
        const recovered: ProjectRecord = {
          ...project,
          status: 'interrupted',
          pauseReason: 'interrupted',
          pauseMessage: 'Host restarted while a stage was in flight. Review the workspace and explicitly resume.',
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline,
          updatedAtMs: now,
        }
        this.persist(recovered)
      } else if (project.status === 'queued' && project.waitingForBotId) {
        this.persist({
          ...project,
          waitingForBotId: undefined,
          updatedAtMs: now,
        })
      }
    }
  }

  createProject(input: CreateProjectInput): ProjectRecord {
    this.ensureOwner()
    const name = String(input.name || '').trim()
    const goal = String(input.goal || '').trim()
    const acceptance = String(input.acceptance || '').trim()
    if (!name) throw new CeteError('Project name is required.', 'CETE_INVALID_ARGS')
    if (name.length > 100) throw new CeteError('Project name must be 100 characters or fewer.', 'CETE_INVALID_ARGS')
    if (!goal) throw new CeteError('Project goal is required.', 'CETE_INVALID_ARGS')
    if (!acceptance) throw new CeteError('Project acceptance criteria are required.', 'CETE_INVALID_ARGS')

    const teamRoomId = input.teamRoomId ? String(input.teamRoomId).trim() : undefined
    if (teamRoomId) {
      const room = this.store.getBot(teamRoomId)
      if (!room || room.kind !== 'room') {
        throw new CeteError(`Team room "${teamRoomId}" does not exist.`, 'CETE_INVALID_ARGS')
      }
    }

    const projectMemory = String(input.projectMemory ?? '').trim()
    if (projectMemory.length > MAX_PROJECT_MEMORY_CHARS) {
      throw new CeteError(`Project memory must be ${MAX_PROJECT_MEMORY_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
    }

    const defaults = this.executor.getProjectDefaults()
    const maxQaReturns = readProjectLimit(input.maxQaReturns, defaults.maxQaReturns, 0, 10)
    const maxTotalStages = readProjectLimit(input.maxTotalStages, defaults.maxTotalStages, 2, 20)

    const id = `proj-${randomUUID().slice(0, 8)}`
    const workspaceDir = this.store.ensureProjectWorkspaceDir(id)
    const now = Date.now()

    const roleCheck = selectProjectRoles(this.store, { teamRoomId })
    const hostCheck = this.executor.isHostSupported()

    let status: ProjectRecord['status'] = 'queued'
    let pauseReason: ProjectPauseReason | undefined
    let pauseMessage: string | undefined

    if (!hostCheck.ok) {
      status = 'paused'
      pauseReason = 'unsupported_host'
      pauseMessage = hostCheck.reason || 'Host does not support DSH native Agent execution.'
    } else if (!roleCheck.ok) {
      status = 'paused'
      pauseReason = 'no_eligible_role'
      pauseMessage = roleCheck.message
    }

    const record: ProjectRecord = {
      id,
      name,
      goal,
      acceptance,
      plan: String(input.plan ?? '').trim(),
      excludedPaths: normalizeExcludedPaths(input.excludedPaths),
      ...(teamRoomId ? { teamRoomId } : {}),
      workspaceDir,
      status,
      nextStage: 'rd_implement',
      ...(pauseReason ? { pauseReason } : {}),
      ...(pauseMessage ? { pauseMessage } : {}),
      ...(roleCheck.ok ? {
        rdBotId: roleCheck.rdBot.id,
        rdBotName: roleCheck.rdBot.name,
        qaBotId: roleCheck.qaBot.id,
        qaBotName: roleCheck.qaBot.name,
      } : {}),
      qaReturnCount: 0,
      maxQaReturns,
      totalStagesExecuted: 0,
      maxTotalStages,
      projectMemory,
      useRoleMemory: input.useRoleMemory !== false,
      suggestMemory: input.suggestMemory === true,
      activeAttempt: null,
      timeline: [],
      createdAtMs: now,
      updatedAtMs: now,
    }

    this.persist(record)
    if (record.status === 'queued') {
      this.scheduleTick()
    }
    return record
  }

  confirmProject(id: string, revision: string): ProjectRecord {
    this.ensureOwner()
    const project = this.store.requireProject(id)
    if (project.status !== 'completed' || !revision || project.deliverableRevisionHash !== revision) {
      throw new CeteError('Only the current completed delivery can be confirmed.', 'CETE_INVALID_ARGS')
    }
    const snapshot = snapshotWorkspace(project.workspaceDir, project.excludedPaths)
    if (snapshot.hash !== revision || snapshot.truncated || snapshot.symlinksSkipped) {
      throw new CeteError('Workspace files changed since QA. Confirmation was not recorded.', 'CETE_INVALID_ARGS')
    }
    const updated = { ...project, confirmedRevision: { hash: revision, atMs: Date.now() }, updatedAtMs: Date.now() }
    this.persist(updated)
    return updated
  }

  updateProject(input: UpdateProjectInput): ProjectRecord {
    this.ensureOwner()
    const existing = this.store.requireProject(input.id)
    const name = input.name !== undefined ? String(input.name).trim() : existing.name
    if (!name) throw new CeteError('Project name is required.', 'CETE_INVALID_ARGS')
    if (name.length > 100) throw new CeteError('Project name must be 100 characters or fewer.', 'CETE_INVALID_ARGS')

    const goal = input.goal !== undefined ? String(input.goal).trim() : existing.goal
    if (!goal) throw new CeteError('Project goal is required.', 'CETE_INVALID_ARGS')

    const acceptance = input.acceptance !== undefined ? String(input.acceptance).trim() : existing.acceptance
    if (!acceptance) throw new CeteError('Project acceptance criteria are required.', 'CETE_INVALID_ARGS')

    const projectMemory = input.projectMemory !== undefined
      ? String(input.projectMemory).trim()
      : existing.projectMemory
    if (projectMemory.length > MAX_PROJECT_MEMORY_CHARS) {
      throw new CeteError(`Project memory must be ${MAX_PROJECT_MEMORY_CHARS} characters or fewer.`, 'CETE_INVALID_ARGS')
    }

    let teamRoomId = existing.teamRoomId
    if (input.teamRoomId !== undefined) {
      const cleaned = String(input.teamRoomId).trim()
      if (!cleaned) {
        teamRoomId = undefined
      } else {
        const room = this.store.getBot(cleaned)
        if (!room || room.kind !== 'room') {
          throw new CeteError(`Team room "${cleaned}" does not exist.`, 'CETE_INVALID_ARGS')
        }
        teamRoomId = room.id
      }
    }

    const maxQaReturns = readProjectLimit(input.maxQaReturns, existing.maxQaReturns, 0, 10)
    const maxTotalStages = readProjectLimit(input.maxTotalStages, existing.maxTotalStages, 2, 20)

    const plan = input.plan !== undefined ? String(input.plan).trim() : existing.plan
    const excludedPaths = input.excludedPaths === undefined
      ? existing.excludedPaths ?? [] : normalizeExcludedPaths(input.excludedPaths)
    const exclusionsChanged = JSON.stringify(excludedPaths) !== JSON.stringify(existing.excludedPaths ?? [])
    if (exclusionsChanged && existing.deliverableRevisionHash) {
      throw new CeteError('A deliverable already exists. Start a project with a new acceptance scope.', 'CETE_INVALID_ARGS')
    }
    const scopeChanged = goal !== existing.goal || acceptance !== existing.acceptance ||
      plan !== existing.plan || teamRoomId !== existing.teamRoomId || exclusionsChanged
    if (scopeChanged && (this.activeProjects.has(existing.id) || existing.status === 'completed')) {
      throw new CeteError('Pause any active stage before changing its scope. Create a new project to change a completed brief.', 'CETE_RUN_ACTIVE')
    }

    const updated: ProjectRecord = {
      ...existing,
      name,
      goal,
      acceptance,
      plan,
      excludedPaths,
      ...(teamRoomId ? { teamRoomId } : { teamRoomId: undefined }),
      projectMemory,
      useRoleMemory: input.useRoleMemory === undefined ? existing.useRoleMemory : input.useRoleMemory === true,
      suggestMemory: input.suggestMemory === undefined ? existing.suggestMemory : input.suggestMemory === true,
      maxQaReturns,
      maxTotalStages,
      updatedAtMs: Date.now(),
    }
    this.persist(updated)
    return updated
  }

  pauseProject(id: string): ProjectRecord {
    this.ensureOwner()
    const project = this.store.requireProject(id)
    if (project.status === 'completed' || project.status === 'stopped') {
      return project
    }
    const active = this.activeProjects.get(project.id)
    if (active) {
      this.pendingControl.set(project.id, 'pause')
      active.abort(new CeteError('Project paused by user.', 'CETE_ABORTED'))
      return this.store.requireProject(project.id)
    }
    const updated: ProjectRecord = {
      ...project,
      status: 'paused',
      pauseReason: 'user_paused',
      pauseMessage: 'Paused by user.',
      waitingForBotId: undefined,
      activeAttempt: null,
      updatedAtMs: Date.now(),
    }
    this.persist(updated)
    return updated
  }

  stopProject(id: string): ProjectRecord {
    this.ensureOwner()
    const project = this.store.requireProject(id)
    if (project.status === 'completed' || project.status === 'stopped') {
      return project
    }
    const active = this.activeProjects.get(project.id)
    if (active) {
      this.pendingControl.set(project.id, 'stop')
      active.abort(new CeteError('Project stopped by user.', 'CETE_ABORTED'))
      return this.store.requireProject(project.id)
    }
    const updated: ProjectRecord = {
      ...project,
      status: 'stopped',
      pauseReason: undefined,
      pauseMessage: 'Stopped by user.',
      waitingForBotId: undefined,
      activeAttempt: null,
      updatedAtMs: Date.now(),
    }
    this.persist(updated)
    return updated
  }

  resumeProject(id: string): ProjectRecord {
    this.ensureOwner()
    const project = this.store.requireProject(id)
    if (project.status === 'completed') {
      throw new CeteError('Completed projects cannot be resumed.', 'CETE_INVALID_ARGS')
    }
    if (project.status === 'running' || project.status === 'queued') {
      this.scheduleTick()
      return project
    }

    let nextStage = project.nextStage
    let qaReturnCount = project.qaReturnCount

    // If previously paused due to exhausted QA return cap, allow resuming into rd_fix once cap was raised
    if (project.pauseReason === 'fix_cap_exhausted') {
      if (project.qaReturnCount >= project.maxQaReturns) {
        const stillCapped: ProjectRecord = {
          ...project,
          status: 'paused',
          pauseReason: 'fix_cap_exhausted',
          pauseMessage: `QA return limit reached (${project.qaReturnCount}/${project.maxQaReturns}). Increase maxQaReturns before resuming.`,
          updatedAtMs: Date.now(),
        }
        this.persist(stillCapped)
        return stillCapped
      }
      qaReturnCount += 1
      nextStage = 'rd_fix'
    }

    const updated: ProjectRecord = {
      ...project,
      status: 'queued',
      nextStage,
      qaReturnCount,
      pauseReason: undefined,
      pauseMessage: undefined,
      waitingForBotId: undefined,
      activeAttempt: null,
      updatedAtMs: Date.now(),
    }
    this.persist(updated)
    this.scheduleTick()
    return updated
  }

  deleteProject(id: string): { deleted: ProjectRecord } {
    this.ensureOwner()
    if (this.activeProjects.has(id)) throw new CeteError('Stop the active project before removing it.', 'CETE_RUN_ACTIVE')
    return this.store.deleteProject(id)
  }

  dispose(): void {
    this.disposed = true
    for (const [projectId, controller] of this.activeProjects.entries()) {
      const current = this.store.getProject(projectId)
      if (current && (current.status === 'running' || current.activeAttempt)) {
        const now = Date.now()
        const activeStageId = current.activeAttempt?.stageId
        const timeline = current.timeline.map((entry) => {
          if (entry.status === 'running' || (activeStageId && entry.id === activeStageId)) {
            return {
              ...entry,
              status: 'interrupted' as const,
              endedAtMs: now,
              error: 'Host stopped while stage was in flight.',
            }
          }
          return entry
        })
        this.persist({
          ...current,
          status: 'interrupted',
          pauseReason: 'interrupted',
          pauseMessage: 'Host stopped while a stage was in flight. Explicitly resume when ready.',
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline,
          updatedAtMs: now,
        })
      }
      controller.abort(new CeteError('Plugin unloaded.', 'CETE_ABORTED'))
    }
    this.pendingControl.clear()
    this.releaseOwnerAfterDrain()
  }

  scheduleTick(): void {
    if (this.disposed || this.tickScheduled || !this.releaseOwner) return
    this.tickScheduled = true
    queueMicrotask(() => {
      this.tickScheduled = false
      if (!this.disposed) this.drainQueue()
    })
  }

  /**
   * Deterministic FIFO dispatcher enforcing:
   * - Single active writer per managed project (`activeProjects`)
   * - Single active worker per bot across all projects (`busyBots`)
   */
  drainQueue(): void {
    if (this.disposed || !this.releaseOwner) return
    const queued = this.store
      .listProjects()
      .filter(p => p.status === 'queued')
      .sort((a, b) => (a.createdAtMs - b.createdAtMs) || a.id.localeCompare(b.id))

    for (const project of queued) {
      if (this.activeProjects.has(project.id)) continue

      const hostCheck = this.executor.isHostSupported()
      if (!hostCheck.ok) {
        this.pauseWithReason(
          project,
          'unsupported_host',
          hostCheck.reason || 'Host does not support DSH native Agent execution.',
        )
        continue
      }

      if (project.totalStagesExecuted >= project.maxTotalStages) {
        this.pauseWithReason(
          project,
          'total_limit_exhausted',
          `Total stage limit reached (${project.totalStagesExecuted}/${project.maxTotalStages}).`,
        )
        continue
      }

      const roleSelection = selectProjectRoles(this.store, {
        teamRoomId: project.teamRoomId,
        preferredRdBotId: project.rdBotId,
        preferredQaBotId: project.qaBotId,
      })
      if (!roleSelection.ok) {
        this.pauseWithReason(project, 'no_eligible_role', roleSelection.message)
        continue
      }

      const requiredRole: ProjectRole = project.nextStage === 'qa_review' ? 'qa' : 'rd'
      const requiredBot = requiredRole === 'qa' ? roleSelection.qaBot : roleSelection.rdBot

      // Enforce one active worker per bot
      if (this.isBotBusy(requiredBot.id) || this.executor.isBotBusy?.(requiredBot.id)) {
        if (project.waitingForBotId !== requiredBot.id) {
          this.persist({
            ...project,
            rdBotId: roleSelection.rdBot.id,
            rdBotName: roleSelection.rdBot.name,
            qaBotId: roleSelection.qaBot.id,
            qaBotName: roleSelection.qaBot.name,
            waitingForBotId: requiredBot.id,
            updatedAtMs: Date.now(),
          })
        }
        continue
      }

      const controller = new AbortController()
      this.activeProjects.set(project.id, controller)
      this.busyBots.set(requiredBot.id, project.id)
      void this.executeStage(
        project.id,
        roleSelection.rdBot,
        roleSelection.qaBot,
        requiredRole,
        requiredBot,
        controller,
      )
    }
  }

  private pauseWithReason(project: ProjectRecord, reason: ProjectPauseReason, message: string): void {
    this.persist({
      ...project,
      status: 'paused',
      pauseReason: reason,
      pauseMessage: message,
      waitingForBotId: undefined,
      activeAttempt: null,
      updatedAtMs: Date.now(),
    })
  }

  private async executeStage(
    projectId: string,
    rdBot: BotRecord,
    qaBot: BotRecord,
    role: ProjectRole,
    bot: BotRecord,
    controller: AbortController,
  ): Promise<void> {
    try {
      const current = this.store.getProject(projectId)
      if (!current || current.status !== 'queued' || this.disposed) return

      const stage = current.nextStage
      const beforeSnapshot = snapshotWorkspace(current.workspaceDir, current.excludedPaths)
      if (beforeSnapshot.truncated || beforeSnapshot.symlinksSkipped > 0) {
        this.pauseWithReason(current, 'validation_failed', 'The workspace cannot be versioned completely. Remove symbolic links or reduce its size before resuming.')
        return
      }

      if (stage === 'qa_review') {
        if (!current.deliverableRevisionHash || beforeSnapshot.fileCount === 0) {
          this.pauseWithReason(
            current,
            'validation_failed',
            'Cannot run QA review without tangible RD deliverables in the managed workspace.',
          )
          return
        }
        if (beforeSnapshot.hash !== current.deliverableRevisionHash) {
          this.pauseWithReason(
            current,
            'validation_failed',
            `Workspace changed before QA review started (expected ${current.deliverableRevisionHash.slice(0, 12)}, found ${beforeSnapshot.hash.slice(0, 12)}).`,
          )
          return
        }
      }

      const startedAtMs = Date.now()
      const attempt = current.timeline.length + 1
      const stageId = `stg-${randomUUID().slice(0, 8)}`
      const attemptId = `att-${randomUUID().slice(0, 8)}`

      const stageRecord: ProjectStageRecord = {
        id: stageId,
        attempt,
        stage,
        role,
        botId: bot.id,
        botName: bot.name,
        status: 'running',
        startedAtMs,
        workspaceBeforeHash: beforeSnapshot.hash,
        ...(stage === 'qa_review' ? { expectedRevisionHash: current.deliverableRevisionHash } : {}),
      }

      const runningProject: ProjectRecord = {
        ...current,
        status: 'running',
        rdBotId: rdBot.id,
        rdBotName: rdBot.name,
        qaBotId: qaBot.id,
        qaBotName: qaBot.name,
        totalStagesExecuted: current.totalStagesExecuted + 1,
        waitingForBotId: undefined,
        pauseReason: undefined,
        pauseMessage: undefined,
        activeAttempt: {
          attemptId,
          stageId,
          stage,
          role,
          botId: bot.id,
          botName: bot.name,
          startedAtMs,
          workspaceBeforeHash: beforeSnapshot.hash,
        },
        timeline: [...current.timeline, stageRecord],
        updatedAtMs: startedAtMs,
      }
      this.persist(runningProject)

      const systemPrompt = buildProjectStageSystemPrompt(this.store, bot, runningProject, stage)
      const promptText = buildProjectStagePrompt(runningProject, stage, beforeSnapshot)

      let output: ProjectStageTurnOutput
      try {
        output = await this.executor.runStageTurn({
          bot,
          role,
          workspaceDir: runningProject.workspaceDir,
          systemPrompt,
          promptText,
          signal: controller.signal,
          onJob: jobId => {
            const latest = this.store.requireProject(projectId)
            this.persist({ ...latest, timeline: latest.timeline.map(item => item.id === stageId ? { ...item, jobId } : item) })
          },
          onReasoningDelta: delta => this.emit(projectId, { type: 'stage-reasoning-delta', projectId, stageId, delta }),
          onTextDelta: delta => this.emit(projectId, { type: 'stage-text-delta', projectId, stageId, delta }),
          onToolCall: step => this.emit(projectId, { type: 'stage-tool-call', projectId, stageId, step }),
          onToolResult: step => this.emit(projectId, { type: 'stage-tool-result', projectId, stageId, step }),
        })
      } catch (err) {
        if (this.disposed) return
        const latest = this.store.getProject(projectId)
        if (!latest) return

        const control = this.pendingControl.get(projectId)
        this.pendingControl.delete(projectId)
        const endedAtMs = Date.now()
        const errMsg = errorMessage(err)

        if (control === 'pause' || control === 'stop') {
          const nextTimeline = latest.timeline.map(st =>
            st.id === stageId
              ? { ...st, status: 'aborted' as const, endedAtMs, error: control === 'stop' ? 'Stopped by user.' : 'Paused by user.' }
              : st,
          )
          this.persist({
            ...latest,
            status: control === 'stop' ? 'stopped' : 'paused',
            pauseReason: control === 'stop' ? undefined : 'user_paused',
            pauseMessage: control === 'stop' ? 'Stopped by user.' : 'Paused by user.',
            activeAttempt: null,
            waitingForBotId: undefined,
            timeline: nextTimeline,
            updatedAtMs: endedAtMs,
          })
          return
        }

        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? {
                ...st,
                status: isAbortError(err) ? ('aborted' as const) : ('failed' as const),
                endedAtMs,
                error: errMsg,
              }
            : st,
        )
        this.persist({
          ...latest,
          status: 'paused',
          pauseReason: isApprovalError(err) ? 'approval_required' : 'stage_error',
          pauseMessage: errMsg,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      if (this.disposed) return
      const latest = this.store.getProject(projectId)
      if (!latest) return

      const control = this.pendingControl.get(projectId)
      this.pendingControl.delete(projectId)
      const endedAtMs = Date.now()
      if (control === 'pause' || control === 'stop') {
        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? { ...st, status: 'aborted' as const, endedAtMs, error: control === 'stop' ? 'Stopped by user.' : 'Paused by user.' }
            : st,
        )
        this.persist({
          ...latest,
          status: control === 'stop' ? 'stopped' : 'paused',
          pauseReason: control === 'stop' ? undefined : 'user_paused',
          pauseMessage: control === 'stop' ? 'Stopped by user.' : 'Paused by user.',
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      const afterSnapshot = snapshotWorkspace(latest.workspaceDir, latest.excludedPaths)
      const totalStagesExecuted = latest.totalStagesExecuted
      const incompleteSnapshot = afterSnapshot.truncated || afterSnapshot.symlinksSkipped > 0

      if (stage === 'rd_implement' || stage === 'rd_fix') {
        const missingDeliverables = afterSnapshot.fileCount === 0
        const unchangedWorkspace = afterSnapshot.hash === beforeSnapshot.hash

        if (incompleteSnapshot || missingDeliverables || unchangedWorkspace) {
          const reasonMsg = incompleteSnapshot
            ? 'RD output contains symbolic links or exceeds the workspace snapshot limits.'
            : missingDeliverables
            ? 'RD stage completed without producing any tangible deliverable files in the managed workspace.'
            : 'RD stage completed without modifying the managed workspace.'
          const nextTimeline = latest.timeline.map(st =>
            st.id === stageId
              ? {
                  ...st,
                  status: 'failed' as const,
                  endedAtMs,
                  workspaceAfterHash: afterSnapshot.hash,
                  deliverableFiles: afterSnapshot.files,
                  fileDigests: afterSnapshot.fileDigests,
                  usage: output.usage,
                  rawOutputPreview: clipPreview(output.text),
                  ...(output.steps ? { steps: output.steps } : {}),
                  ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
                  error: reasonMsg,
                }
              : st,
          )
          this.persist({
            ...latest,
            status: 'paused',
            pauseReason: 'validation_failed',
            pauseMessage: reasonMsg,
            totalStagesExecuted,
            activeAttempt: null,
            waitingForBotId: undefined,
            timeline: nextTimeline,
            updatedAtMs: endedAtMs,
          })
          return
        }

        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? {
                ...st,
                status: 'passed' as const,
                endedAtMs,
                workspaceAfterHash: afterSnapshot.hash,
                deliverableFiles: afterSnapshot.files,
                fileDigests: afterSnapshot.fileDigests,
                usage: output.usage,
                summary: clipPreview(output.text),
                rawOutputPreview: clipPreview(output.text),
                ...(output.steps ? { steps: output.steps } : {}),
                ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
              }
            : st,
        )
        this.persist({
          ...latest,
          status: 'queued',
          nextStage: 'qa_review',
          deliverableRevisionHash: afterSnapshot.hash,
          totalStagesExecuted,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      // QA review stage validation
      if (incompleteSnapshot || afterSnapshot.hash !== beforeSnapshot.hash) {
        const reasonMsg = incompleteSnapshot
          ? 'The workspace could not be versioned completely after review.'
          : 'Workspace was mutated during QA review; rejecting review output.'
        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? {
                ...st,
                status: 'failed' as const,
                endedAtMs,
                workspaceAfterHash: afterSnapshot.hash,
                deliverableFiles: afterSnapshot.files,
                fileDigests: afterSnapshot.fileDigests,
                usage: output.usage,
                rawOutputPreview: clipPreview(output.text),
                ...(output.steps ? { steps: output.steps } : {}),
                ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
                error: reasonMsg,
              }
            : st,
        )
        this.persist({
          ...latest,
          status: 'paused',
          pauseReason: 'validation_failed',
          pauseMessage: reasonMsg,
          totalStagesExecuted,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      const expectedRevision = latest.deliverableRevisionHash || beforeSnapshot.hash
      const validation = parseAndValidateQaVerdict(output.text, expectedRevision, acceptanceCriteria(latest.acceptance).length)
      if (!validation.ok) {
        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? {
                ...st,
                status: 'failed' as const,
                endedAtMs,
                workspaceAfterHash: afterSnapshot.hash,
                deliverableFiles: afterSnapshot.files,
                fileDigests: afterSnapshot.fileDigests,
                usage: output.usage,
                rawOutputPreview: clipPreview(output.text),
                ...(output.steps ? { steps: output.steps } : {}),
                ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
                error: validation.error,
              }
            : st,
        )
        this.persist({
          ...latest,
          status: 'paused',
          pauseReason: 'validation_failed',
          pauseMessage: validation.error,
          totalStagesExecuted,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      const verdict = validation.verdict
      if (!runningProject.suggestMemory || !latest.suggestMemory) delete verdict.memorySuggestion
      if (verdict.verdict === 'pass') {
        const nextTimeline = latest.timeline.map(st =>
          st.id === stageId
            ? {
                ...st,
                status: 'passed' as const,
                endedAtMs,
                workspaceAfterHash: afterSnapshot.hash,
                deliverableFiles: afterSnapshot.files,
                fileDigests: afterSnapshot.fileDigests,
                usage: output.usage,
                verdict,
                summary: verdict.summary,
                evidence: verdict.evidence,
                rawOutputPreview: clipPreview(output.text),
                ...(output.steps ? { steps: output.steps } : {}),
                ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
              }
            : st,
        )
        this.persist({
          ...latest,
          status: 'completed',
          pauseReason: undefined,
          pauseMessage: undefined,
          lastQaIssues: undefined,
          totalStagesExecuted,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      // QA returned verdict === 'fail'
      const nextTimeline = latest.timeline.map(st =>
        st.id === stageId
          ? {
              ...st,
              status: 'returned' as const,
              endedAtMs,
              workspaceAfterHash: afterSnapshot.hash,
              deliverableFiles: afterSnapshot.files,
              fileDigests: afterSnapshot.fileDigests,
              usage: output.usage,
              verdict,
              summary: verdict.summary,
              evidence: verdict.evidence,
              rawOutputPreview: clipPreview(output.text),
              ...(output.steps ? { steps: output.steps } : {}),
              ...(output.modelUsed ? { modelUsed: output.modelUsed } : {}),
            }
          : st,
      )

      if (latest.qaReturnCount >= latest.maxQaReturns) {
        this.persist({
          ...latest,
          status: 'paused',
          pauseReason: 'fix_cap_exhausted',
          pauseMessage: `QA rejected deliverables and max QA return attempts were exhausted (${latest.qaReturnCount}/${latest.maxQaReturns}).`,
          lastQaIssues: verdict.issues,
          totalStagesExecuted,
          activeAttempt: null,
          waitingForBotId: undefined,
          timeline: nextTimeline,
          updatedAtMs: endedAtMs,
        })
        return
      }

      this.persist({
        ...latest,
        status: 'queued',
        nextStage: 'rd_fix',
        qaReturnCount: latest.qaReturnCount + 1,
        lastQaIssues: verdict.issues,
        totalStagesExecuted,
        activeAttempt: null,
        waitingForBotId: undefined,
        timeline: nextTimeline,
        updatedAtMs: endedAtMs,
      })
    } finally {
      this.activeProjects.delete(projectId)
      if (this.busyBots.get(bot.id) === projectId) {
        this.busyBots.delete(bot.id)
      }
      this.releaseOwnerAfterDrain()
      if (!this.disposed) {
        this.scheduleTick()
      }
    }
  }
}
