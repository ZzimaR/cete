import { redactSecrets } from '../memory/extraction.ts'
import { ReplyTelemetry } from './telemetry.ts'
import { type ShellJobTracker, trackShellChecks } from './shell-job.ts'
import { ChangeJournal } from '../execution/changes.ts'
import { coordinateFileWrites } from '../execution/file-writes.ts'
import { visibleTools } from './tool-catalog.ts'
import { permissionIssue } from '@cete/contracts/permissionIssues.ts'
import { executionHint } from './shell.ts'
import { applyAgentPermission, registerAdditionalWritableRoots, type WritableRootsRegistration } from './permissions.ts'
import { describeBotCapabilities } from '../collaboration/router.ts'
import { randomUUID } from 'node:crypto'
import { defineTool, type ToolDefinition } from '../tools/index.ts'
import type { BotRecord, PublicAttachment, RetryNotice, ToolStep } from '@cete/contracts/types.ts'
import { registerAgentExperienceTools } from '../agent-tools.ts'
import { askUserTool, consultationTool, delegationTool, handoffTool, taskStatusTool } from '../collaboration/tool-schemas.ts'
import type { ApprovalDesk } from '../approvals.ts'
import { collaborationToolAccess, delegationOptions, type CollaborationTurnTools } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { buildWorkspaceHint, desktopFolderGrants, resolveWorkingDirectory } from '../context/workspace.ts'
import { CeteError, errorMessage } from '../errors.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import type { ResolvedRoute } from '../model-routing.ts'
import { safeGetService, type Context } from '../services.ts'
import type { CeteStore } from '../store.ts'
import type { ActiveAsyncTaskState, CollaborationContext } from '../tasks/executor.ts'
import { clip } from '../text.ts'
import { applyToolDenyList, getDeniedAgentTools } from './agent-tool-policy.ts'
import type { TurnImages } from './images.ts'
import { nativeTurnMessages, type AgentHandle, type Agents, type ContentBlock, type JobSettledData, type SessionId } from './protocol.ts'
import type { TurnOutput, TurnStreamCallbacks } from './types.ts'

interface AgentTurnDependencies {
  ctx: Context
  approvals: ApprovalDesk
  store: CeteStore
  memory: CeteMemoryService
  images: TurnImages
  collaboration: CollaborationTurnTools
  getConfig: () => ResolvedCeteConfig
  recordDiscoveredPresetTools: (defs: readonly { name: string; description?: string }[] | undefined) => void
  forwardGuidance: (live: ActiveAsyncTaskState) => void
}

function toolResultText(message: unknown): string {
  const content = (message as { content?: unknown } | undefined)?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => {
      const block = b as { type?: string; text?: string }
      return block?.type === 'text' && typeof block.text === 'string' ? block.text : ''
    })
    .filter(Boolean)
    .join('\n')
}

export class AgentTurnRunner {
  private readonly historyScopes = new Map<string, { targetId: string; sessionId?: string }>()

  canReadHistory(sessionId: string, targetId: string) {
    return !sessionId.startsWith('cete-') || this.historyScopes.get(sessionId)?.targetId === targetId
  }


  historySessionId(hostSessionId: string) {
    return this.historyScopes.get(hostSessionId)?.sessionId
  }

  constructor(private readonly deps: AgentTurnDependencies) {}

