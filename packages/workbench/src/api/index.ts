import { systemApi } from './system.ts'
import { botsApi } from './bots.ts'
import { sessionsApi } from './sessions.ts'
import { workspacesApi } from './workspaces.ts'
import { messagesApi } from './messages.ts'
import { memoryApi } from './memory.ts'
import { skillsApi } from './skills.ts'
import { studiosApi } from './studios.ts'
import { tasksApi } from './tasks.ts'

export type { BotSavePayload, MemorySavePayload, SkillDraftPayload, SkillSavePayload } from '@cete/contracts/requests.ts'

export const ceteApi = {
  ...systemApi,
  ...botsApi,
  ...sessionsApi,
  ...workspacesApi,
  ...messagesApi,
  ...memoryApi,
  ...skillsApi,
  ...tasksApi,
  ...studiosApi,
}
