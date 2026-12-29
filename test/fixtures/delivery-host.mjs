import { CeteRuntime, CeteStore } from '../../packages/core/src/host.ts'
import { createDeliveryHost } from './delivery-runtime.mjs'

export function deliveryHost(directory, execute, api = { CeteRuntime, CeteStore }) {
  return createDeliveryHost(api, directory, execute)
}
