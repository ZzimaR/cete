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
    else setError(t("未能读取许可声明，请重新安装 Cete。"))
  }
  async function check() {
    setBusy(true)
    setError('')
    const result = await bridge.checkRelease().catch(() => undefined)
    if (!result || result.failed) setError(t("无法连接 GitHub，请稍后重试。"))
    else setUpdate(result)
    setBusy(false)
  }
  return <SettingGroup title={t("版本与反馈")}>
    <SettingRow label={t("Cete 桌面版")} hint={version && t("版本 {version}", { version })}>
      <button className="cete_btn" type="button" disabled={busy} onClick={() => void check()}>{busy ? t("正在检查…") : t("检查更新")}</button>
    </SettingRow>
    {(error || update) && <div className="cete_set_block">
      {error ? <Notice tone="error">{error}</Notice> : <Notice actions={update?.url &&
        <a className="cete_btn" href={update.url} rel="noreferrer" target="_blank">{t("打开下载页")}</a>}>
        {update?.tag ? t("桌面版 {version} 可供下载。", { version: update.tag.replace(/^desktop-/, '') }) : t("没有更新的桌面安装包。")}
      </Notice>}
    </div>}
    <SettingRow label={t("反馈问题")} hint={t("仅预填版本和系统信息，在浏览器中确认后提交。")}>
      <button className="cete_btn" type="button" onClick={() => void bridge.feedback().catch(() => setError(t("无法打开浏览器，请重试。")))}>
        {t("打开 GitHub")}<Icon name="external" size={14} />
      </button>
    </SettingRow>
    <SettingRow label={t("开源许可")} hint={t("Cete 使用的第三方软件和图标。")}>
      <button className="cete_btn" type="button" onClick={() => void openLicenses()}>{t("查看")}</button>
    </SettingRow>
    {licenses && <Dialog label={t("开源许可")} onClose={() => setLicenses('')}>
      <DialogHead title={t("开源许可")} onClose={() => setLicenses('')} />
      <pre className="cete_modal_body cete_licenses">{licenses}</pre>
    </Dialog>}
  </SettingGroup>
}
