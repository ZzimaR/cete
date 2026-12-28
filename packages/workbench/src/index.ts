// React entry for the two hosts. Keep non-renderer imports on the themes subpath.
export { WorkbenchPanel, type WorkbenchPanelProps } from './app/WorkbenchPanel.tsx'
export { ConfigPage, type ConfigPageForm } from './features/settings/ConfigPage.tsx'
export type { ViewerIdentity } from './features/sessions/Viewer.tsx'
export { getLocale, installLocaleBridge, localize, t, useLocaleRefresh } from './i18n/index.ts'
export { useWorkbenchPreferences } from './preferences/workbenchPreferences.ts'
export { ensureCeteStyles } from './styles/index.ts'
