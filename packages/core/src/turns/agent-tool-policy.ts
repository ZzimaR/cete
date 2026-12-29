import type { BotRecord } from '@cete/contracts/types.ts'
import { shellTools } from '@cete/contracts/permissionIssues.ts'
import { maskQuotedText } from '@cete/contracts/speaker-plan.ts'

// Only a standalone instruction in the current request narrows the tool list.
// Examples, quoted text and history must not change subsequent turns.
const noShellEn = /^(?:(?:please\s+)?(?:do not|don['’]t|never)\s+(?:use|run|execute)\s+(?:the\s+|any\s+)?|no\s+)(?:shell(?: commands?)?|terminal|commands?|powershell|bash)$/iu
const noShellZh = /^请?(?:不要|勿|别|禁止)(?:使用|用|执行|运行)\s*(?:任何\s*)?(?:终端|命令行|命令|shell(?:\s*命令)?|powershell|bash)$/iu

export function forbidsShell(text: string): boolean {
  return maskQuotedText(text).split(/[.!?。！？;；，,\n]/u).some(part => {
    const instruction = part.trim().replace(/^[@＠]\S+\s+/u, '')
    return noShellEn.test(instruction) || noShellZh.test(instruction)
  })
}

export function getDeniedAgentTools(bot: Pick<BotRecord, 'canManageBots' | 'deniedTools' | 'permissionPreset'>, noShell = false): string[] {
  return [
    ...(noShell ? shellTools : []),
    ...(bot.canManageBots ? [] : ['cete_bot_manage']),
    ...(bot.permissionPreset === 'read-only' ? ['write', 'edit'] : []),
    ...(bot.deniedTools ?? []),
  ]
}
