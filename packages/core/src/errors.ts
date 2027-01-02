import { formatNotice, type Notice } from '@cete/contracts/notice.ts'

export const MODEL_NO_TEXT = 'The model returned no text.'
export const MODEL_REQUEST_FAILED = 'The model request failed.'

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

export class CeteError extends Error {
  readonly code: CeteErrorCode
  readonly notice?: Notice

  constructor(message: string | Notice, code: CeteErrorCode, options?: ErrorOptions) {
    super(typeof message === 'string' ? message : formatNotice(message), options)
    this.name = 'CeteError'
    this.code = code
    if (typeof message !== 'string') this.notice = message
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
