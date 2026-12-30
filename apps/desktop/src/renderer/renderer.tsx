import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useState } from 'react'
import {
  WorkbenchPanel,
  type ConfigPageForm,
  useWorkbenchPreferences,
  getLocale,
  installLocaleBridge,
  t,
  useLocaleRefresh,
} from '@cete/workbench'
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import { isCustomProviderId } from '@cete/contracts/providers.ts'
import { resolveBuiltInTheme } from '@cete/workbench/themes'

const host = window.ceteDesktop
installLocaleBridge({ getLocale: () => navigator.language, subscribe: () => () => {} })
document.documentElement.dataset.ceteDesktop = 'true'
if (/Mac/i.test(navigator.platform || navigator.userAgent)) {
  document.documentElement.dataset.ceteMac = 'true'
}

function App({ initial }: { initial: DesktopSettings }) {
  useLocaleRefresh()
  const language = getLocale()
  const { theme, palette, antigravity } = useWorkbenchPreferences()
  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme
    void host.setAppearance({ language, theme, palette: resolveBuiltInTheme(palette), antigravity })
  }, [language, theme, palette, antigravity])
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
  root.render(<div id="boot">{t("Cete 无法加载设置，请重启应用。")}</div>))
