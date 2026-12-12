import { HarnessError } from '@deepseek-ai/dsh-llm'

export type CeteErrorCode =
  | 'CETE_NOT_FOUND'
  | 'CETE_INVALID_ARGS'
  | 'CETE_RUN_ACTIVE'
  | 'CETE_MESSAGE_CONFLICT'
  | 'CETE_MODEL_UNAVAILABLE'
  | 'CETE_AGENT_UNAVAILABLE'
  | 'CETE_RUN_FAILED'
  | 'CETE_APPROVAL_REQUIRED'
  | 'CETE_ABORTED'
  | 'CETE_ATTACHMENT_ERROR'

export class CeteError extends HarnessError {
  constructor(message: string, code: CeteErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    this.name = 'CeteError'
  }
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { name?: string; code?: string }
  return e.name === 'AbortError' || e.code === 'ABORT_ERR' || e.code === 'CETE_ABORTED'
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name
  return String(err)
}

export function isApprovalError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as { name?: string; code?: string }
  return value.name === 'ApprovalError' || value.code === 'CETE_APPROVAL_REQUIRED' || Boolean(value.code?.startsWith('APPROVAL_'))
}