  async run(
    bot: BotRecord,
    route: ResolvedRoute,
    effectiveSystem: string,
    promptText: string,
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmCallStack: string[] = [bot.id],
    collabContext?: CollaborationContext,
    parentSessionId?: SessionId,
    delegationDepth?: number,
    images?: PublicAttachment[],
    liveState?: ActiveAsyncTaskState,
  ): Promise<TurnOutput> {
    const cfg = this.deps.getConfig()
    if (!cfg.enableAgentMode) {
      throw new CeteError('Agent mode is disabled in Cete plugin settings.', 'CETE_AGENT_UNAVAILABLE')
    }
    const record = route.meter?.()
    if (route.source !== 'dsh') {
      throw new CeteError(
        `Bot "${bot.name}" is in Agent mode, which requires a DSH model provider (source: "dsh").`,
        'CETE_AGENT_UNAVAILABLE',
      )
    }

    const agents = safeGetService<Agents>(this.deps.ctx, 'agents')
    if (!agents || typeof agents.create !== 'function') {
      throw new CeteError('DSH Agent runtime (ctx.agents) is unavailable in this profile.', 'CETE_AGENT_UNAVAILABLE')
    }

    const targetId = collabContext?.conversationId ?? bot.id
    const session = this.deps.store.getSession(targetId, collabContext?.sessionId)
    const workspace = resolveWorkingDirectory(this.deps.store, bot, collabContext?.room, session)
    // A room or a delegated turn cannot elevate an individual member's policy.
    const permission = bot.permissionPreset === 'read-only' || session.permission === 'read-only' ? 'read-only'
      : targetId === bot.id ? session.permission ?? bot.permissionPreset : bot.permissionPreset
    const desktop = safeGetService(this.deps.ctx, 'ceteDesktop') === true

    const journal = new ChangeJournal(this.deps.store, session, workspace.cwd, bot.id, desktop)
    let inheritedParent: SessionId | undefined = parentSessionId
    if (!inheritedParent && typeof agents.currentInitiator === 'function') {
      try {
        inheritedParent = agents.currentInitiator()?.id
      } catch {
        // Initiator registry may be outside an active driver chain
      }
    }

    const sessionId = `cete-${bot.id}-${randomUUID().slice(0, 8)}`
    let jobs: ShellJobTracker | undefined
    let handle: AgentHandle | undefined
    let writableRoots: WritableRootsRegistration | undefined
    let registerSystemPrompt: ((registration?: WritableRootsRegistration) => void) | undefined
    let streamedText = ''
    let streamedReasoning = ''
    let textStepBreak = false
    let stepStart = { text: 0, reasoning: 0 }
    // Full arguments of running calls. An approval must not hide the end of a command.
    const callArguments = this.deps.ctx.bindApprovals ? new Map<string, string>() : undefined
    const leaveApprovals = this.deps.approvals.enter(sessionId, {
      botId: bot.id, botName: bot.name, targetId,
      targetName: collabContext?.room?.name ?? collabContext?.conversationName ?? bot.name,
      ...(collabContext?.sessionId ? { sessionId: collabContext.sessionId } : {}),
      ...(collabContext?.parentTaskId ? { taskId: collabContext.parentTaskId } : {}),
      keepAlive: () => callbacks?.onWaiting?.(),
    })

    const onAbort = (): void => {
      try { handle?.agent.cancel({ kind: 'user' }) } catch {}
    }
    if (signal.aborted) {
      throw new CeteError('Agent turn cancelled before start.', 'CETE_ABORTED')
    }
    signal.addEventListener('abort', onAbort, { once: true })

    const messages = this.deps.ctx.messageFactory ?? nativeTurnMessages
    try {
      const preset = await this.deps.ctx.agentPresets?.resolveDefault()

      const nextDepth = delegationDepth ?? (inheritedParent ? 1 : undefined)
      type DmMeta = { targetId: string; targetName: string; reasoning?: string; steps?: ToolStep[] }
      const dmMetaByCallId = new Map<string, DmMeta>()
      const dmMetaQueue: DmMeta[] = []
      const invokedSkillIds = new Set<string>()
      const delegatedDm = collabContext && !collabContext.room && collabContext.conversationId !== bot.id
      if (!delegatedDm && !collabContext?.privateConsultation && !collabContext?.freshEvidence && !bot.deniedTools?.includes('cete_history')) {
        this.historyScopes.set(sessionId, { targetId: collabContext?.room?.id ?? bot.id, sessionId: collabContext?.sessionId })
      }
      handle = await agents.create({
        sessionId,
        meta: {
          cwd: workspace.cwd,
          ...(desktop ? {
            ceteWorkspace: desktopFolderGrants(this.deps.store, workspace, bot, collabContext?.room, liveState?.inspectOnly, session),
            cetePermission: liveState?.inspectOnly ? 'read-only' : permission,
          } : {}),
          origin: 'subagent' as const,
          ...(inheritedParent ? { parentSession: inheritedParent } : {}),
          ...(nextDepth !== undefined ? { delegationDepth: nextDepth } : {}),
          ...(preset ? { agentPreset: preset.id } : {}),
        },
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: messages.reasoningEffortId(route.reasoningEffort) } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        },
        signal,
        setup: async (agentCtx, agentScope) => {
          if (preset) await preset.mount(agentCtx)
          if (callArguments) this.deps.ctx.bindApprovals?.(agentCtx, this.deps.approvals, sessionId, signal, callArguments)
          const audit = liveState?.inspectOnly ? undefined : liveState?.audit
          if (audit?.commands.length) jobs = trackShellChecks(agentCtx, sessionId, audit)
          const allowed = liveState?.inspectOnly
            ? new Set(['read', 'glob', 'grep', 'list', 'cete_history', 'cete_task_status'])
            : undefined
          if (allowed) {
            // An allowlist also excludes shell, unknown plugins and indirect delegation.
            agentCtx.on('tools/execute', async (exec, next) => {
              if (!allowed.has(exec.name)) throw new CeteError('只读复核任务禁止执行此工具。', 'CETE_INVALID_ARGS')
              return next()
            })
          } else coordinateFileWrites(agentCtx, this.deps.store.dataDir, workspace.cwd, liveState?.assertWriteAllowed, {
            journal,
            allowedRoots: [workspace.cwd, ...workspace.extraCwds],
            enforceRoots: (!!session.project || workspace.extraCwds.length > 0) && permission !== 'danger-full-access',
          })
          // Cete's own tools are global; without this an Agent bot can cete_ask itself and deadlock/recurse.
          // Also enforce per-role deniedTools and QA hard read-only write-tool restrictions.
          const tools = agentCtx.get('tools') as {
            restrict?: (f: { deny: string[] }) => () => void
            register?: (tool: ToolDefinition) => () => void
            getAll?: () => readonly { name: string; description?: string }[]
            definitions?: () => readonly { name: string; description?: string }[]
          } | undefined
          this.deps.recordDiscoveredPresetTools(visibleTools(tools, agentScope))
          if (tools && typeof tools.restrict === 'function') {
            applyToolDenyList(tools, getDeniedAgentTools({ ...bot, permissionPreset: permission }))
          }
          const registerTool = typeof tools?.register === 'function'
            ? (tool: ToolDefinition) => tools.register!(this.deps.ctx.adaptTool?.(tool) ?? tool)
            : undefined

          // Mount scoped native memory & on-demand skill reader tools on every Agent session
          if (registerTool) {
            registerAgentExperienceTools({
              projectId: this.deps.store.projectFor(targetId, collabContext?.sessionId)?.id,
              tools: { register: registerTool },
              bot,
              room: collabContext?.room,
              deniedTools: new Set([...(bot.deniedTools ?? []),
                ...(collabContext?.atlasMode ? ['cete_memory_search', 'cete_memory_list'] : [])]),
              disableMemory: collabContext?.cleanContext || collabContext?.atlasMode === 'closed' ||
                collabContext?.atlasMode === 'unavailable',
              sessionId: collabContext?.sessionId,
              privateSession: cfg.memoryAtlas && !collabContext?.room ? collabContext?.sessionId ?? '' : undefined,
              currentRoom: () => this.deps.store.getBot(collabContext?.room?.id ?? ''),
              excludedMemoryKeys: collabContext?.excludedMemoryKeys,
              memoryService: this.deps.memory,
              memoryWritePolicy: cfg.memoryWritePolicy === 'auto' && (liveState || collabContext?.correction)
                ? 'suggest' : cfg.memoryWritePolicy,
              allSkills: this.deps.store.listSkills(),
              conversationId: collabContext?.conversationId ?? bot.id,
              decisionRefs: collabContext?.decisionRefs,
              onSkillInvoked: (skillId) => { invokedSkillIds.add(skillId) },
            })
          }

          // Mount butler-only workspace tools (skills catalog) directly on the Butler's agentCtx.
          if (bot.canManageBots && !bot.deniedTools?.includes('cete_skill_list') && registerTool) {
            try {
              registerTool(defineTool({
                name: 'cete_skill_list',
                description: 'List all shared skills in the Cete skill library so you can recommend or attach them to bots.',
                parameters: {},
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      summary: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { summary: string }
                    return [{ type: 'text', text: v.summary }]
                  },
                },
                execute: async () => {
                  const skills = this.deps.store.listSkills()
                  const summary = skills.length === 0
                    ? '当前技能库为空，用户可在「Cete 设置 → 技能中心」安装模板或自定义技能。'
                    : skills.map(s => `- ${s.name} (id: ${s.id})${s.description ? `: ${s.description}` : ''}`).join('\n')
                  return { summary }
                },
              }))
            } catch {}
          }

          // Mount a non-mutating, depth- and budget-bounded `cete_dm` tool for both Room and 1:1 DM Agent turns.
          let dmEnabled = false
          const toolsAvailable = collaborationToolAccess('agent', bot, collabContext, dmCallStack)
          const peerBots = toolsAvailable.peers
          if (collabContext && registerTool && toolsAvailable.consult) {
            try {
              registerTool(defineTool({
                ...consultationTool(peerBots),
                timeoutMs: 300_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      targetId: { type: 'string', required: true },
                      targetName: { type: 'string', required: true },
                      reply: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { targetName: string; reply: string }
                    return [{ type: 'text', text: `[私信回复 · ${v.targetName}]:\n${v.reply}` }]
                  },
                },
                execute: async (args, exec) => {
                  const dmOut = await this.deps.collaboration.executeTeammateDm(
                    bot,
                    String(args.bot || ''),
                    String(args.message || ''),
                    collabContext,
                    cfg,
                    exec.signal ?? signal,
                    dmCallStack,
                    sessionId,
                    (nextDepth ?? 0) + 1,
                  )
                  const meta: DmMeta = {
                    targetId: dmOut.targetId,
                    targetName: dmOut.targetName,
                    ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
                    ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
                  }
                  const execCallId = (exec as { callId?: string }).callId
                  if (typeof execCallId === 'string' && execCallId) dmMetaByCallId.set(execCallId, meta)
                  else dmMetaQueue.push(meta)
                  return { targetId: dmOut.targetId, targetName: dmOut.targetName, reply: dmOut.reply }
                },
              }))
              if (toolsAvailable.delegate) registerTool(defineTool({
                ...delegationTool,
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      taskId: { type: 'string', required: true },
                      ownerId: { type: 'string', required: true },
                      ownerName: { type: 'string', required: true },
                      status: { type: 'string', required: true },
                      timeoutSec: { type: 'number' },
                    },
                  },
                  render(_args, value) {
                    const v = value as { taskId: string; ownerName: string; status: string; timeoutSec?: number }
                    const statusHint = v.status === 'waiting' ? '（排队等待前置依赖完成后自动启动）' : ''
                    return [{ type: 'text', text: `已将后台异步任务 ${v.taskId} 派发给 @${v.ownerName}${statusHint}（无进展超时阈值 ${v.timeoutSec ?? 180}s，持续有进展不会被硬切）。完成后会自动回填群聊并推进后续依赖/唤醒协调者；请勿原地等待，直接结束本轮汇报即可。` }]
                  },
                },
                execute: async (args) => {
                  const task = this.deps.collaboration.executeDelegateAsync(
                    bot,
                    String(args.bot || ''),
                    String(args.objective || ''),
                    collabContext,
                    delegationOptions(args),
                  )
                  return {
                    taskId: task.id,
                    ownerId: task.ownerId,
                    ownerName: task.ownerName,
                    status: task.status,
                    ...(task.timeoutSec ? { timeoutSec: task.timeoutSec } : {}),
                  }
                },
              }))
              dmEnabled = true
            } catch {}
          }

          const askUser = liveState?.quiet ? undefined : liveState?.askUser
          if (askUser && registerTool && toolsAvailable.askUser) {
            registerTool(defineTool({
              ...askUserTool,
              timeoutMs: 10_000,
              output: {
                schema: { type: 'object', additionalProperties: false, properties: { paused: { type: 'boolean', required: true } } },
                render: () => [{ type: 'text', text: '等待用户答复。' }],
              },
              execute: async args => {
                signal.throwIfAborted()
                askUser(args)
                return { paused: true }
              },
            }))
          }
          if (collabContext && registerTool && ((dmEnabled && toolsAvailable.browseTaskStatus) || toolsAvailable.readAssignedTasks)) {
            registerTool(defineTool({
              ...taskStatusTool,
              timeoutMs: 10_000,
              output: {
                schema: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    summary: { type: 'string', required: true },
                  },
                },
                render(_args, value) {
                  const v = value as { summary: string }
                  return [{ type: 'text', text: v.summary }]
                },
              },
              execute: async (args) => ({
                summary: this.deps.collaboration.queryTaskStatusSummary(String(args.taskId || ''), collabContext, args.field, args.offset, args.query),
              }),
            }))
          }

          if (collabContext && registerTool && toolsAvailable.handoff) {
            try {
              registerTool(defineTool({
                ...handoffTool,
                timeoutMs: 10_000,
                output: {
                  schema: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                      targetId: { type: 'string', required: true },
                      targetName: { type: 'string', required: true },
                      reason: { type: 'string', required: true },
                    },
                  },
                  render(_args, value) {
                    const v = value as { targetName: string; reason: string }
                    return [{ type: 'text', text: `已安排 @${v.targetName} 在你之后公开发言（原因：${v.reason}）。请简洁结束本轮回复。` }]
                  },
                },
                execute: async (args) => this.deps.collaboration.executeRoomHandoff(
                  bot,
                  String(args.bot || ''),
                  String(args.reason || ''),
                  collabContext,
                ),
              }))
            } catch {}
          }

          const subagentHint = executionHint(process.platform)
          const dmHint = dmEnabled
            ? (collabContext!.room
                ? `\n\n[Private Room DM Tool]\nYou can privately consult or delegate to teammates in room "${collabContext!.room.name}" via the \`cete_dm\` tool without cluttering the room or mutating standalone histories (remaining room DM budget: ${collabContext!.dmBudget.remaining}). Available room teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`
                : `\n\n[Private Teammate DM Tool]\nYou can privately consult or delegate to workspace teammates via the \`cete_dm\` tool without mutating their standalone histories (remaining DM budget: ${collabContext!.dmBudget.remaining}). Available teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`)
            : ''
          const names = visibleTools(tools, agentScope).map(t => t.name)
          if (allowed) applyToolDenyList(tools, names.filter(name => !allowed.has(name)))
          const actualTools = new Set(names.filter(name => !allowed || allowed.has(name)))
          const capabilities = describeBotCapabilities(bot, actualTools)
          const toolHint = `\n\n[Current session tools] ${capabilities.summary}. Use the mounted tools as authoritative. History access is limited to this conversation. Distinguish shell launch errors from missing tools.`
          const sp = agentCtx.get('systemPrompt') as {
            section?: (def: { name: string; order: number; interpolate: boolean; text: string }) => () => void
          } | undefined
          registerSystemPrompt = (registration?: WritableRootsRegistration) => {
            const workspaceHint = desktop ? '' : buildWorkspaceHint(
              workspace.cwd,
              workspace.isRoomShared,
              workspace.extraCwds,
              permission,
              registration,
            )
            const fullSystem = `${effectiveSystem}${toolHint}${workspaceHint}${subagentHint}${dmHint}`.trim()
            if (fullSystem && sp && typeof sp.section === 'function') {
              sp.section({
                name: `cete:bot:${bot.id}`,
                order: 15,
                interpolate: false,
                text: fullSystem,
              })
            }
          }
        },
      })

      if (signal.aborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }

      const agent = handle.agent
      if (permission) applyAgentPermission(this.deps.ctx, agent.session, permission)
      if (!desktop && workspace.extraCwds.length > 0 && !liveState?.inspectOnly && permission !== 'read-only') {
        writableRoots = registerAdditionalWritableRoots(this.deps.ctx, agent.session, workspace.extraCwds)
      }
      registerSystemPrompt?.(writableRoots)
      const steps: ToolStep[] = []
      let lastAssistantText = ''
      let lastAssistantReasoning = ''
      let agentError: unknown = null
      let turnErrorMessage = ''
      let turnAborted = false
      let lastFinish: string | undefined
      const telemetry = new ReplyTelemetry()

      const agentBus = agent.ctx

      const offStream = agentBus.on?.('agent/assistant-stream', (rawPayload) => {
        // DSH emits a single `{ agent, frame }` payload (see dsh-agent runtime-types); dispatch is agent-scoped.
        const payload = rawPayload as { frame?: { type?: string; chunk?: { type?: string; text?: string; notice?: RetryNotice; reason?: { kind?: string } } } } | undefined
        const frame = payload?.frame
        if (frame?.type === 'start') {
          telemetry.start()
          textStepBreak = true
          stepStart = { text: streamedText.length, reasoning: streamedReasoning.length }
          return
        }
        if (frame?.type === 'chunk' && frame.chunk) {
          if (frame.chunk.type === 'finish') lastFinish = frame.chunk.reason?.kind
          if (frame.chunk.type === 'retry' && frame.chunk.notice) {
            const discarded = { text: streamedText.length - stepStart.text, reasoning: streamedReasoning.length - stepStart.reasoning }
            telemetry.start()
            textStepBreak = true
            streamedText = streamedText.slice(0, stepStart.text)
            streamedReasoning = streamedReasoning.slice(0, stepStart.reasoning)
            callbacks?.onRetry?.(frame.chunk.notice, discarded)
            return
          }
          if (frame.chunk.type === 'text-delta' && frame.chunk.text) {
            telemetry.delta()
            // Separate text produced by successive steps (e.g. before and after a tool call).
            const delta = streamedText && textStepBreak ? `\n\n${frame.chunk.text}` : frame.chunk.text
            textStepBreak = false
            streamedText += delta
            callbacks?.onTextDelta?.(delta)
          } else if (frame.chunk.type === 'reasoning-delta' && frame.chunk.text) {
            telemetry.delta()
            streamedReasoning += frame.chunk.text
            callbacks?.onReasoningDelta?.(frame.chunk.text)
          }
        }
      })

      const offAgentError = agentBus.on?.('agent/error', (rawPayload) => {
        const payload = rawPayload as { error?: unknown } | undefined
        if (payload?.error !== undefined) agentError = payload.error
      })

      const offSessionEvent = agentBus.on?.('session/event', (_session, rawEvent) => {
        const anyEv = rawEvent as { type?: string; data?: Record<string, unknown> } | undefined
        if (anyEv?.type === 'job/settled' && anyEv.data) {
          jobs?.settled(anyEv.data as unknown as JobSettledData)
          return
        }
        if (anyEv?.type === 'turn/end' && anyEv.data) {
          const reason = anyEv.data.reason as { kind?: string; error?: { message?: string } } | undefined
          if (reason?.kind === 'aborted') {
            turnAborted = true
          } else if (reason?.kind === 'max-tokens' && lastFinish !== 'stop') {
            // DSH also reports this when an earlier step hit the limit and a plugin continued.
            turnErrorMessage = '模型达到输出上限，回复不完整。'
          } else if (reason?.kind === 'error') {
            turnErrorMessage = reason.error?.message || 'Agent turn failed.'
          }
          return
        }
        if (anyEv?.type === 'tool/call' && anyEv.data) {
          const callId = String(anyEv.data.callId ?? '')
          const args = redactSecrets(typeof anyEv.data.arguments === 'string' ? anyEv.data.arguments : JSON.stringify(anyEv.data.arguments ?? {}))
          const step: ToolStep = {
            callId: callId || `call-${steps.length + 1}`,
            name: String(anyEv.data.name ?? 'tool'),
            argsPreview: clip(args, 1200),
            status: 'running',
            startedAtMs: Date.now(),
          }
          callArguments?.set(step.callId, args)
          steps.push(step)
          callbacks?.onToolCall?.({ ...step })
          return
        }
        if (anyEv?.type === 'tool/result' && anyEv.data) {
          const message = anyEv.data.message as { toolCallId?: string; isError?: boolean } | undefined
          const errDetail = anyEv.data.error as { name?: string; code?: string; reason?: string; message?: string } | undefined
          const callId = String(message?.toolCallId ?? '')
          const step = steps.find(st => st.callId === callId) ?? steps.findLast(st => st.status === 'running')
          if (step) {
            callArguments?.delete(step.callId)
            step.status = message?.isError || errDetail ? 'error' : 'done'
            if (step.status === 'error' && this.deps.approvals.wasDeclined(sessionId, step.callId)) step.declined = true
            const rawResult = toolResultText(message)
            const fallbackErr = errDetail
              ? [errDetail.code, errDetail.reason || errDetail.message].filter(Boolean).join(': ')
              : ''
            const result = rawResult || fallbackErr
            if (step.status === 'error') {
              step.permissionIssue = permissionIssue(step.name, fallbackErr + '\n' + rawResult)
            }
            step.resultPreview = clip(redactSecrets(result), step.name === 'cete_dm' ? 8000 : 400)
            if (step.name === 'cete_dm' && step.status !== 'error') {
              let dmMeta: DmMeta | undefined
              if (callId && dmMetaByCallId.has(callId)) {
                dmMeta = dmMetaByCallId.get(callId)
                dmMetaByCallId.delete(callId)
              } else {
                dmMeta = dmMetaQueue.shift()
              }
              if (dmMeta) {
                step.dmTargetId = dmMeta.targetId
                step.dmTargetName = dmMeta.targetName
                if (dmMeta.reasoning) step.subReasoning = clip(dmMeta.reasoning, 4000)
                if (dmMeta.steps && dmMeta.steps.length > 0) step.subSteps = dmMeta.steps
              }
            }
            step.endedAtMs = Date.now()
            callbacks?.onToolResult?.({ ...step }, errDetail?.code)
          }
          return
        }
        const ev = rawEvent as {
          type?: string
          data?: {
            message?: { content?: ContentBlock[] }
            usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }
          }
        } | undefined
        if (ev?.type !== 'assistant/message') return
        record?.(ev.data?.usage)
        const blocks = ev.data?.message?.content ?? []
        telemetry.finish(ev.data?.usage, blocks.some(b => b.type === 'tool-call'))
        const textParts = blocks
          .filter((b): b is { type: 'text'; text: string } => b.type === 'text' && Boolean(b.text))
          .map(b => b.text)
        const reasoningParts = blocks
          .filter((b): b is { type: 'reasoning'; text: string } => b.type === 'reasoning' && Boolean(b.text))
          .map(b => b.text)
        if (textParts.length > 0) lastAssistantText = textParts.join('\n')
        if (reasoningParts.length > 0) lastAssistantReasoning = reasoningParts.join('\n')
      })

      try {
        const imageBlocks = await this.deps.images.resolve(images)
        agent.followup(messages.createUserMessage({
          content: [{ type: 'text', text: promptText }, ...imageBlocks],
          source: { kind: 'user' },
        }))
        if (liveState) {
          liveState.followup = text => agent.followup(messages.createUserMessage({
            content: [{ type: 'text', text }],
            source: { kind: 'user' },
          }))
          this.deps.forwardGuidance(liveState)
        }
        await agent.whenIdle()
        // Once idle, leave new guidance queued for the next turn while jobs settle.
        if (liveState) liveState.followup = undefined
        if (!turnAborted && !agentError && !turnErrorMessage) await jobs?.finish(signal)
      } finally {
        if (liveState) liveState.followup = undefined
        try { offStream?.() } catch {}
        try { offAgentError?.() } catch {}
        try { offSessionEvent?.() } catch {}
      }

      if (signal.aborted || turnAborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }
      if (turnErrorMessage || agentError) {
        throw new CeteError(turnErrorMessage || errorMessage(agentError), 'CETE_RUN_FAILED')
      }

      const finalReasoning = (lastAssistantReasoning || streamedReasoning).trim()
      const text = lastAssistantText || streamedText
      const usage = telemetry.result(route.contextWindow)
      return {
        // Private consultations and inbox-only tasks have no public receipt to own the versions.
        changes: callbacks?.onChanges || collabContext?.publishChanges ? journal.save() : undefined,
        text: text.trim() ? text : '(Agent completed without text output.)',
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        ...(invokedSkillIds.size > 0 ? { invokedSkillIds: [...invokedSkillIds] } : {}),
        ...(usage ? { usage } : {}),
        modelUsed: `${route.provider}/${route.model}`,
      }
    } catch (error) {
      if (callbacks?.onChanges) {
        const captured = journal.save()
        if (captured) callbacks.onChanges(captured)
      }
      throw error
    } finally {
      this.historyScopes.delete(sessionId)
      leaveApprovals()
      signal.removeEventListener('abort', onAbort)
      try { writableRoots?.dispose() } catch {}
      if (handle) {
        try { await handle.dispose() } catch {}
      }
    }
  }
}
