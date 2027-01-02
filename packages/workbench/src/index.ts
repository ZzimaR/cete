// React entry for the renderer. Keep non-renderer imports on the themes subpath.
export { WorkbenchPanel, type WorkbenchPanelProps } from './app/WorkbenchPanel.tsx'
export type { ConfigPageForm } from './features/settings/ConfigPage.tsx'
export { getLanguageChoice, getLocale, installLocaleBridge, localize, subscribeLocale, t, useLocaleRefresh } from './i18n/index.ts'
export { useWorkbenchPreferences } from './preferences/workbenchPreferences.ts'
