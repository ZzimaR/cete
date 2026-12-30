import { useEffect, useState } from 'react'
import { SafeMarkdown } from '../../components/markdown/markdown.tsx'
import { Notice } from '../../components/ui/Notice.tsx'
import { getLocale, t } from '../../i18n/index.ts'

/** Split markdown by level-2 headings while ignoring lines inside fenced code blocks. */
function splitChapters(markdown: string): string[] {
  const lines = markdown.replaceAll('\r', '').split('\n')
  const sections: string[] = []
  let current: string[] | null = null
  let fenceChar = ''
  let fenceLen = 0
  for (const line of lines) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line)
    if (m) {
      const marker = m[1]!
      if (!fenceChar) { fenceChar = marker[0]!; fenceLen = marker.length }
      else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*$/.test(line.slice(m[0].length))) {
        fenceChar = ''; fenceLen = 0
      }
    }
    if (!fenceChar && line.startsWith('## ')) {
      if (current) sections.push(current.join('\n'))
      current = [line.slice(3)]
    } else if (current) {
      current.push(line)
    }
  }
  if (current) sections.push(current.join('\n'))
  return sections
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
  if (failed) return <Notice tone="error">{t("Could not load the guide.")}</Notice>
  const sections = splitChapters(guide)
  if (!sections.length) return <p role="status">{t("long::Loading…")}</p>
  const titles = sections.map(s => s.split('\n')[0] ?? '')
  return <div className="cete_handbook_layout">
    <nav className="cete_handbook_toc" aria-label={t("Handbook contents")}>
      {titles.map((title, i) => (
        <button key={i} type="button" aria-current={i === index ? 'page' : undefined} onClick={() => setIndex(i)}>
          {title}
        </button>
      ))}
    </nav>
    <select className="cete_input cete_handbook_select" value={index} aria-label={t("Guide chapter")} onChange={event => setIndex(Number(event.target.value))}>
      {titles.map((title, i) => <option key={i} value={i}>{title}</option>)}
    </select>
    <article className="cete_handbook" key={index}>
      <SafeMarkdown botMentions={false} text={'## ' + sections[index]!.replace(/\]\(((?:\.\.\/)?[\w./-]+\.md(?:#[^)]+)?)\)/g,
        (_, file: string) => '](https://github.com/ZzimaR/cete/blob/main/' + (file.startsWith('../') ? file.slice(3) : 'docs/' + file) + ')')} />
    </article>
  </div>
}
