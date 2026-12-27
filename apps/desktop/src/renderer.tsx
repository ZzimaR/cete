import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useState } from 'react'
import { WorkbenchPanel } from '../../../src/client/WorkbenchPanel.tsx'
import type { ConfigPageForm } from '../../../src/client/ConfigPage.tsx'
import { useWorkbenchPreferences } from '../../../src/client/workbenchPreferences.ts'
import { getLocale, installLocaleBridge, useLocaleRefresh } from '../../../src/client/i18n.ts'
import type { DesktopSettings } from '../../../src/shared/desktop.ts'
import { isCustomProviderId } from '../../../src/shared/providers.ts'

const host = window.ceteDesktop!
installLocaleBridge()
document.documentElement.dataset.ceteDesktop = 'true'
if (/Mac/i.test(navigator.platform || navigator.userAgent)) {
  document.documentElement.dataset.ceteMac = 'true'
}

function App({ initial }: { initial: DesktopSettings }) {
  useLocaleRefresh()
  const language = getLocale()
  const { theme, palette } = useWorkbenchPreferences()
  useEffect(() => {
    document.documentElement.lang = language
    void host.setAppearance({ language, theme, palette })
  }, [language, theme, palette])
  const [settings, update] = useState(initial)
  useEffect(() => host.onSettings(update), [])
  const form = useMemo<ConfigPageForm>(() => ({
    state: { value: settings.config, writable: true, status: 'ready' },
    async mutate(ops) {
      const patch: Record<string, unknown> = {}
      for (const op of ops) {
        if (op.path.length !== 1) return false
        patch[op.path[0]!] = op.op === 'set' ? op.value : null
      }
      update(await host.saveSettings({ config: patch }))
      return true
    },
  }), [settings])
  return <WorkbenchPanel configForm={form} needsCredential={!settings.hasKey && !isCustomProviderId(settings.provider)} />
}

const root = createRoot(document.getElementById('root')!)
host.getSettings().then(initial => root.render(<App initial={initial} />)).catch(() =>
  root.render(<div id="boot">Cete 无法加载设置，请重启应用。</div>))
