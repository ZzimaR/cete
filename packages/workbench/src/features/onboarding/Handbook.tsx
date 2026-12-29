import { useEffect, useState } from 'react'
import type { UpdateCheck } from '@cete/contracts/desktop.ts'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { Icon } from '../../components/ui/icons.tsx'
import { getLocale, t } from '../../i18n/index.ts'

export function Support() {
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<UpdateCheck>()
  const [error, setError] = useState(false)
  async function check() {
    setBusy(true)
    setError(false)
    try { setUpdate(await window.ceteDesktop!.checkRelease()) }
    catch { setError(true) }
    finally { setBusy(false) }
  }
  return <>
    <div className="cete_utility_actions">
      <button className="cete_btn" type="button" disabled={busy} onClick={() => void check()}>
        <Icon name="refresh" size={15} />{busy ? t("正在检查…") : t("检查更新")}
      </button>
      <button className="cete_btn" type="button" title={t("仅预填版本和系统信息，在浏览器中确认后提交。")}
        onClick={() => void window.ceteDesktop!.feedback().catch(() => setError(true))}>
        {t("反馈问题")}<Icon name="external" size={14} />
      </button>
    </div>
    {(error || update?.failed) && <Notice tone="error">{t("无法连接 GitHub，请稍后重试。")}</Notice>}
    {update && !update.failed && <Notice actions={update.url &&
      <a className="cete_btn" href={update.url} rel="noreferrer" target="_blank">{t("打开下载页")}</a>}>
      {update.tag ? t("桌面版 {version} 可供下载。", { version: update.tag.replace(/^desktop-/, '') })
        : t("当前版本 {version}，未找到更新的桌面安装包。", { version: update.version })}
    </Notice>}
  </>
}

export function Handbook() {
  const [guide, setGuide] = useState('')
  const [failed, setFailed] = useState(false)
  const [index, setIndex] = useState(0)
  const locale = getLocale()
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    setGuide('')
    setIndex(0)
    void fetch(locale === 'zh' ? '/guide.md' : '/guide.en.md', { signal: controller.signal })
      .then(res => res.ok ? res.text() : Promise.reject()).then(setGuide)
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [locale])
  if (failed) return <Notice tone="error">{t("无法加载使用指南。")}</Notice>
  const sections = guide.replaceAll('\r','').split(/^## /m).slice(1)
  if (!sections.length) return <p role="status">{t("正在加载…")}</p>
  return <>
    <select className="cete_input" value={index} aria-label={t("指南章节")} onChange={event => setIndex(Number(event.target.value))}>
      {sections.map((s, i) => <option key={i} value={i}>{s.split('\n')[0]}</option>)}
    </select>
    <article className="cete_handbook" key={index}>
      <SafeMarkdown botMentions={false} text={'## ' + sections[index]!.replace(/\]\(((?:\.\.\/)?[\w.-]+\.md(?:#[^)]+)?)\)/g,
        (_, file: string) => '](https://github.com/ZzimaR/cete/blob/main/' + (file.startsWith('../') ? file.slice(3) : 'docs/' + file) + ')')} />
    </article>
  </>
}
