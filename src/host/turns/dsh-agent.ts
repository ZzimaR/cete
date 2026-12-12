import { describeBotCapabilities } from '../collaboration/router.ts'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage, ReasoningEffortId, type ContentBlock } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { BotRecord, PublicAttachment, ToolStep } from '../../shared/types.ts'
import { registerAgentExperienceTools } from '../agent-tools.ts'
import {
  CETE_DELEGATE_ASYNC_TOOL_SCHEMA, CETE_HANDOFF_TOOL_SCHEMA, CETE_TASK_STATUS_TOOL_SCHEMA,
} from '../collaboration/tool-schemas.ts'
import { MAX_DM_DEPTH, type CollaborationTurnTools } from '../collaboration/turn-tools.ts'
import type { ResolvedCeteConfig } from '../config.ts'
import { buildWorkspaceHint, resolveWorkingDirectory } from '../context/workspace.ts'
import { CeteError, errorMessage } from '../errors.ts'
import type { CeteMemoryService } from '../memory/service.ts'
import type { ResolvedRoute } from '../model-routing.ts'
import { safeGetService } from '../services.ts'
import type { CeteStore } from '../store.ts'
import type { ActiveAsyncTaskState, CollaborationContext } from '../tasks/executor.ts'
import { clip } from '../text.ts'
import { applyToolDenyList, getDeniedAgentTools } from './agent-tool-policy.ts'
import type { DshTurnImages } from './dsh-images.ts'
import type { TurnOutput, TurnStreamCallbacks } from './types.ts'

interface DshAgentDependencies {
  ctx: Context
  store: CeteStore
  memory: CeteMemoryService
  images: DshTurnImages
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

export class DshAgentRunner {
  private readonly historyScopes = new Map<string, string>()

  canReadHistory(sessionId: string, targetId: string) {
    return !sessionId.startsWith('cete-') || this.historyScopes.get(sessionId) === targetId
  }


  constructor(private readonly deps: DshAgentDependencies) {}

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
    if (route.source !== 'dsh') {
      throw new CeteError(
        `Bot "${bot.name}" is in Agent mode, which requires a DSH model provider (source: "dsh").`,
        'CETE_AGENT_UNAVAILABLE',
      )
    }

    const agents = safeGetService<{
      create?: (opts: Record<string, unknown>) => Promise<AgentHandle>
      currentInitiator?: () => { id?: SessionId } | undefined
    }>(this.deps.ctx, 'agents')
    if (!agents || typeof agents.create !== 'function') {
      throw new CeteError('DSH Agent runtime (ctx.agents) is unavailable in this profile.', 'CETE_AGENT_UNAVAILABLE')
    }

    const workspace = resolveWorkingDirectory(this.deps.store, bot, collabContext?.room)

    let inheritedParent: SessionId | undefined = parentSessionId
    if (!inheritedParent && typeof agents.currentInitiator === 'function') {
      try {
        inheritedParent = agents.currentInitiator()?.id
      } catch {
        // Initiator registry may be outside an active driver chain
      }
    }

    const sessionId = `cete-${bot.id}-${randomUUID().slice(0, 8)}` as SessionId
    let handle: AgentHandle | undefined
    let streamedText = ''
    let streamedReasoning = ''
    let textStepBreak = false

    const onAbort = (): void => {
      try { handle?.agent.cancel({ kind: 'user' }) } catch {}
    }
    if (signal.aborted) {
      throw new CeteError('Agent turn cancelled before start.', 'CETE_ABORTED')
    }
    signal.addEventListener('abort', onAbort, { once: true })

