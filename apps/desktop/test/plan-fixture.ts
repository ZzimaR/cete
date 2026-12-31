import * as account from '../official/plans/chatgpt/runtime.ts'
import * as local from '../official/plans/antigravity/runtime.ts'
import { registerPackage } from '../src/plugins/index.ts'

registerPackage(account, account.manifest.id)
registerPackage(local, local.manifest.id)
