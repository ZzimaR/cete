import type { FetchRoute } from '@cete/contracts/route.ts'
import type { CeteRuntime } from './engine.ts'
import { systemRoutes } from './routes/system.ts'
import { botsRoutes } from './routes/bots.ts'
import { sessionsRoutes } from './routes/sessions.ts'
import { workspacesRoutes } from './routes/workspaces.ts'
import { messagesRoutes } from './routes/messages.ts'
import { tasksRoutes } from './routes/tasks.ts'
import { memoryRoutes } from './routes/memory.ts'
import { skillsRoutes } from './routes/skills.ts'

export function createCeteFetchRoutes(runtime: CeteRuntime): FetchRoute[] {
  return [
    ...systemRoutes(runtime),
    ...botsRoutes(runtime),
    ...sessionsRoutes(runtime),
    ...workspacesRoutes(runtime),
    ...messagesRoutes(runtime),
    ...tasksRoutes(runtime),
    ...memoryRoutes(runtime),
    ...skillsRoutes(runtime),
  ]
}
