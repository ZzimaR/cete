import { pageStyles } from './page.ts'
import { providerStyles } from './providers.ts'
import { settingsStyles } from './settings.ts'
import { attentionStyles } from './attention.ts'
import { deliveryStyles } from './delivery.ts'
import { sessionStyles } from './sessions.ts'
import { usageStyles } from './usage.ts'
import { foundationStyles } from './foundation.ts'
import { sidebarStyles } from './sidebar.ts'
import { conversationStyles } from './conversation.ts'
import { composerStyles } from './composer.ts'
import { controlsStyles } from './controls.ts'
import { tabStyles } from './tabs.ts'
import { menuStyles } from './menu.ts'
import { noticeStyles } from './notice.ts'
import { modalStyles } from './modal.ts'
import { markdownStyles } from './markdown.ts'
import { configStyles } from './config.ts'
import { collaborationStyles } from './collaboration.ts'
import { activityStyles } from './activity.ts'
import { workspaceStyles } from './workspace.ts'
import { queueStyles } from './queue.ts'
import { responsiveStyles } from './responsive.ts'
import { sessionFilterStyles } from './session-filter.ts'
import { selectStyles } from './select.ts'
import { dockStyles } from './dock.ts'
import { editorStyles } from './editor.ts'
import { projectStyles } from './project.ts'
import { knowledgeStyles } from './knowledge.ts'
import { inboxBadgeStyles } from './inboxBadge.ts'
import { previewStyles } from './preview.ts'
import { taskStyles } from './tasks.ts'
import { consultationsStyles } from './consultations.ts'
import { backgroundTasksStyles } from './backgroundTasks.ts'

const STYLE_PLUGIN_ID = 'dsh-cete'
const STYLE_CSS_ID = 'dsh-cete/styles.css'

// Preserve cascade order across the workbench, settings and embedded cards.
export const CETE_CSS = [
  foundationStyles,
  sidebarStyles,
  conversationStyles,
  composerStyles,
  controlsStyles,
  menuStyles,
  tabStyles,
  modalStyles,
  noticeStyles,
  markdownStyles,
  configStyles,
  collaborationStyles,
  activityStyles,
  workspaceStyles,
  queueStyles,
  responsiveStyles,
  selectStyles,
  editorStyles,
  dockStyles,
  projectStyles,
  knowledgeStyles,
  inboxBadgeStyles,
  taskStyles,
  previewStyles,
  usageStyles,
  consultationsStyles,
  backgroundTasksStyles,
  sessionStyles,
  sessionFilterStyles,
  deliveryStyles,
  attentionStyles,
  pageStyles,
  settingsStyles,
  providerStyles,
].join('\n')

export function ensureCeteStyles(): void {
  if (typeof document === 'undefined') return
  const existing = document.querySelector<HTMLStyleElement>(`style[data-plugin-css=${JSON.stringify(STYLE_CSS_ID)}]`)
  if (existing) {
    // Refresh after a plugin hot-reload so stale rules never linger.
    if (existing.textContent !== CETE_CSS) existing.textContent = CETE_CSS
    return
  }
  const el = document.createElement('style')
  el.dataset.plugin = STYLE_PLUGIN_ID
  el.dataset.pluginCss = STYLE_CSS_ID
  el.textContent = CETE_CSS
  document.head.appendChild(el)
}
