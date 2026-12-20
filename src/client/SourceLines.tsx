import { useMemo, type ReactNode } from 'react'
import { createLowlight } from 'lowlight'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import yaml from 'highlight.js/lib/languages/yaml'
import ini from 'highlight.js/lib/languages/ini'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import scss from 'highlight.js/lib/languages/scss'
import markdown from 'highlight.js/lib/languages/markdown'
import bash from 'highlight.js/lib/languages/bash'
import java from 'highlight.js/lib/languages/java'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'

// Only include grammars used by workspace previews. Never infer a language from file contents.
const syntax = createLowlight({
  javascript, typescript, python, json, yaml, ini, xml, css, scss, markdown, bash, java, c, cpp, go, rust, sql,
})
syntax.registerAlias({ javascript: ['mjs', 'cjs', 'jsx'], typescript: ['mts', 'cts', 'tsx'], xml: ['vue', 'svelte'], markdown: ['mdx'] })

const languages = new Map<string, string>([
  ['js', 'JavaScript'], ['mjs', 'JavaScript'], ['cjs', 'JavaScript'], ['jsx', 'JavaScript JSX'],
  ['ts', 'TypeScript'], ['mts', 'TypeScript'], ['cts', 'TypeScript'], ['tsx', 'TypeScript JSX'],
  ['py', 'Python'], ['sh', 'Shell'], ['rs', 'Rust'], ['cpp', 'C++'], ['h', 'C'], ['go', 'Go'],
  ['java', 'Java'], ['htm', 'HTML'], ['yml', 'YAML'], ['md', 'Markdown'], ['mdx', 'MDX'],
  ['vue', 'Vue'], ['svelte', 'Svelte'],
])

export function fileInfo(path: string) {
  const extension = path.split('.').at(-1)?.toLowerCase() ?? ''
  const lang = /^[a-z0-9]{1,12}$/.test(extension) && path.includes('.') ? extension : ''
  return { lang, name: languages.get(lang) ?? (lang.toUpperCase() || 'Text') }
}

// Bound work on generated files, minified bundles and very long lines.
export function canFormat(text: string) {
  return text.length <= 65536 && !text.split('\n').some(line => line.length > 2048 || /^(?:\s*>){32}/.test(line))
}

type Token = ReturnType<typeof syntax.highlight>['children'][number]

function colorLines(text: string, lang: string): ReactNode[] {
  const plain = () => text.split('\n')
  if (!canFormat(text) || !syntax.registered(lang)) return plain()
  try {
    const lines: ReactNode[][] = [[]]
    // Preserve multiline scopes while keeping line numbers out of the selectable source.
    function visit(node: Token, scope = '') {
      if (node.type === 'element') {
        const classes = node.properties.className
        const style = Array.isArray(classes) ? classes.join(' ') : scope
        for (const child of node.children) visit(child, style)
      } else if (node.type === 'text') {
        node.value.split('\n').forEach((part, i) => {
          if (i) lines.push([])
          const line = lines.at(-1)!
          if (part) line.push(scope ? <span className={scope} key={line.length}>{part}</span> : part)
        })
      }
    }
    for (const child of syntax.highlight(lang, text).children) visit(child)
    return lines
  } catch {
    return plain()
  }
}

export function SourceLines({ text, lang, numbered = false }: { text: string; lang: string; numbered?: boolean }) {
  return useMemo(() => {
    if (text.length > 65536 || text.split('\n', 4001).length > 4000) return text
    const lines = colorLines(text, lang)
    return lines.flatMap((line, i) => [i ? '\n' : '', <span key={i} className={numbered ? 'cete_source_line' : undefined}
      data-number={numbered ? i + 1 : undefined}>{line}</span>])
  }, [text, lang, numbered])
}
