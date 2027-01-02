import { ReplyTelemetry, type ProviderUsage } from './telemetry.ts'
import { ChangeJournal } from '../execution/changes.ts'
import { coordinateFileWrites } from '../execution/file-writes.ts'
import { readPlan, TODO_TOOL } from '@cete/contracts/plan.ts'
import { checklistPrompt, inspectTools, planPrompt, planTools } from './plan.ts'
import type { LocalTurn } from '../runtime/agent.ts'
import { StepLog, type ToolProgress } from './steps.ts'
import { executionHint, trackShellChecks } from './shell.ts'
import { describeBotCapabilities } from '../collaboration/router.ts'
import { randomUUID } from 'node:crypto'
import { defineTool, type ToolDefinition } from '../tools/index.ts'
import { dmReply } from '@cete/contracts/tools.ts'
import type { BotRecord, PublicAttachment, RetryNotice, ToolStep } from '@cete/contracts/types.ts'
import { registerAgentExperienceTools } from '../agent-tools.ts'
import { askUserTool, assignedReceipt, consultationTool, delegationTool, handoffReceipt, handoffTool, taskStatusTool } from '../collaboration/tool-schemas.ts'
import type { ApprovalDesk } from '../approvals.ts'
import { collaborationToolAccess, delegationOptions, type CollaborationTurnTools } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { folderGrants, resolveWorkingDirectory } from '../context/workspace.ts'
import { CeteError } from '../errors.ts'
import { codaEnabled } from '../memory/coda/request.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import type { ResolvedRoute } from '../model-routing.ts'
import { safeGetService, type Context, type ToolInfo } from '../services.ts'
import type { CeteStore } from '../store.ts'
import type { ActiveAsyncTaskState, CollaborationContext } from '../tasks/executor.ts'
import { clip } from '../text.ts'
import { getDeniedAgentTools } from './agent-tool-policy.ts'
import type { TurnImages } from './images.ts'
import type { AgentHandle, Agents, ContentBlock } from './protocol.ts'
import type { TurnOutput, TurnStreamCallbacks } from './types.ts'

interface AgentTurnDependencies {
  ctx: Context
  approvals: ApprovalDesk
  store: CeteStore
  memory: CeteMemoryService
  images: TurnImages
  collaboration: CollaborationTurnTools
  getConfig: () => ResolvedCeteConfig
  forwardGuidance: (live: ActiveAsyncTaskState) => void
}

export class AgentTurnRunner {
  private readonly historyScopes = new Map<string, { targetId: string; sessionId?: string }>()

  /** The one conversation a running agent may read back. */
  historyScope(sessionId: string) {
    return this.historyScopes.get(sessionId)
  }

  private readonly deps: AgentTurnDependencies

  constructor(deps: AgentTurnDependencies) {
    this.deps = deps
  }

