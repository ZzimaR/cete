import type { AgentContext } from '../services.ts'
import type { DeliveryAudit } from '../tasks/delivery-audit.ts'

/** Only the exit code the shell reports counts as evidence, never the assistant's reply. */
export function trackShellChecks(agentCtx: AgentContext, audit: DeliveryAudit) {
  agentCtx.on('tools/execute', async (exec, next) => {
    const record = await audit.observe(exec.name, exec.arguments)
    exec.signal.throwIfAborted()
    const result = await next()
    record?.(result)
    return result
  })
}

/** Told to every agent that may run commands. */
export function executionHint(platform: NodeJS.Platform, directAssignment = false): string {
  return [
    '\n\n[Execution & Runtime Hygiene]',
    `- Host platform: ${platform}. Use the mounted shell's syntax and native paths. Keep the selected working directory.`,
    ...(directAssignment ? [] : ['- Use Cete tools (`cete_handoff`, `cete_delegate_async`, `cete_dm`, `cete_task_status`) for collaboration.']),
    '- Distinguish spawn EPERM/EACCES from assertion failures. If Node test worker startup is denied, check the project test script and Node support. For plain node --test, try --test-isolation=none with the same options and files if appropriate. Report it as a separate run, never as a passing default npm test. Do not rewrite project scripts or suppress failures.',
    '- If an install or download stalls for 30s or hits a permission error, use installed tools or report the blocker. Clean up temporary servers on exit.',
  ].join('\n')
}
