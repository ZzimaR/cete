import type { PlanAction, PlanResult, QuotaWindow } from '@cete/contracts/desktop.ts'
import type { Chunk, Input } from '@cete/core/runtime/model.ts'
import type { AcpHarnessSpec } from '../runtime/acp.ts'
import type { PlanPackage } from './index.ts'

type Transport = NonNullable<PlanPackage['transport']>
export interface StreamRequest {
  input: Omit<Input, 'signal'>
  model: string
  retryAt?: number
  options: Parameters<Transport['stream']>[5]
}
export type StreamEvent =
  | { request: Record<string, unknown> }
  | { chunk: Chunk }
  | { error: unknown; retryAt?: number }
  | { done: true }

export interface BackendCalls {
  init: () => string | undefined
  manage: (action: PlanAction) => PlanResult
  refreshModels: () => boolean
  access: (client: string, model: string) => string | undefined
  verifyActive: () => string
  recordContextWindow: (model: string, size: number) => boolean
  quota: () => QuotaWindow[] | undefined
  resolve: () => Awaited<ReturnType<AcpHarnessSpec['resolve']>>
  stream: (request: StreamRequest) => void
}
export type BackendRequest = {
  [K in keyof BackendCalls]: { method: K; args: Parameters<BackendCalls[K]> }
}[keyof BackendCalls]
