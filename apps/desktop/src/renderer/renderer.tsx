import { planFor } from '@cete/contracts/plans.ts'
import { registerPlan } from '@cete/contracts/providers.ts'
import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  WorkbenchPanel,
  type ConfigPageForm,
  useWorkbenchPreferences,
  getLocale,
  getLanguageChoice,
  subscribeLocale,
  installLocaleBridge,
  t,
  useLocaleRefresh,
} from '@cete/workbench'
import type { DesktopSettings } from '@cete/contracts/desktop.ts'
import { isCustomProviderId } from '@cete/contracts/providers.ts'
import { resolveBuiltInTheme } from '@cete/workbench/themes'

const host = window.ceteDesktop
installLocaleBridge({
  getLocale: () => navigator.language,
  subscribe: refresh => {
    window.addEventListener('languagechange', refresh)
    return () => window.removeEventListener('languagechange', refresh)
  },
})
document.documentElement.lang = getLocale()
document.documentElement.dataset.ceteDesktop = 'true'
if (/Mac/i.test(navigator.platform || navigator.userAgent)) {
  document.documentElement.dataset.ceteMac = 'true'
}

function App({ initial }: { initial: DesktopSettings }) {
  useLocaleRefresh()
  const language = getLocale()
  const choice = useSyncExternalStore(subscribeLocale, getLanguageChoice, getLanguageChoice)
  const { theme, palette } = useWorkbenchPreferences()
  useEffect(() => {
    const syncColorScheme = () => {
      const resolved = theme === 'system'
        ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : theme
      document.documentElement.lang = language
      document.documentElement.style.colorScheme = resolved
      document.documentElement.dataset.ceteTheme = resolved
      const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
      if (meta) meta.content = resolved
    }
    syncColorScheme()
    void host.setAppearance({ language, languageOverride: choice === 'system' ? null : choice, theme, palette: resolveBuiltInTheme(palette) })
    if (theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', syncColorScheme)
    return () => media.removeEventListener('change', syncColorScheme)
  }, [language, choice, theme, palette])
  const [settings, update] = useState(initial)
  useEffect(() => host.onSettings(value => {
    for (const item of value.planCatalog ?? []) {
      const current = planFor(item.id)
      if (current) Object.assign(current, item)
      else registerPlan(item)
    }
    update(value)
  }), [])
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
host.getSettings().then(initial => {
  for (const plan of initial.planCatalog ?? []) registerPlan(plan)
  root.render(<App initial={initial} />)
}).catch(() =>
  root.render(<div id="boot">{t("Cete could not load its settings. Restart the app.")}</div>))
