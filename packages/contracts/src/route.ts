export const CETE_API_PREFIX = '/api/cete/'

export const cetePaths = {
  attachmentFile: `${CETE_API_PREFIX}attachment-file`,
  attachmentUpload: `${CETE_API_PREFIX}attachment-upload`,
  attention: `${CETE_API_PREFIX}attention`,
  avatar: `${CETE_API_PREFIX}avatar`,
  botTeamActivity: `${CETE_API_PREFIX}bot-team-activity`,
  bots: `${CETE_API_PREFIX}bots`,
  botsDelete: `${CETE_API_PREFIX}bots-delete`,
  botsSave: `${CETE_API_PREFIX}bots-save`,
  cancel: `${CETE_API_PREFIX}cancel`,
  changes: `${CETE_API_PREFIX}changes`,
  compact: `${CETE_API_PREFIX}compact`,
  customModelTest: `${CETE_API_PREFIX}custom-model-test`,
  diagram: `${CETE_API_PREFIX}diagram`,
  goals: `${CETE_API_PREFIX}goals`,
  historySearch: `${CETE_API_PREFIX}history-search`,
  hostTools: `${CETE_API_PREFIX}host-tools`,
  inbox: `${CETE_API_PREFIX}inbox`,
  memories: `${CETE_API_PREFIX}memories`,
  memoriesConfirm: `${CETE_API_PREFIX}memories-confirm`,
  memoriesConsolidate: `${CETE_API_PREFIX}memories-consolidate`,
  memoriesDelete: `${CETE_API_PREFIX}memories-delete`,
  memoriesHistory: `${CETE_API_PREFIX}memories-history`,
  memoriesPublish: `${CETE_API_PREFIX}memories-publish`,
  memoriesSave: `${CETE_API_PREFIX}memories-save`,
  memoryFeedback: `${CETE_API_PREFIX}memory-feedback`,
  messages: `${CETE_API_PREFIX}messages`,
  messagesClear: `${CETE_API_PREFIX}messages-clear`,
  messagesDelete: `${CETE_API_PREFIX}messages-delete`,
  outbox: `${CETE_API_PREFIX}outbox`,
  projects: `${CETE_API_PREFIX}projects`,
  schedules: `${CETE_API_PREFIX}schedules`,
  send: `${CETE_API_PREFIX}send`,
  sessions: `${CETE_API_PREFIX}sessions`,
  skills: `${CETE_API_PREFIX}skills`,
  skillsDelete: `${CETE_API_PREFIX}skills-delete`,
  skillsDraft: `${CETE_API_PREFIX}skills-draft`,
  skillsExport: `${CETE_API_PREFIX}skills-export`,
  skillsImport: `${CETE_API_PREFIX}skills-import`,
  skillsRollback: `${CETE_API_PREFIX}skills-rollback`,
  skillsSave: `${CETE_API_PREFIX}skills-save`,
  starters: `${CETE_API_PREFIX}starters`,
  status: `${CETE_API_PREFIX}status`,
  storageCleanup: `${CETE_API_PREFIX}storage-cleanup`,
  studios: `${CETE_API_PREFIX}studios`,
  taskText: `${CETE_API_PREFIX}task-text`,
  tasks: `${CETE_API_PREFIX}tasks`,
  teamDraft: `${CETE_API_PREFIX}team-draft`,
  teamDraftSave: `${CETE_API_PREFIX}team-draft-save`,
  usage: `${CETE_API_PREFIX}usage`,
  workbenchPreview: `${CETE_API_PREFIX}workbench-preview`,
  workspaceFiles: `${CETE_API_PREFIX}workspace-files`,
  workspacePreview: `${CETE_API_PREFIX}workspace-preview`,
} as const

/** HTTP and desktop IPC use the same routes and response streams. */
export interface FetchRoute {
  readonly path: string
  readonly methods: readonly ('GET' | 'POST' | 'HEAD')[]
  readonly requestBody: 'buffered'
  readonly fetch: (request: Request) => Promise<Response>
}
