import { useEffect, useState } from 'react'
import type { UpdateCheck } from '@cete/contracts/desktop.ts'
import { Dialog, DialogHead } from '../../components/ui/Dialog.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { t } from '../../i18n/index.ts'
import { SettingGroup, SettingRow } from './rows.tsx'

export function AboutOptions() {
  const bridge = window.ceteDesktop
  const [version, setVersion] = useState('')
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<UpdateCheck>()
  const [error, setError] = useState('')
  const [licenses, setLicenses] = useState('')
  useEffect(() => { void bridge.version().then(setVersion, () => {}) }, [bridge])
  async function openLicenses() {
    const text = await fetch('/licenses.txt').then(response => response.ok ? response.text() : '', () => '')
    if (text) setLicenses(text)
    else setError(t("Couldn’t read the license notices. Reinstall Cete."))
  }
  async function check() {
    setBusy(true)
    setError('')
    const result = await bridge.checkRelease().catch(() => undefined)
    if (!result || result.failed) setError(t("Could not connect to GitHub. Try again later."))
    else setUpdate(result)
    setBusy(false)
  }
  return <SettingGroup title={t("Version and feedback")}>
    <SettingRow label={t("Cete Desktop")} hint={version && t("Version {version}", { version })}>
      <button className="cete_btn" type="button" disabled={busy} onClick={() => void check()}>{busy ? t("Checking…") : t("Check for updates")}</button>
    </SettingRow>
    {(error || update) && <div className="cete_set_block">
      {error ? <Notice tone="error">{error}</Notice> : <Notice actions={update?.url &&
        <a className="cete_btn" href={update.url} rel="noreferrer" target="_blank">{t("Open download page")}</a>}>
        {update?.tag ? t("Desktop {version} is available.", { version: update.tag.replace(/^desktop-/, '') }) : t("No newer desktop installer is available.")}
      </Notice>}
    </div>}
    <SettingRow label={t("Report an issue")} hint={t("Only version and OS details are prefilled. Review and submit in your browser.")}>
      <button className="cete_btn" type="button" onClick={() => void bridge.feedback().catch(() => setError(t("Could not open the browser. Try again.")))}>
        {t("Open GitHub")}<Icon name="external" size={14} />
      </button>
    </SettingRow>
    <SettingRow label={t("Open source licenses")} hint={t("Licenses for Cete and the software and icons it uses.")}>
      <button className="cete_btn" type="button" onClick={() => void openLicenses()}>{t("View")}</button>
    </SettingRow>
    {licenses && <Dialog label={t("Open source licenses")} onClose={() => setLicenses('')}>
      <DialogHead title={t("Open source licenses")} onClose={() => setLicenses('')} />
      <pre className="cete_modal_body cete_licenses">{licenses}</pre>
    </Dialog>}
  </SettingGroup>
}
