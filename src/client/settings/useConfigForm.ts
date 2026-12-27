import { useState } from 'react'
import type { ConfigPageForm } from '../ConfigPage.tsx'
import { useReported } from './rows.tsx'

/** Read and write host configuration one key at a time. The pending choice shows until the host confirms it. */
export function useConfigForm(form: ConfigPageForm | undefined) {
  const report = useReported()
  const [pending, setPending] = useState<Record<string, unknown>>({})
  const read = <T,>(key: string, fallback: T): T =>
    (Object.hasOwn(pending, key) ? pending[key] : form?.state.value?.[key] ?? fallback) as T
  const save = async (key: string, value: unknown) => {
    if (!form?.state.writable) return false
    setPending(prev => ({ ...prev, [key]: value }))
    // Each save touches one key the reader just chose, so it does not depend on an earlier revision.
    const saved = await report(form.mutate([{ op: 'set', path: [key], value }]))
    setPending(prev => {
      const next = { ...prev }
      if (next[key] === value) delete next[key]
      return next
    })
    return saved
  }
  return { read, save, readOnly: !form?.state.writable, missing: !form }
}
