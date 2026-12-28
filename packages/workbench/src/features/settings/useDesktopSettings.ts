import { useEffect, useState } from 'react'
import type { DesktopSettings, SettingsPatch } from '@cete/contracts/desktop.ts'

export function useDesktopSettings() {
  const [settings, setSettings] = useState<DesktopSettings>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    const bridge = window.ceteDesktop
    if (!bridge) return
    let pending = true
    const off = bridge.onSettings(value => {
      pending = false
      setSettings(value)
      setError(false)
    })
    void bridge.getSettings().then(value => {
      if (pending) setSettings(value)
    }).catch(() => { if (pending) setError(true) })
    return () => { pending = false; off() }
  }, [])
  const save = async (patch: SettingsPatch) => {
    if (busy || !window.ceteDesktop) return false
    setBusy(true)
    setError(false)
    try {
      setSettings(await window.ceteDesktop.saveSettings({ expectedProvider: settings?.provider, ...patch }))
      return true
    } catch {
      // Never echo native exception text or credentials in the UI.
      setError(true)
      return false
    } finally { setBusy(false) }
  }
  return { settings, busy, save, error, clearError: () => setError(false) }
}
export type DesktopState = ReturnType<typeof useDesktopSettings>