  async run(
    bot: BotRecord,
    route: ResolvedRoute,
    effectiveSystem: string,
    promptText: string,
    signal: AbortSignal,
    callbacks?: TurnStreamCallbacks,
    dmCallStack: string[] = [bot.id],
    collabContext?: CollaborationContext,
    images?: PublicAttachment[],
    liveState?: ActiveAsyncTaskState,
  ): Promise<TurnOutput> {
    const cfg = this.deps.getConfig()
    if (!cfg.enableAgentMode) {
      throw new CeteError('已在设置中关闭智能体使用工具。', 'CETE_AGENT_UNAVAILABLE')
    }
    const record = route.meter?.()
    if (route.source !== 'dsh') {
      throw new CeteError(
        `「${bot.name}」使用单独的模型接口，不能使用工具。`,
        'CETE_AGENT_UNAVAILABLE',
      )
    }

    const agents = safeGetService<Agents>(this.deps.ctx, 'agents')
    if (!agents || typeof agents.create !== 'function') {
      throw new CeteError('Agent runtime is unavailable.', 'CETE_AGENT_UNAVAILABLE')
    }

    const targetId = collabContext?.conversationId ?? bot.id
    const session = this.deps.store.getSession(targetId, collabContext?.sessionId)
    const workspace = resolveWorkingDirectory(this.deps.store, bot, collabContext?.room, session)
    const planning = session.planMode === true
    const grants = folderGrants(this.deps.store, workspace, bot, collabContext?.room, liveState?.inspectOnly, session)
    const { permission } = grants
    let updateFolders: ReturnType<typeof coordinateFileWrites> | undefined
    const refreshAccess = () => {
      const latest = this.deps.store.getSession(targetId, session.id)
      // Only follow explicit folder edits within the same project and mode.
      if (latest.archivedAtMs !== undefined || latest.planMode !== session.planMode ||
          latest.project?.cwd !== session.project?.cwd) return
      const folders = resolveWorkingDirectory(this.deps.store, bot, collabContext?.room, latest)
      const next = folderGrants(this.deps.store, folders, bot, collabContext?.room, liveState?.inspectOnly, latest)
      if (!next.current()) return
      updateFolders?.(next)
      return next
    }

    const journal = new ChangeJournal(this.deps.store, session, bot.id)
    const sessionId = `cete-${bot.id}-${randomUUID().slice(0, 8)}`
    let handle: AgentHandle | undefined
    let streamedText = ''
    let streamedReasoning = ''
    let textStepBreak = false
    let stepStart = { text: 0, reasoning: 0 }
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

    try {
      type DmMeta = { targetId: string; targetName: string; reasoning?: string; steps?: ToolStep[] }
      const dmMetaByCallId = new Map<string, DmMeta>()
      const invokedSkillIds = new Set<string>()
      const delegatedDm = collabContext && !collabContext.room && collabContext.conversationId !== bot.id
      if (!delegatedDm && !collabContext?.codaMode && !collabContext?.privateConsultation && !collabContext?.freshEvidence && !bot.deniedTools?.includes('cete_history')) {
        this.historyScopes.set(sessionId, { targetId: collabContext?.room?.id ?? bot.id, sessionId: collabContext?.sessionId })
      }
      handle = await agents.create({
        sessionId,
        meta: {
          cwd: workspace.cwd,
          ceteWorkspace: grants,
          cetePermission: permission,
          refreshAccess,
          ceteTurn: {
            targetId, botId: bot.id, contextWindow: route.contextWindow, compactAt: route.compactAt,
            ...(collabContext?.sessionId ? { sessionId: collabContext.sessionId } : {}),
            // Only a one-to-one chat can be picked up again when a background command ends.
            resumable: targetId === bot.id && !liveState && dmCallStack.length === 1,
          } satisfies LocalTurn,
        },
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
          ...(route.fast ? { fast: true } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        },
        signal,
        setup: async agentCtx => {
          const audit = liveState?.inspectOnly ? undefined : liveState?.audit
          if (audit?.commands.length) trackShellChecks(agentCtx, audit)
          const allowed = liveState?.inspectOnly ? inspectTools : planning ? planTools : undefined
          if (allowed) {
            // An allowlist also excludes shell, extensions and indirect delegation.
            agentCtx.on('tools/execute', async (exec, next) => {
              if (!allowed.has(exec.name)) throw new CeteError(liveState?.inspectOnly ? '只读复核任务禁止执行此工具。' : '计划模式下不能使用这个工具。', 'CETE_INVALID_ARGS')
              return next()
            })
          } else updateFolders = coordinateFileWrites(agentCtx, this.deps.store.dataDir, workspace.cwd, liveState?.assertWriteAllowed, {
            journal, writeCwds: grants.writeCwds,
            allowedRoots: [workspace.cwd, ...workspace.extraCwds],
          })
          const tools = agentCtx.get('tools') as {
            restrict?: (f: { deny: string[] }) => () => void
            register?: (tool: ToolDefinition) => () => void
            getAll?: () => readonly ToolInfo[]
          } | undefined
          // Live registries check the current write policy at dispatch. Explicit denials remain fixed.
          const preset = agentCtx.get('liveAccess') ? undefined : permission
          const deny = getDeniedAgentTools({ ...bot, permissionPreset: preset }, collabContext?.noShell)
          if (collabContext?.directAssignment) deny.push('subagent')
          tools?.restrict?.({ deny })
          const registerTool = tools?.register

          // Mount scoped native memory & on-demand skill reader tools on every Agent session
          if (registerTool) {
            registerAgentExperienceTools({
              projectId: this.deps.store.projectFor(targetId, collabContext?.sessionId)?.id,
              tools: { register: registerTool },
              bot,
              room: collabContext?.room,
              deniedTools: new Set([...(bot.deniedTools ?? []),
                ...(collabContext?.codaMode ? ['cete_memory_search', 'cete_memory_list'] : [])]),
              disableMemory: collabContext?.cleanContext || collabContext?.codaMode === 'closed' ||
                collabContext?.codaMode === 'unavailable',
              sessionId: collabContext?.sessionId,
              privateSession: codaEnabled() && !collabContext?.room ? collabContext?.sessionId ?? '' : undefined,
              currentRoom: () => this.deps.store.getBot(collabContext?.room?.id ?? ''),
              excludedMemoryKeys: collabContext?.excludedMemoryKeys,
              memoryService: this.deps.memory,
              memoryWritePolicy: cfg.memoryWritePolicy,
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
                    ? 'The skill library is empty. The user can add skills under Plugins → Skills.'
                    : skills.map(s => `- ${s.name} (id: ${s.id})${s.description ? `: ${s.description}` : ''}`).join('\n')
                  return { summary }
                },
              }))
            } catch {}
          }

          // Mount a non-mutating, depth- and budget-bounded `cete_dm` tool for both Room and 1:1 DM Agent turns.
          let dmEnabled = false
          let removeStatus: (() => void) | undefined
          const toolsAvailable = collaborationToolAccess('agent', bot, collabContext, dmCallStack)
          const peerBots = toolsAvailable.peers
          if (collabContext && registerTool && toolsAvailable.consult) {
            try {
              const removeConsultation = registerTool(defineTool({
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
                    const end = collabContext.dmBudget.remaining <= 0 ? '\nNo more consultations are available this run. Finish with the evidence you have.' : ''
                    return [{ type: 'text', text: dmReply(v.targetName, v.reply) + end }]
                  },
                },
                execute: async (args, exec) => {
                  const dmOut = await this.deps.collaboration.executeTeammateDm(
                    bot,
                    String(args.bot || ''),
                    String(args.message || ''),
                    collabContext,
                    cfg,
                    exec.signal,
                    dmCallStack,
                  ).finally(() => {
                    // Each model step takes a fresh tool snapshot.
                    if (collabContext.dmBudget.remaining <= 0) removeConsultation()
                  })
                  const meta: DmMeta = {
                    targetId: dmOut.targetId,
                    targetName: dmOut.targetName,
                    ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
                    ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
                  }
                  dmMetaByCallId.set(exec.callId, meta)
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
                      reviewer: { type: 'string' },
                      status: { type: 'string', required: true },
                      timeoutSec: { type: 'number' },
                    },
                  },
                  render(_args, value) {
                    const v = value as { taskId: string; ownerName: string; status: string; timeoutSec?: number; reviewer?: string }
                    return [{ type: 'text', text: assignedReceipt(v.taskId, v.ownerName, v.timeoutSec, v.status === 'waiting', v.reviewer) }]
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
                  refreshStatus()
                  return {
                    taskId: task.id,
                    ownerId: task.ownerId,
                    ownerName: task.ownerName,
                    ...(task.acceptance?.reviewer && { reviewer: task.acceptance.reviewer.name }),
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
                render: () => [{ type: 'text', text: 'Waiting for the user to answer.' }],
              },
              execute: async args => {
                signal.throwIfAborted()
                askUser(args)
                return { paused: true }
              },
            }))
          }
          // A silent dispatch can make status useful mid-turn. Automatic
          // reporting retires polling. Assigned inputs remain readable.
          const refreshStatus = () => {
            if (!collabContext || !registerTool) return
            const browse = dmEnabled && toolsAvailable.browseTaskStatus && !collabContext.skipStatusPolling
            if (!toolsAvailable.readAssignedTasks && !(browse && this.deps.collaboration.hasTaskHistory(collabContext))) {
              removeStatus?.()
              removeStatus = undefined
              return
            }
            if (removeStatus) return
            removeStatus = registerTool(defineTool({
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

          refreshStatus()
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
                    return [{ type: 'text', text: handoffReceipt(v.targetName, v.reason) }]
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

          const nativeTools = this.deps.ctx.supportsCeteTools?.(route.provider) !== false
          const subagentHint = executionHint(process.platform, !nativeTools || !!allowed || collabContext?.directAssignment) + (planning ? planPrompt : '')
          const dmHint = dmEnabled && nativeTools && !allowed
            ? (collabContext!.room
                ? `\n\n[Private Room DM Tool]\nUse cete_dm for short private questions. Remaining room DM budget: ${collabContext!.dmBudget.remaining}.`
                : `\n\n[Private Teammate DM Tool]\nYou can privately consult or delegate to workspace teammates via the \`cete_dm\` tool without mutating their standalone histories (remaining DM budget: ${collabContext!.dmBudget.remaining}). Available teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`)
            : ''
          const names = (tools?.getAll?.() ?? []).map(t => t.name)
          if (allowed) tools?.restrict?.({ deny: names.filter(name => !allowed.has(name)) })
          const actualTools = new Set(names.filter(name => !allowed || allowed.has(name)))
          const capabilities = describeBotCapabilities({ ...bot, permissionPreset: permission, externalTools: !nativeTools }, actualTools)
          const checklistHint = actualTools.has(TODO_TOOL) ? checklistPrompt : ''
          const toolHint = `\n\n[Current session tools] ${capabilities.summary}. Use the mounted tools as authoritative. History access is limited to this conversation. Distinguish shell launch errors from missing tools.`
          const sp = agentCtx.get('systemPrompt') as {
            section(def: { text: string }): () => void
          } | undefined
          sp?.section({ text: `${effectiveSystem}${toolHint}${subagentHint}${checklistHint}${dmHint}`.trim() })
        },
      })

      if (signal.aborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }

      const agent = handle.agent
      const log = new StepLog()
      const { steps } = log
      let lastAssistantText = ''
      let lastAssistantReasoning = ''
      const telemetry = new ReplyTelemetry()

      const agentBus = agent.ctx

      const offStream = agentBus.on?.('agent/assistant-stream', (rawPayload) => {
        const payload = rawPayload as { frame?: { type?: string; chunk?: { type?: string; text?: string; notice?: RetryNotice } } } | undefined
        const frame = payload?.frame
        if (frame?.type === 'start') {
          telemetry.start()
          textStepBreak = true
          stepStart = { text: streamedText.length, reasoning: streamedReasoning.length }
          return
        }
        if (frame?.type === 'chunk' && frame.chunk) {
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

      const offSessionEvent = agentBus.on?.('session/event', (_session, rawEvent) => {
        const anyEv = rawEvent as { type?: string; data?: Record<string, unknown> } | undefined
        if (anyEv?.type === 'turn/waiting') {
          callbacks?.onWaiting?.()
          return
        }
        if (anyEv?.type === 'turn/usage') {
          // Model requests outside the reply itself, such as a subagent. They cost the same.
          record?.(anyEv.data?.usage as ProviderUsage | undefined)
          return
        }
        if (anyEv?.type === 'tool/progress' && anyEv.data) {
          const step = log.progress(anyEv.data as unknown as ToolProgress)
          if (step) callbacks?.onToolProgress?.({ ...step })
          return
        }
        if (anyEv?.type === 'tool/call' && anyEv.data) {
          callbacks?.onToolCall?.({ ...log.call(anyEv.data) })
          return
        }
        if (anyEv?.type === 'tool/result' && anyEv.data) {
          const step = log.result(anyEv.data, id => this.deps.approvals.wasDeclined(sessionId, id))
          if (step) {
            const { callId } = step
            if (step.name === 'cete_dm' && step.status !== 'error') {
              const dmMeta = dmMetaByCallId.get(callId)
              dmMetaByCallId.delete(callId)
              if (dmMeta) {
                step.dmTargetId = dmMeta.targetId
                step.dmTargetName = dmMeta.targetName
                if (dmMeta.reasoning) step.subReasoning = clip(dmMeta.reasoning, 4000)
                if (dmMeta.steps && dmMeta.steps.length > 0) step.subSteps = dmMeta.steps
              }
            }
            callbacks?.onToolResult?.({ ...step })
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
        const imageBlocks = this.deps.images.read(images)
        agent.followup({ role: 'user', content: [{ type: 'text', text: promptText }, ...imageBlocks] })
        if (liveState) {
          liveState.followup = text => agent.followup({ role: 'user', content: [{ type: 'text', text }] })
          this.deps.forwardGuidance(liveState)
        }
        await agent.whenIdle()
      } finally {
        if (liveState) liveState.followup = undefined
        try { offStream?.() } catch {}
        try { offSessionEvent?.() } catch {}
      }

      if (signal.aborted) throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')

      const finalReasoning = (lastAssistantReasoning || streamedReasoning).trim()
      const text = lastAssistantText || streamedText
      const usage = telemetry.result(route.contextWindow)
      return {
        // Private consultations and inbox-only tasks have no public receipt to own the versions.
        changes: callbacks?.onChanges || collabContext?.publishChanges ? journal.save() : undefined,
        text: !liveState && !text.trim() ? '(Agent completed without text output.)' : text,
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        ...(planning && readPlan(text) ? { plan: true as const } : {}),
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
      if (handle) {
        try { await handle.dispose() } catch {}
      }
    }
  }
}
