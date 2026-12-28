import { type ApprovalDesk, type ApprovalOutcome, type AgentContext } from '@cete/core/host'
import { clip } from '@cete/core/text.ts'

const MAX_APPROVAL_DETAIL = 16_000

/** Show a command as typed and other tools as readable JSON. Say so when something is cut. */
function describeArguments(raw: string | undefined): { path?: string; detail?: string; truncated?: boolean } {
  if (!raw) return { truncated: true }
  let detail = raw
  let path: string | undefined
  try {
    const args = JSON.parse(raw) as Record<string, unknown>
    if (args && typeof args === 'object') {
      const file = args.file_path ?? args.path
      if (typeof file === 'string') path = file
      const { command, ...rest } = args
      detail = typeof command !== 'string' ? JSON.stringify(args, null, 2)
        : [command, ...Object.entries(rest).map(([key, value]) => `# ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)].join('\n')
    }
  } catch { /* Incomplete JSON is still worth reading. */ }
  return {
    ...(path ? { path } : {}),
    detail: detail.slice(0, MAX_APPROVAL_DETAIL),
    ...(detail.length > MAX_APPROVAL_DETAIL ? { truncated: true } : {}),
  }
}

/** Keep Cordis answerers active while showing the same request in Cete. */
export function bindApprovals(agentCtx: AgentContext, approvals: ApprovalDesk, sessionId: string,
  signal: AbortSignal, callArguments: ReadonlyMap<string, string>) {
  type Request = {
    toolName?: string; callId?: string; reason?: string; signal?: AbortSignal
    displayReason?: Record<string, string>
  }
  const on = agentCtx.on as unknown as (
    event: 'approval/request',
    listener: (request: Request, next: () => Promise<ApprovalOutcome>) => Promise<ApprovalOutcome>,
    options: { prepend: boolean },
  ) => unknown
  if (typeof on !== 'function') return
  on.call(agentCtx, 'approval/request', (request, next) => {
    const args = request.callId ? callArguments.get(request.callId) : undefined
    const english = request.displayReason?.en ?? request.reason
    const chinese = request.displayReason?.zh ?? request.displayReason?.['zh-CN'] ?? request.reason
    return approvals.request({
      hostSessionId: sessionId,
      kind: 'tool',
      tool: request.toolName || 'tool',
      ...(request.callId ? { callId: request.callId } : {}),
      ...describeArguments(args),
      ...(english || chinese ? { reason: { ...(chinese ? { zh: clip(chinese, 600) } : {}), ...(english ? { en: clip(english, 600) } : {}) } } : {}),
    }, request.signal ? AbortSignal.any([request.signal, signal]) : signal, next)
  }, { prepend: true })
}
