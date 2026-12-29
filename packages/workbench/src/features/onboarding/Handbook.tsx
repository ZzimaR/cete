import { useEffect, useState } from 'react'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { getLocale, t } from '../../i18n/index.ts'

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
      <SafeMarkdown botMentions={false} text={'## ' + sections[index]!.replace(/\]\(((?:\.\.\/)?[\w./-]+\.md(?:#[^)]+)?)\)/g,
        (_, file: string) => '](https://github.com/ZzimaR/cete/blob/main/' + (file.startsWith('../') ? file.slice(3) : 'docs/' + file) + ')')} />
    </article>
  </>
}
