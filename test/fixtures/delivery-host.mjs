import { CeteRuntime, CeteStore } from '../../packages/dsh-plugin/lib/index.js'
import { createDeliveryHost } from './delivery-runtime.mjs'

export function deliveryHost(directory, execute, jobs, api = { CeteRuntime, CeteStore }) {
  return createDeliveryHost(api, directory, execute, jobs)
}
