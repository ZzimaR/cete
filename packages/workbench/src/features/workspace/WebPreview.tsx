import { Notice } from '../../components/ui/Notice.tsx'
import { Empty } from '../../components/ui/ui.tsx'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n/index.ts'
import { Icon } from '../../components/ui/icons.tsx'
import { previewUrl } from '../../components/markdown/previewUrl.ts'

export function WebPreview({ url, onNavigate, active }: {
  url?: URL
  onNavigate: (url: URL) => void
  active: boolean
}) {
  const address = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState(url?.href ?? '')
  const [invalid, setInvalid] = useState(false)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(!!url)
  useEffect(() => {
    setInput(url?.href ?? '')
    setInvalid(false)
    setLoading(!!url)
  }, [url])
  useEffect(() => {
    if (!url && active) address.current?.focus()
  }, [url, active])
  return <>
    <form className="cete_web_tools" onSubmit={event => {
      event.preventDefault()
      const next = previewUrl(input, window.location.origin)
      setInvalid(!next)
      if (!next) return
      if (next.href !== url?.href) onNavigate(next)
      else {
        setLoading(true)
        setRevision(n => n + 1)
      }
    }}>
      <label>
        <Icon name="globe" size={15} />
        <input ref={address} type="text" inputMode="url" autoComplete="off" spellCheck={false}
          aria-label={t("网页地址")} aria-invalid={invalid} placeholder="https://" value={input}
          onFocus={e => e.currentTarget.select()} onChange={e => { setInput(e.target.value); setInvalid(false) }} />
      </label>
      <button className="cete_icon_btn" type="submit" title={url && input === url.href ? t("刷新") : t("前往")}>
        <Icon name={url && input === url.href ? 'refresh' : 'arrowRight'} size={16} />
      </button>
      {url && <a className="cete_icon_btn" href={url.href} target="_blank" rel="noopener noreferrer"
        title={t("在外部浏览器打开")} aria-label={t("在外部浏览器打开")}><Icon name="external" size={16} /></a>}
    </form>
    {invalid && <Notice tone="error">{t("请输入外部 HTTP 或 HTTPS 地址，且不要包含账号或密码。")}</Notice>}
    {url ? <>
      <div className="cete_web_frame" aria-busy={loading}>
        <iframe key={url.href + ':' + revision} src={url.href} title={url.hostname}
          referrerPolicy="no-referrer" sandbox="allow-scripts" onLoad={() => setLoading(false)} />
      </div>
      <footer>
        <span>{t("来源地址 · 网页预览")}</span>
        <a href={url.href} target="_blank" rel="noopener noreferrer">{t("无法显示？在浏览器打开")}</a>
      </footer>
    </> : <Empty fill lead={<Icon name="globe" size={30} />} title={t("网页预览")}>{t("输入网址，或点击对话中的网页链接。")}</Empty>}
  </>
}
