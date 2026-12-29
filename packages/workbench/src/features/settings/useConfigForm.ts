import { settingValue, type SettingKey, type SettingValues } from '@cete/contracts/settings.ts'
import { useState } from 'react'
import type { ConfigPageForm } from './ConfigPage.tsx'
import { useReported } from './rows.tsx'

/** Read and write host configuration one key at a time. The pending choice shows until the host confirms it. */
export function useConfigForm(form: ConfigPageForm | undefined) {
  const report = useReported()
  const [pending, setPending] = useState<Record<string, unknown>>({})
  const read = <Key extends SettingKey>(key: Key): SettingValues[Key] =>
    settingValue(key, Object.hasOwn(pending, key) ? pending[key] : form?.state.value?.[key])
  const saveAll = async (values: Partial<SettingValues>) => {
    if (!form?.state.writable) return false
    setPending(prev => ({ ...prev, ...values }))
    // Each save touches only what the reader just chose, so it does not depend on an earlier revision.
    const saved = await report(form.mutate(Object.entries(values).map(([key, value]) => ({ op: 'set', path: [key], value }))))
    setPending(prev => {
      const next = { ...prev }
      for (const [key, value] of Object.entries(values)) if (next[key] === value) delete next[key]
      return next
    })
    return saved
  }
  const save = <Key extends SettingKey>(key: Key, value: SettingValues[Key]) => saveAll({ [key]: value })
  return { read, save, saveAll, saving: Object.keys(pending).length > 0, readOnly: !form?.state.writable, missing: !form }
}
