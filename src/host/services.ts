import type { Context } from '@deepseek-ai/cordis'

export function safeGetService<T>(ctx: Context, key: string): T | undefined {
  try {
    return ctx.get(key as never) as T | undefined
  } catch {
    return undefined
  }
}
