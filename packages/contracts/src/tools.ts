/** Shared by the local runtime, persisted settings and the workbench chooser. */
export const MAX_TOOL_STEPS = 500
export const toolStepChoices = [50, 100, 200, MAX_TOOL_STEPS] as const
export const DEFAULT_TOOL_STEPS = 100
export const subagentChoices = [1, 2, 3, 4, 5, 6, 7, 8] as const
export const DEFAULT_SUBAGENTS = 3

/** What a private consultation returns to the model. The workbench shows the reply without its header. */
export const dmReply = (name: string, reply: string) => `[Reply from ${name}]:\n${reply}`
/** Older records carry the header in Chinese. */
export const withoutDmHeader = (text: string) => text.replace(/^\[(?:Reply from|私信回复\s*·)\s*[^\]]+\]:\s*/u, '')
