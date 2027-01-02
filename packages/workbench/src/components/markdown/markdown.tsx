import { linkedFile, type WorkspaceLinks } from './linkedFile.ts'
export { linkedFile, type WorkspaceLinks }
import { WebLink, WorkspaceLink } from './WorkspaceLink.tsx'
import { SourceLines } from './SourceLines.tsx'
import { Diagram } from '../diagram/Diagram.tsx'
import { Formula } from './math.tsx'
import { DISPLAY_MATH, INLINE_MATH, isFormula } from './mathRules.ts'
import { createMentionIndex } from '@cete/contracts/mentions.ts'
import { displayBotDescription, displayBotName, displayRosterName, t, useLocaleRefresh } from '../../i18n/index.ts'
import React, { createContext, useContext, useMemo, useState } from 'react'
import type { PublicBotRecord } from '@cete/contracts/types.ts'
import { BotAvatar } from '../avatars/avatars.tsx'
import { Icon } from '../ui/icons.tsx'

export async function copyCodeText(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

export interface BotMentionCtxValue extends ReturnType<typeof createMentionIndex<PublicBotRecord>> {
  workspace?: WorkspaceLinks
  byId: ReadonlyMap<string, PublicBotRecord>
  onSelect?: (id: string) => void
}

const EMPTY_MENTION: BotMentionCtxValue = { byId: new Map(), ...createMentionIndex<PublicBotRecord>([]) }
const BotMentionContext = typeof createContext === 'function'
  ? createContext<BotMentionCtxValue>(EMPTY_MENTION)
  : null

export function useBotMention(): BotMentionCtxValue {
  return BotMentionContext ? useContext(BotMentionContext) : EMPTY_MENTION
}

export function BotMentionProvider({
  bots,
  onSelectBot,
  children,
}: {
  bots: readonly PublicBotRecord[]
  onSelectBot?: (id: string) => void
  children: React.ReactNode
}) {
  const value = useMemo<BotMentionCtxValue>(() => {
    return {
      byId: new Map(bots.map(bot => [bot.id, bot])),
      ...createMentionIndex(bots),
      onSelect: onSelectBot,
    }
  }, [bots, onSelectBot])
  if (!BotMentionContext) return <>{children}</>
  return <BotMentionContext.Provider value={value}>{children}</BotMentionContext.Provider>
}

export function BotInlineChip({
  bot,
  onSelect,
  compact = false,
  avatarSize,
}: {
  bot: PublicBotRecord
  onSelect?: (id: string) => void
  compact?: boolean
  avatarSize?: number
}) {
  const kindLabel = bot.kind === 'room' ? t("Room") : bot.mode === 'agent' ? 'Agent' : 'Chat'
  const botDesc = displayBotDescription(bot)
  const desc = botDesc ? ` · ${botDesc}` : ''
  const name = displayRosterName(bot)
  const title = `${name} (${kindLabel}${desc})${onSelect ? t(" — Open session") : ''}`
  const content = (
    <>
      <BotAvatar
        preset={bot.avatarPreset}
        seed={bot.id}
        color={bot.avatarColor}
        letter={(bot.avatarEmoji ? t(bot.avatarEmoji) : '') || name.slice(0, 1)}
        size={avatarSize ?? (compact ? 14 : 16)}
        animate={false}
        className="cete_md_bot_avatar"
      />
      <span className="cete_md_bot_name">{name}</span>
    </>
  )
  if (onSelect) {
    return (
      <button
        type="button"
        className={`cete_md_bot_chip cete_md_bot_chip_btn${compact ? ' cete_md_bot_chip_compact' : ''}`}
        aria-label={t("Open session with {name}", { name })}
        title={title}
        onClick={(e) => {
          e.stopPropagation()
          onSelect(bot.id)
        }}
      >
        {content}
      </button>
    )
  }
  return (
    <span
      className={`cete_md_bot_chip${compact ? ' cete_md_bot_chip_compact' : ''}`}
      title={title}
    >
      {content}
    </span>
  )
}

function CodeBlock({ lang, code, action }: { lang: string; code: string; action?: React.ReactNode }) {
  const [wrap, setWrap] = useState(true)
  const [copied, setCopied] = useState(false)
  const onCopy = () => {
    void copyCodeText(code).then((ok) => {
      if (!ok) return
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="cete_code_block">
      <div className="cete_code_head">
        <span>{lang || 'text'}</span>
        {action}
        <button type="button" className="cete_icon_btn" aria-pressed={wrap} aria-label={t("Wrap lines")} title={t("Wrap lines")} onClick={() => setWrap(!wrap)}>
          <Icon name="wrap" size={14} />
        </button>
        <button type="button" className="cete_icon_btn" aria-label={copied ? t("Copied") : t("Copy")} title={copied ? t("Copied") : t("Copy")} onClick={onCopy}>
          <Icon name={copied ? 'check' : 'copy'} size={14} />
        </button>
      </div>
      <pre className="cete_code_pre" data-wrap={wrap}>
        <code><SourceLines text={code} lang={lang} /></code>
      </pre>
    </div>
  )
}

// Order matters: code spans first so markup inside them stays literal.
const CODE_SPAN = /(?<!`)(`+)(?!`)(.*?)(?<!`)\1(?!`)/
const TABLE_TOKENS = new RegExp(CODE_SPAN.source + '|' + /(?<!\\)\|/.source, 'g')
const MATH_TOKENS = new RegExp(CODE_SPAN.source + '|' + DISPLAY_MATH.source, 'g')
const INLINE_RE = new RegExp(CODE_SPAN.source + '|' + /\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?![*\w])|\[([^\]]+)\]\((<[^>]*>|[^)\s]+)\)|(https?:\/\/[^\s<>()\u3000-\u303f\uff00-\uffef]+[^\s<>().,;:!?'"\u3000-\u303f\uff00-\uffef])|(?<![A-Za-z0-9_-])((?:bot|room)-[a-z0-9]{6,20})(?![A-Za-z0-9_-])/.source + '|' + INLINE_MATH)

// Structured references keep their identity after a rename. Never rebind a deleted member by name.
export function MemberChip({ id, name }: { id?: string; name: string }) {
  const mention = useBotMention()
  const bot = id ? mention.byId.get(id) : undefined
  const label = displayBotName(id, name)
  return bot ? <BotInlineChip compact bot={bot} onSelect={mention.onSelect} /> : <span className="cete_missing_member" title={label}>{label}</span>
}

// Keep translated word order without converting a known identity into an @name lookup.
export function MemberLabel({ template, children }: { template: string; children: React.ReactNode }) {
  const [before, after] = template.split(/\{names?\}/)
  return <>{before}{children}{after}</>
}

export function MentionText({ text }: { text: string }) {
  return <>{renderPlainWithBotMentions(text, 'user', useBotMention(), true)}</>
}

function renderPlainWithBotMentions(
  segment: string,
  keyPrefix: string,
  mention: BotMentionCtxValue,
  compact = false,
): React.ReactNode[] {
  const matches = mention.matchNames(segment)
  if (!matches.length) return [segment]
  const out: React.ReactNode[] = []
  let offset = 0
  for (const { member, index, end } of matches) {
    out.push(segment.slice(offset, index), <BotInlineChip key={keyPrefix + '-' + index}
      bot={member} compact={compact} onSelect={mention.onSelect} />)
    offset = end
  }
  out.push(segment.slice(offset))
  return out
}

function renderProse(text: string, key: string, mention: BotMentionCtxValue) {
  const workspace = mention.workspace
  if (!workspace) return renderPlainWithBotMentions(text, key, mention)
  const out: React.ReactNode[] = []
  let offset = 0
  for (const match of text.matchAll(workspace.pattern)) {
    const file = linkedFile(workspace, match[0])
    if (!file) continue
    out.push(...renderPlainWithBotMentions(text.slice(offset, match.index), key + '-' + offset, mention),
      <WorkspaceLink key={key + '-file-' + match.index} room={workspace.room} file={file}>{file}</WorkspaceLink>)
    offset = match.index + match[0].length
  }
  out.push(...renderPlainWithBotMentions(text.slice(offset), key + '-' + offset, mention))
  return out
}

function renderInline(text: string, keyPrefix: string, mention: BotMentionCtxValue, links = true): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  let rest = text
  let idx = 0
  while (rest.length > 0) {
    const m = INLINE_RE.exec(rest)
    if (!m) {
      nodes.push(...renderProse(rest, `${keyPrefix}-t${idx++}`, mention))
      break
    }
    if (m.index > 0) {
      nodes.push(...renderProse(rest.slice(0, m.index), `${keyPrefix}-t${idx++}`, mention))
    }
    const k = `${keyPrefix}-${idx++}`
    if (m[1] !== undefined) {
      const codeText = m[2]!.replace(/^ (.*) $/, '$1')
      const matchedBot = mention.byId.get(codeText.trim())
      if (matchedBot) {
        nodes.push(<BotInlineChip key={k} bot={matchedBot} onSelect={mention.onSelect} />)
      } else {
        const file = linkedFile(mention.workspace, codeText)
        nodes.push(mention.workspace && file
          ? <WorkspaceLink key={k} room={mention.workspace.room} file={file}>{codeText}</WorkspaceLink>
          : <code key={k}>{codeText}</code>)
      }
    } else if (m[3] !== undefined || m[4] !== undefined) {
      nodes.push(<strong key={k}>{renderInline(m[3] ?? m[4]!, k, mention, links)}</strong>)
    } else if (m[5] !== undefined) {
      nodes.push(<del key={k}>{renderInline(m[5], k, mention, links)}</del>)
    } else if (m[6] !== undefined) {
      nodes.push(<em key={k}>{renderInline(m[6], k, mention, links)}</em>)
    } else if (m[7] !== undefined) {
      const href = m[8]!.replace(/^<|>$/g, '')
      // A URL used as the label must not create a second, competing link.
      const label = renderInline(m[7], k, EMPTY_MENTION, false)
      if (!links) nodes.push(...label)
      else if (/^https?:\/\//i.test(href)) {
        nodes.push(<WebLink key={k} href={href}>{label}</WebLink>)
      } else {
        const file = linkedFile(mention.workspace, href)
        nodes.push(mention.workspace && file
          ? <WorkspaceLink key={k} room={mention.workspace.room} file={file}>{label}</WorkspaceLink>
          : <span key={k} title={href}>{label}</span>)
      }
    } else if (m[9] !== undefined) {
      nodes.push(links ? <WebLink key={k} href={m[9]}>{m[9]}</WebLink> : m[9])
    } else if (m[10] !== undefined) {
      const matchedBot = mention.byId.get(m[10])
      if (matchedBot) {
        nodes.push(<BotInlineChip key={k} bot={matchedBot} onSelect={mention.onSelect} />)
      } else {
        nodes.push(m[10])
      }
    } else {
      const tex = m[11] ?? m[12]!
      if (m[11] !== undefined && !isFormula(tex)) {
        // Keep the first dollar as text and look for markup after it.
        nodes.push(m[0][0]!)
        rest = rest.slice(m.index + 1)
        continue
      }
      nodes.push(<Formula key={k} tex={tex} raw={m[0]} />)
    }
    rest = rest.slice(m.index + m[0].length)
  }
  return nodes
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const FENCE_RE = /^(`{3,}|~{3,})\s*([A-Za-z0-9_+.#-]*)/
const MAX_DEPTH = 8
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  // A pipe inside inline code belongs to that cell, just like an escaped pipe.
  const cells: string[] = []
  let offset = 0
  for (const match of s.matchAll(TABLE_TOKENS)) {
    if (match[1]) continue
    cells.push(s.slice(offset, match.index))
    offset = match.index + 1
  }
  cells.push(s.slice(offset))
  return cells.map(c => c.trim().replace(/\\\|/g, '|'))
}

type ListItem = { text: string; children: ListNode[] }
type ListNode = { ordered: boolean; start: number; items: ListItem[] }

function parseList(lines: string[], start: number, depth = 0): { node: ListNode; next: number } {
  const first = LIST_RE.exec(lines[start] ?? '')!
  const baseIndent = first[1]!.length
  const ordered = /\d/.test(first[2]!)
  const node: ListNode = { ordered, start: ordered ? parseInt(first[2]!, 10) : 1, items: [] }
  let i = start
  while (i < lines.length) {
    const line = lines[i] ?? ''
    const m = LIST_RE.exec(line)
    if (m) {
      const indent = m[1]!.length
      if (indent < baseIndent) break
      if (indent > baseIndent && node.items.length > 0 && depth < MAX_DEPTH) {
        const sub = parseList(lines, i, depth + 1)
        node.items[node.items.length - 1]!.children.push(sub.node)
        i = sub.next
        continue
      }
      if (/\d/.test(m[2]!) !== ordered && indent === baseIndent) break
      node.items.push({ text: m[3]!, children: [] })
      i += 1
      continue
    }
    // Lazy continuation line of the previous item.
    if (line.trim() !== '' && /^\s{2,}\S/.test(line) && node.items.length > 0) {
      node.items[node.items.length - 1]!.text += `\n${line.trim()}`
      i += 1
      continue
    }
    break
  }
  return { node, next: i }
}

/** A formula on its own lines can sit inside a paragraph or a list item. */
function renderMultiline(text: string, key: string, mention: BotMentionCtxValue): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let offset = 0
  // A code span may show the delimiters themselves.
  for (const match of text.matchAll(MATH_TOKENS)) {
    if (match[1]) continue
    const before = text.slice(offset, match.index).replace(/\n$/, '')
    if (before) out.push(...renderLines(before, key + '-' + offset, mention))
    out.push(<Formula key={key + '-math-' + match.index} display tex={match[3] ?? match[4]!} raw={match[0]} />)
    offset = match.index + match[0].length
  }
  const rest = offset ? text.slice(offset).replace(/^\n/, '') : text
  if (rest || !offset) out.push(...renderLines(rest, key + '-' + offset, mention))
  return out
}

function renderLines(text: string, key: string, mention: BotMentionCtxValue): React.ReactNode[] {
  return text.split('\n').map((ln, idx) => (
    <React.Fragment key={`${key}-${idx}`}>
      {idx > 0 ? <br /> : null}
      {renderInline(ln, `${key}-${idx}`, mention)}
    </React.Fragment>
  ))
}

function renderList(node: ListNode, key: string, mention: BotMentionCtxValue): React.ReactNode {
  const items = node.items.map((item, idx) => {
    const children = item.children.map((child, n) => renderList(child, `${key}-${idx}-c${n}`, mention))
    const task = !node.ordered ? /^\[([ xX])\]\s+([\s\S]*)$/.exec(item.text) : null
    if (task) {
      const checked = task[1]!.toLowerCase() === 'x'
      return (
        <li key={idx} className="cete_md_task">
          <input type="checkbox" checked={checked} readOnly aria-disabled="true" tabIndex={-1} aria-label={task[2]} />
          <span>{renderMultiline(task[2]!, `${key}-${idx}`, mention)}</span>
          {children}
        </li>
      )
    }
    return (
      <li key={idx}>
        {renderMultiline(item.text, `${key}-${idx}`, mention)}
        {children}
      </li>
    )
  })
  return node.ordered
    ? <ol key={key} start={node.start !== 1 ? node.start : undefined}>{items}</ol>
    : <ul key={key}>{items}</ul>
}

function isBlockStart(line: string, nextLine: string | undefined): boolean {
  const t = line.trim()
  return FENCE_RE.test(t)
    || /^(?:\$\$|\\\[)/.test(t)
    || /^#{1,6}\s+/.test(line)
    || /^>\s?/.test(line)
    || LIST_RE.test(line)
    || /^(-{3,}|\*{3,}|_{3,})$/.test(t)
    || (t.includes('|') && nextLine !== undefined && TABLE_SEP_RE.test(nextLine))
}

/**
 * Lightweight, XSS-safe Markdown renderer (pure React elements, zero HTML injection).
 */
function Markdown({ text, botMentions = true, workspace, depth = 0 }: { text: string; botMentions?: boolean; workspace?: WorkspaceLinks; depth?: number }) {
  const language = useLocaleRefresh()
  const context = BotMentionContext ? useContext(BotMentionContext) : EMPTY_MENTION
  const blocks = useMemo(() => {
    const mention = botMentions ? { ...context, workspace } : EMPTY_MENTION
    const out: React.ReactNode[] = []
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
    let i = 0
    let key = 0

    while (i < lines.length) {
      const line = lines[i] ?? ''
      const trimmed = line.trim()

      const fence = FENCE_RE.exec(trimmed)
      if (fence) {
        const marker = fence[1]!
        const codeLines: string[] = []
        i += 1
        while (i < lines.length) {
          const candidate = (lines[i] ?? '').trim()
          if (candidate.startsWith(marker) && /^(?:`+|~+)$/.test(candidate)) break
          codeLines.push(lines[i] ?? '')
          i += 1
        }
        const closed = i < lines.length
        if (closed) i += 1
        const lang = fence[2] || '', code = codeLines.join('\n')
        const block = <CodeBlock key={`b-${key}`} lang={lang} code={code} />
        // An unfinished block is still being written, so it stays code until its last line arrives.
        if (closed && /^mermaid$/i.test(lang) && code.trim()) out.push(<Diagram key={`b-${key}`} code={code} source={action => <CodeBlock lang={lang} code={code} action={action} />} />)
        else if (closed && /^math$/i.test(lang)) out.push(<Formula key={`b-${key}`} display tex={code} raw={code} />)
        else out.push(block)
        key += 1
        continue
      }

      const formula = /^(?:\$\$|\\\[)/.exec(trimmed)?.[0]
      if (formula) {
        const end = formula === '$$' ? '$$' : '\\]'
        let last = i
        const first = trimmed.slice(2)
        while (last + 1 < lines.length && !(last === i ? first : lines[last]!).includes(end)) last += 1
        const inner = last === i ? first : first + '\n' + lines.slice(i + 1, last + 1).join('\n')
        const at = inner.indexOf(end)
        // Text after the formula makes it part of a paragraph.
        if (at > 0 && !inner.slice(at + 2).trim()) {
          out.push(<Formula key={`b-${key++}`} display tex={inner.slice(0, at)} raw={formula + inner.slice(0, at) + end} />)
          i = last + 1
          continue
        }
      }

      if (trimmed === '') {
        i += 1
        continue
      }

      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        out.push(<hr key={`b-${key++}`} />)
        i += 1
        continue
      }

      const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (heading) {
        const level = Math.min(heading[1]!.length, 4)
        const content = renderInline(heading[2]!, `h-${key}`, mention)
        const Tag = (`h${level}`) as 'h1' | 'h2' | 'h3' | 'h4'
        out.push(<Tag key={`b-${key++}`}>{content}</Tag>)
        i += 1
        continue
      }

      if (/^>\s?/.test(line)) {
        const qLines: string[] = []
        while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) {
          qLines.push((lines[i] ?? '').replace(/^>\s?/, ''))
          i += 1
        }
        out.push(<blockquote key={`b-${key++}`}>{depth < MAX_DEPTH
          ? <SafeMarkdown botMentions={botMentions} workspace={workspace} text={qLines.join('\n')} depth={depth + 1} />
          : qLines.join('\n')}</blockquote>)
        continue
      }

      if (trimmed.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1] ?? '')) {
        const header = splitRow(line)
        const aligns = splitRow(lines[i + 1] ?? '').map((c) => {
          const l = c.startsWith(':'), r = c.endsWith(':')
          return l && r ? 'center' : r ? 'right' : l ? 'left' : undefined
        })
        i += 2
        const rows: string[][] = []
        while (i < lines.length && lines[i]!.includes('|') && !isBlockStart(lines[i]!, lines[i + 1])) {
          rows.push(splitRow(lines[i] ?? ''))
          i += 1
        }
        const k = key++
        out.push(
          <div key={`b-${k}`} className="cete_md_table">
            <table>
              <thead>
                <tr>{header.map((c, ci) => <th key={ci} style={{ textAlign: aligns[ci] }}>{renderInline(c, `t-${k}-h-${ci}`, mention)}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r, ri) => (
                  <tr key={ri}>
                    {header.map((_, ci) => <td key={ci} style={{ textAlign: aligns[ci] }}>{renderInline(r[ci] ?? '', `t-${k}-${ri}-${ci}`, mention)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        )
        continue
      }

      if (LIST_RE.test(line)) {
        const { node, next } = parseList(lines, i)
        out.push(renderList(node, `b-${key++}`, mention))
        i = next
        continue
      }

      const para: string[] = [line]
      i += 1
      while (i < lines.length && (lines[i] ?? '').trim() !== '' && !isBlockStart(lines[i] ?? '', lines[i + 1])) {
        para.push(lines[i] ?? '')
        i += 1
      }
      out.push(<p key={`b-${key++}`}>{renderMultiline(para.join('\n'), `p-${key}`, mention)}</p>)
    }
    return out
  }, [text, context, botMentions, workspace, depth, language])

  return <div className="cete_md">{blocks}</div>
}

export const SafeMarkdown = typeof React.memo === 'function' ? React.memo(Markdown) : Markdown
