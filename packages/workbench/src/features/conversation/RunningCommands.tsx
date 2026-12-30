import { useState } from 'react'
import type { RunningCommand } from '@cete/contracts/types.ts'
import { t } from '../../i18n/index.ts'
import { formatSeconds, useTicker } from './chatParts.tsx'

/** Commands that go on after the reply that started them, such as a development server. */
export function RunningCommands({ commands, stop }: {
  commands: readonly RunningCommand[]
  stop: (id: string) => Promise<void>
}) {
  const [busy, setBusy] = useState('')
  const now = useTicker(commands.length > 0, 1000)
  if (!commands.length) return null
  return <div className="cete_bg_tasks_bar" role="group" aria-label={t("Background commands")}>
    {commands.map(({ id, command, description, startedAtMs }) => <div key={id} className="cete_bg_tasks_head">
      <span className="cete_spinner" />
      <span className="cete_bg_command" title={command}>{description ? <>{description} · <code>{command}</code></> : <code>{command}</code>}</span>
      <span>{formatSeconds(Math.max(0, now - startedAtMs))}</span>
      <button type="button" className="cete_btn cete_btn_sm" disabled={busy === id} aria-label={t("Stop command {command}", { command })}
        onClick={() => { setBusy(id); void stop(id).finally(() => setBusy('')) }}>{t("Stop")}</button>
    </div>)}
  </div>
}
