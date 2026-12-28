import { pageStyles } from './styles/page.ts'
import { providerStyles } from './styles/providers.ts'
import { settingsStyles } from './styles/settings.ts'
import { attentionStyles } from './styles/attention.ts'
import { deliveryStyles } from './styles/delivery.ts'
import { sessionStyles } from './styles/sessions.ts'
import { usageStyles } from './styles/usage.ts'
import { foundationStyles } from './styles/foundation.ts'
import { sidebarStyles } from './styles/sidebar.ts'
import { conversationStyles } from './styles/conversation.ts'
import { composerStyles } from './styles/composer.ts'
import { controlsStyles } from './styles/controls.ts'
import { tabStyles } from './styles/tabs.ts'
import { menuStyles } from './styles/menu.ts'
import { modalStyles } from './styles/modal.ts'
import { markdownStyles } from './styles/markdown.ts'
import { configStyles } from './styles/config.ts'
import { collaborationStyles } from './styles/collaboration.ts'
import { activityStyles } from './styles/activity.ts'
import { workspaceStyles } from './styles/workspace.ts'
import { queueStyles } from './styles/queue.ts'
import { responsiveStyles } from './styles/responsive.ts'
import { sessionFilterStyles } from './styles/session-filter.ts'
import { selectStyles } from './styles/select.ts'
import { dockStyles } from './styles/dock.ts'
import { editorStyles } from './styles/editor.ts'
import { projectStyles } from './styles/project.ts'
import { knowledgeStyles } from './styles/knowledge.ts'
import { inboxBadgeStyles } from './styles/inboxBadge.ts'
import { previewStyles } from './styles/preview.ts'
import { taskStyles } from './styles/tasks.ts'
import { consultationsStyles } from './styles/consultations.ts'
import { backgroundTasksStyles } from './styles/backgroundTasks.ts'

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
