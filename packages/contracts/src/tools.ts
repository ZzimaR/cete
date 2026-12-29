/** Shared by the local runtime, persisted settings and the workbench chooser. */
export const MAX_TOOL_STEPS = 32

/** What a private consultation returns to the model. The workbench shows the reply without its header. */
export const dmReply = (name: string, reply: string) => `[Reply from ${name}]:\n${reply}`
/** Older records carry the header in Chinese. */
export const withoutDmHeader = (text: string) => text.replace(/^\[(?:Reply from|私信回复\s*·)\s*[^\]]+\]:\s*/u, '')