    try {
      // DSH's file/shell tools live in agent presets.
      const presets = safeGetService<{
        resolve?: (id?: string) => Promise<{ id: string; broken?: unknown }>
        mount?: (ctx: Context, id?: string) => Promise<unknown>
      }>(this.deps.ctx, 'agentPresets')
      let agentPreset: string | undefined
      if (presets && typeof presets.resolve === 'function' && typeof presets.mount === 'function') {
        try {
          const resolved = await presets.resolve()
          if (resolved.broken === undefined) agentPreset = resolved.id
        } catch {}
      }

      const nextDepth = delegationDepth ?? (inheritedParent ? 1 : undefined)
      const dmMetaQueue: Array<{ targetId: string; targetName: string; reasoning?: string; steps?: ToolStep[] }> = []
      const invokedSkillIds = new Set<string>()
      if (!collabContext?.privateConsultation && !bot.deniedTools?.includes('cete_history')) {
        this.historyScopes.set(sessionId, collabContext?.room?.id ?? bot.id)
      }
      handle = await agents.create({
        sessionId,
        meta: {
          cwd: workspace.cwd,
          origin: 'subagent' as const,
          ...(inheritedParent ? { parentSession: inheritedParent } : {}),
          ...(nextDepth !== undefined ? { delegationDepth: nextDepth } : {}),
          ...(agentPreset ? { agentPreset } : {}),
        },
        agentOptions: {
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort ? { reasoningEffort: ReasoningEffortId(route.reasoningEffort) } : {}),
          ...(route.temperature !== undefined ? { temperature: route.temperature } : {}),
          ...(route.maxTokens !== undefined ? { maxTokens: route.maxTokens } : {}),
        },
        signal,
        setup: async (agentCtx: Context) => {
          if (agentPreset && presets?.mount) await presets.mount(agentCtx, agentPreset)
          // Cete's own tools are global; without this an Agent bot can cete_ask itself and deadlock/recurse.
          // Also enforce per-role deniedTools and QA hard read-only write-tool restrictions.
          const tools = agentCtx.get('tools') as {
            restrict?: (f: { deny: string[] }) => () => void
            register?: (tool: unknown) => () => void
            definitions?: () => readonly { name: string; description?: string }[]
          } | undefined
          this.deps.recordDiscoveredPresetTools(tools?.definitions?.())
          if (tools && typeof tools.restrict === 'function') {
            applyToolDenyList(tools, getDeniedAgentTools(bot))
          }

          // Mount scoped native memory & on-demand skill reader tools on every Agent session
          if (tools && typeof tools.register === 'function') {
            registerAgentExperienceTools({
              tools: { register: tools.register.bind(tools) },
              bot,
              room: collabContext?.room,
              deniedTools: new Set(bot.deniedTools ?? []),
              memoryService: this.deps.memory,
              memoryWritePolicy: cfg.memoryWritePolicy,
              allSkills: this.deps.store.listSkills(),
              conversationId: collabContext?.room?.id ?? bot.id,
              onSkillInvoked: (skillId) => { invokedSkillIds.add(skillId) },
            })
          }

          // Mount butler-only workspace tools (skills catalog) directly on the Butler's agentCtx.
          if (bot.canManageBots && tools && typeof tools.register === 'function') {
            try {
              tools.register(defineTool({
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
          const peerBots = collabContext
            ? collabContext.peers.filter(b => b.kind === 'bot' && b.id !== bot.id && !dmCallStack.includes(b.id))
            : []
          if (
            collabContext
            && tools
            && typeof tools.register === 'function'
            && dmCallStack.length < MAX_DM_DEPTH
            && collabContext.dmBudget.remaining > 0
            && !(bot.deniedTools ?? []).includes('cete_dm')
            && peerBots.length > 0
          ) {
            try {
              tools.register(defineTool({
                name: 'cete_dm',
                description: collabContext.room
                  ? 'Send an ephemeral private direct message (DM) to another teammate Bot in the current team room and receive their reply without polluting standalone histories.'
                  : 'Send an ephemeral private direct message (DM) to another teammate Bot in this workspace and receive their reply without polluting standalone histories.',
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target teammate Bot name or ID (cannot be yourself or a room).' },
                  message: { type: 'string', required: true, description: 'Private message or question to send to the teammate.' },
                },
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
                  dmMetaQueue.push({
                    targetId: dmOut.targetId,
                    targetName: dmOut.targetName,
                    ...(dmOut.reasoning ? { reasoning: dmOut.reasoning } : {}),
                    ...(dmOut.steps && dmOut.steps.length > 0 ? { steps: dmOut.steps } : {}),
                  })
                  return { targetId: dmOut.targetId, targetName: dmOut.targetName, reply: dmOut.reply }
                },
              }))
              if (!collabContext.reviewOnly && !collabContext.privateConsultation && !bot.deniedTools?.includes('cete_delegate_async')) tools.register(defineTool({
                name: 'cete_delegate_async',
                description: CETE_DELEGATE_ASYNC_TOOL_SCHEMA.description,
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target teammate Bot name or ID.' },
                  objective: { type: 'string', required: true, description: 'Clear, self-contained task objective, artifact paths, and deliverable expectations.' },
                  dependsOnTaskIds: { type: 'array', items: { type: 'string' }, description: 'Optional upstream Cete taskIds that must finish before this task starts automatically.' },
                  autoNotifyMe: { type: 'boolean', description: 'When true (default in rooms), automatically wake you once this task and sibling tasks settle.' },
                },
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
                    {
                      dependsOnTaskIds: Array.isArray(args.dependsOnTaskIds) ? args.dependsOnTaskIds.map(String) : undefined,
                      autoNotifyMe: typeof args.autoNotifyMe === 'boolean' ? args.autoNotifyMe : undefined,
                    },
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
              if (!bot.deniedTools?.includes('cete_task_status')) tools.register(defineTool({
                name: 'cete_task_status',
                description: CETE_TASK_STATUS_TOOL_SCHEMA.description,
                parameters: {
                  taskId: { type: 'string', description: 'Optional specific task ID to inspect.' },
                },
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
                  summary: this.deps.collaboration.queryTaskStatusSummary(String(args.taskId || ''), collabContext),
                }),
              }))
              dmEnabled = true
            } catch {}
          }

          if (
            collabContext?.room
            && collabContext.allowHandoff
            && tools
            && typeof tools.register === 'function'
            && peerBots.length > 0
          ) {
            try {
              tools.register(defineTool({
                name: 'cete_handoff',
                description: CETE_HANDOFF_TOOL_SCHEMA.description,
                parameters: {
                  bot: { type: 'string', required: true, description: 'Target room teammate Bot name or ID to take the next public turn.' },
                  reason: { type: 'string', required: true, description: 'Brief context or instruction for what the teammate should address publicly.' },
                },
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

          const workspaceHint = buildWorkspaceHint(workspace.cwd, workspace.isRoomShared)
          const subagentHint = '\n\n[Execution & Runtime Hygiene]\n- Use Cete tools (`cete_handoff`, `cete_delegate_async`, `cete_dm`, `cete_task_status`) for teammate collaboration; NEVER wait on a Cete `task-*` ID with DSH `wait_agent`.\n- If shell startup fails with SetNamedSecurityInfoW/Win32 5, report that workspace permission setup prevented launch. Do not retry the same command, change ACLs or claim a test result. For spawn EPERM distinguish child process failure from a test assertion.\n- If an external CLI install, browser download, or cache write fails with EPERM/permission errors or stalls >30s, stop retrying the installer immediately and fall back to already-installed local runtimes/browsers or report the exact environment blocker.\n- When starting temporary HTTP/test servers via shell, bind their lifecycle to the command (e.g. `trap \'kill $PID\' EXIT` or `try/finally` close) so no orphan server processes remain.'
          const dmHint = dmEnabled
            ? (collabContext!.room
                ? `\n\n[Private Room DM Tool]\nYou can privately consult or delegate to teammates in room "${collabContext!.room.name}" via the \`cete_dm\` tool without cluttering the room or mutating standalone histories (remaining room DM budget: ${collabContext!.dmBudget.remaining}). Available room teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`
                : `\n\n[Private Teammate DM Tool]\nYou can privately consult or delegate to workspace teammates via the \`cete_dm\` tool without mutating their standalone histories (remaining DM budget: ${collabContext!.dmBudget.remaining}). Available teammates for DM: ${peerBots.map(p => `${p.name}${p.description ? ` (${p.description})` : ''}`).join('; ')}.`)
            : ''
          const actualTools = new Set(tools?.definitions?.().map(t => t.name) ?? [])
          const capabilities = describeBotCapabilities(bot, actualTools)
          const toolHint = `\n\n[Current session tools] ${capabilities.summary}. Use the mounted tools as authoritative. History access is limited to this conversation. Distinguish shell launch errors from missing tools.`
          const fullSystem = `${effectiveSystem}${toolHint}${workspaceHint}${subagentHint}${dmHint}`.trim()
          const sp = agentCtx.get('systemPrompt') as {
            section?: (def: { name: string; order: number; interpolate: boolean; text: string }) => () => void
          } | undefined
          if (fullSystem && sp && typeof sp.section === 'function') {
            sp.section({
              name: `cete:bot:${bot.id}`,
              order: 15,
              interpolate: false,
              text: fullSystem,
            })
          }
        },
      })

      if (signal.aborted) {
        throw new CeteError('Agent turn cancelled.', 'CETE_ABORTED')
      }

      const agent = handle.agent
      const steps: ToolStep[] = []
      let lastAssistantText = ''
      let lastAssistantReasoning = ''
      let agentError: unknown = null
      let turnErrorMessage = ''
      let turnAborted = false
      let totalInputTokens = 0
      let totalOutputTokens = 0
      let hasUsage = false

      const agentBus = agent.ctx as unknown as {
        on?: (event: string, listener: (...args: unknown[]) => void) => () => void
      }

      const offStream = agentBus.on?.('agent/assistant-stream', (rawPayload) => {
        // DSH emits a single `{ agent, frame }` payload (see dsh-agent runtime-types); dispatch is agent-scoped.
        const payload = rawPayload as { frame?: { type?: string; chunk?: { type?: string; text?: string } } } | undefined
        const frame = payload?.frame
        if (frame?.type === 'start') {
          textStepBreak = true
          return
        }
        if (frame?.type === 'chunk' && frame.chunk) {
          if (frame.chunk.type === 'text-delta' && frame.chunk.text) {
            // Separate text produced by successive steps (e.g. before and after a tool call).
            const delta = streamedText && textStepBreak ? `\n\n${frame.chunk.text}` : frame.chunk.text
            textStepBreak = false
            streamedText += delta
            callbacks?.onTextDelta?.(delta)
          } else if (frame.chunk.type === 'reasoning-delta' && frame.chunk.text) {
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
        if (anyEv?.type === 'turn/end' && anyEv.data) {
          const reason = anyEv.data.reason as { kind?: string; error?: { message?: string } } | undefined
          if (reason?.kind === 'aborted') {
            turnAborted = true
          } else if (reason?.kind === 'error') {
            turnErrorMessage = reason.error?.message || 'Agent turn failed.'
          }
          return
        }
        if (anyEv?.type === 'tool/call' && anyEv.data) {
          const callId = String(anyEv.data.callId ?? '')
          const step: ToolStep = {
            callId: callId || `call-${steps.length + 1}`,
            name: String(anyEv.data.name ?? 'tool'),
            argsPreview: clip(typeof anyEv.data.arguments === 'string' ? anyEv.data.arguments : JSON.stringify(anyEv.data.arguments ?? {}), 1200),
            status: 'running',
            startedAtMs: Date.now(),
          }
          steps.push(step)
          callbacks?.onToolCall?.({ ...step })
          return
        }
        if (anyEv?.type === 'tool/result' && anyEv.data) {
          const message = anyEv.data.message as { toolCallId?: string; isError?: boolean } | undefined
          const errDetail = anyEv.data.error as { name?: string; code?: string; reason?: string } | undefined
          const callId = String(message?.toolCallId ?? '')
          const step = steps.find(st => st.callId === callId) ?? steps.findLast(st => st.status === 'running')
          if (step) {
            step.status = message?.isError ? 'error' : 'done'
            const rawResult = toolResultText(message)
            const fallbackErr = errDetail
              ? [errDetail.code, errDetail.reason].filter(Boolean).join(': ')
              : ''
            const result = rawResult || fallbackErr
            let diagnostic = ''
            if (step.status === 'error' && /^(pwsh|powershell|shell|bash)$/.test(step.name)) {
              if (/SetNamedSecurityInfoW/i.test(result) && /(?:win32|error)\D*5\b/i.test(result)) {
                diagnostic = 'Windows 拒绝设置工作区权限，命令未启动。可在群聊面板或角色设置检查绑定目录。\n'
              } else if (/spawn\s+EPERM/i.test(result)) {
                diagnostic = '子进程启动被拒绝，请检查宿主执行环境。\n'
              }
            }
            step.resultPreview = clip(diagnostic + result, step.name === 'cete_dm' ? 8000 : 400)
            if (step.name === 'cete_dm') {
              const dmMeta = dmMetaQueue.shift()
              if (dmMeta) {
                step.dmTargetId = dmMeta.targetId
                step.dmTargetName = dmMeta.targetName
                if (dmMeta.reasoning) step.subReasoning = clip(dmMeta.reasoning, 4000)
                if (dmMeta.steps && dmMeta.steps.length > 0) step.subSteps = dmMeta.steps
              }
            }
            step.endedAtMs = Date.now()
            callbacks?.onToolResult?.({ ...step })
          }
          return
        }
        const ev = rawEvent as {
          type?: string
          data?: {
            message?: { content?: ContentBlock[] }
            usage?: { inputTokens?: number; outputTokens?: number }
          }
        } | undefined
        if (ev?.type !== 'assistant/message') return
        if (ev.data?.usage) {
          hasUsage = true
          totalInputTokens += Number(ev.data.usage.inputTokens || 0)
          totalOutputTokens += Number(ev.data.usage.outputTokens || 0)
        }
        const blocks = ev.data?.message?.content ?? []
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
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: promptText }, ...imageBlocks],
          source: { kind: 'user' },
        }))
        if (liveState) {
          liveState.agent = agent
          this.deps.forwardGuidance(liveState)
        }
        await agent.whenIdle()
      } finally {
        if (liveState) liveState.agent = undefined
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
      const text = (lastAssistantText || streamedText).trim()
      return {
        text: text || '(Agent completed without text output.)',
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        ...(steps.length > 0 ? { steps } : {}),
        ...(invokedSkillIds.size > 0 ? { invokedSkillIds: [...invokedSkillIds] } : {}),
        ...(hasUsage ? { usage: { inputTokens: totalInputTokens, outputTokens: totalOutputTokens } } : {}),
        modelUsed: `${route.provider}/${route.model}`,
      }
    } finally {
      this.historyScopes.delete(sessionId)
      signal.removeEventListener('abort', onAbort)
      if (handle) {
        try { await handle.dispose() } catch {}
      }
    }
  }
}
