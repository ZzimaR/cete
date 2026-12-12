import { displayBotName, t } from './i18n.ts'
import React, { createContext, useContext, useMemo, useState } from 'react'
import type { PublicBotRecord } from '../shared/types.ts'
import { BotAvatar } from './avatars.tsx'

async function copyCodeText(text: string): Promise<boolean> {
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

export interface BotMentionCtxValue {
  byId: ReadonlyMap<string, PublicBotRecord>
  byLowerName: ReadonlyMap<string, PublicBotRecord>
  nameRe: RegExp | null
  onSelect?: (id: string) => void
}

const EMPTY_BOT_MAP: ReadonlyMap<string, PublicBotRecord> = new Map()
const EMPTY_MENTION: BotMentionCtxValue = { byId: EMPTY_BOT_MAP, byLowerName: EMPTY_BOT_MAP, nameRe: null }
const BotMentionContext = typeof createContext === 'function'
  ? createContext<BotMentionCtxValue>(EMPTY_MENTION)
  : null

export function useBotMention(): BotMentionCtxValue {
  return BotMentionContext ? useContext(BotMentionContext) : EMPTY_MENTION
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildBotNameMentionRegex(bots: readonly PublicBotRecord[]): RegExp | null {
  const names = [...new Set(
    bots
      .map(b => b.name.trim())
      .filter(Boolean),
  )].sort((a, b) => b.length - a.length)
  if (names.length === 0) return null

  const parts = names.map((name) => {
    const escaped = escapeRegExp(name)
    if (name.length === 1) return '@' + escaped + '(?![a-zA-Z0-9_])'
    const startsAsciiWord = /^[A-Za-z0-9_]/.test(name)
    const endsAsciiWord = /[A-Za-z0-9_]$/.test(name)
    const rightBound = endsAsciiWord ? '(?![A-Za-z0-9_])' : ''
    if (startsAsciiWord) {
      return `(?:(?<![A-Za-z0-9_.+%-])@${escaped}${rightBound}|(?<![A-Za-z0-9_@])${escaped}${rightBound})`
    }
    return `@?${escaped}${rightBound}`
  })
  return new RegExp(`(${parts.join('|')})`, 'giu')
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
    const byId = new Map<string, PublicBotRecord>()
    const byLowerName = new Map<string, PublicBotRecord>()
    for (const b of bots) {
      byId.set(b.id, b)
      const lower = b.name.trim().toLowerCase()
      if (lower && !byLowerName.has(lower)) byLowerName.set(lower, b)
    }
    return {
      byId,
      byLowerName,
      nameRe: buildBotNameMentionRegex(bots),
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
}: {
  bot: PublicBotRecord
  onSelect?: (id: string) => void
  compact?: boolean
}) {
  const kindLabel = bot.kind === 'room' ? t("团队") : bot.mode === 'agent' ? 'Agent' : 'Chat'
  const desc = bot.description ? ` · ${bot.description}` : ''
  const name = displayBotName(bot.id, bot.name)
  const title = `${name}（${kindLabel}${desc}）${onSelect ? t(" — 点击前往对话") : ''}`
  const chipStyle = bot.avatarColor
    ? ({ '--cete-chip-c': bot.avatarColor } as React.CSSProperties)
    : undefined
  const content = (
    <>
      <BotAvatar
        preset={bot.avatarPreset}
        seed={bot.id}
        color={bot.avatarColor}
        letter={bot.avatarEmoji || bot.name.slice(0, 1)}
        size={compact ? 14 : 16}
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
        style={chipStyle}
        aria-label={t("打开 {name} 的对话", { name })}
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
      style={chipStyle}
      title={title}
    >
      {content}
    </span>
  )
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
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
        <button type="button" className="cete_code_copy" onClick={onCopy}>
          {copied ? t("已复制") : t("复制")}
        </button>
      </div>
      <pre className="cete_code_pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

// Order matters: code spans first so markup inside them stays literal.
const INLINE_RE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?![*\w])|\[([^\]]+)\]\((<[^>]*>|[^)\s]+)\)|(https?:\/\/[^\s<>()\u3000-\u303f\uff00-\uffef]+[^\s<>().,;:!?'"\u3000-\u303f\uff00-\uffef])|(?<![A-Za-z0-9_-])((?:bot|room)-[a-z0-9]{6,20})(?![A-Za-z0-9_-])/

function renderPlainWithBotMentions(
  segment: string,
  keyPrefix: string,
  mention: BotMentionCtxValue,
): React.ReactNode[] {
  if (!segment || !mention.nameRe) return [segment]
  const out: React.ReactNode[] = []
  const re = new RegExp(mention.nameRe.source, mention.nameRe.flags)
  let lastIndex = 0
  let hitIdx = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(segment)) !== null) {
    const raw = m[1] ?? m[0]
    const cleanName = raw.replace(/^@+/, '').trim().toLowerCase()
    const matchedBot = mention.byLowerName.get(cleanName)
    if (!matchedBot) continue
    if (m.index > lastIndex) out.push(segment.slice(lastIndex, m.index))
    out.push(<BotInlineChip key={`${keyPrefix}-m${hitIdx++}`} bot={matchedBot} onSelect={mention.onSelect} />)
    lastIndex = m.index + m[0].length
  }
  if (lastIndex === 0) return [segment]
  if (lastIndex < segment.length) out.push(segment.slice(lastIndex))
  return out
}

function renderInline(text: string, keyPrefix: string, mention: BotMentionCtxValue): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  let rest = text
  let idx = 0
  while (rest.length > 0) {
    const m = INLINE_RE.exec(rest)
    if (!m) {
      nodes.push(...renderPlainWithBotMentions(rest, `${keyPrefix}-t${idx++}`, mention))
      break
    }
    if (m.index > 0) {
      nodes.push(...renderPlainWithBotMentions(rest.slice(0, m.index), `${keyPrefix}-t${idx++}`, mention))
    }
    const k = `${keyPrefix}-${idx++}`
    if (m[1] !== undefined) {
      const codeText = m[2]!.replace(/^ (.*) $/, '$1')
      const trimmed = codeText.trim()
      const matchedBot = mention.byId.get(trimmed) ?? mention.byLowerName.get(trimmed.replace(/^@+/, '').toLowerCase())
      if (matchedBot) {
        nodes.push(<BotInlineChip key={k} bot={matchedBot} onSelect={mention.onSelect} />)
      } else {
        nodes.push(<code key={k}>{codeText}</code>)
      }
    } else if (m[3] !== undefined || m[4] !== undefined) {
      nodes.push(<strong key={k}>{renderInline(m[3] ?? m[4]!, k, mention)}</strong>)
    } else if (m[5] !== undefined) {
      nodes.push(<del key={k}>{renderInline(m[5], k, mention)}</del>)
    } else if (m[6] !== undefined) {
      nodes.push(<em key={k}>{renderInline(m[6], k, mention)}</em>)
    } else if (m[7] !== undefined) {
      const href = m[8]!.replace(/^<|>$/g, '')
      if (/^https?:\/\//i.test(href)) {
        nodes.push(<a key={k} href={href} target="_blank" rel="noreferrer">{renderInline(m[7], k, EMPTY_MENTION)}</a>)
      } else {
        // Local paths can't be opened from the web client; show them as a file reference.
        nodes.push(<span key={k} className="cete_md_ref" title={href}>{renderInline(m[7], k, mention)}</span>)
      }
    } else if (m[9] !== undefined) {
      nodes.push(<a key={k} href={m[9]} target="_blank" rel="noreferrer">{m[9]}</a>)
    } else if (m[10] !== undefined) {
      const matchedBot = mention.byId.get(m[10])
      if (matchedBot) {
        nodes.push(<BotInlineChip key={k} bot={matchedBot} onSelect={mention.onSelect} />)
      } else {
        nodes.push(m[10])
      }
    }
    rest = rest.slice(m.index + m[0].length)
  }
  return nodes
}

const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'))
}

type ListItem = { text: string; children: ListNode | null }
type ListNode = { ordered: boolean; start: number; items: ListItem[] }

function parseList(lines: string[], start: number): { node: ListNode; next: number } {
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
      if (indent > baseIndent && node.items.length > 0) {
        const sub = parseList(lines, i)
        node.items[node.items.length - 1]!.children = sub.node
        i = sub.next
        continue
      }
      if (/\d/.test(m[2]!) !== ordered && indent === baseIndent) break
      node.items.push({ text: m[3]!, children: null })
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

function renderMultiline(text: string, key: string, mention: BotMentionCtxValue): React.ReactNode[] {
  return text.split('\n').map((ln, idx) => (
    <React.Fragment key={idx}>
      {idx > 0 ? <br /> : null}
      {renderInline(ln, `${key}-${idx}`, mention)}
    </React.Fragment>
  ))
}

function renderList(node: ListNode, key: string, mention: BotMentionCtxValue): React.ReactNode {
  const items = node.items.map((item, idx) => {
    const task = !node.ordered ? /^\[([ xX])\]\s+([\s\S]*)$/.exec(item.text) : null
    if (task) {
      const checked = task[1]!.toLowerCase() === 'x'
      return (
        <li key={idx} className="cete_md_task">
          <input type="checkbox" checked={checked} readOnly tabIndex={-1} aria-hidden="true" />
          <span>{renderMultiline(task[2]!, `${key}-${idx}`, mention)}</span>
          {item.children ? renderList(item.children, `${key}-${idx}-c`, mention) : null}
        </li>
      )
    }
    return (
      <li key={idx}>
        {renderMultiline(item.text, `${key}-${idx}`, mention)}
        {item.children ? renderList(item.children, `${key}-${idx}-c`, mention) : null}
      </li>
    )
  })
  return node.ordered
    ? <ol key={key} start={node.start !== 1 ? node.start : undefined}>{items}</ol>
    : <ul key={key}>{items}</ul>
}

function isBlockStart(line: string, nextLine: string | undefined): boolean {
  const t = line.trim()
  return /^```/.test(t)
    || /^#{1,6}\s+/.test(line)
    || /^>\s?/.test(line)
    || LIST_RE.test(line)
    || /^(-{3,}|\*{3,}|_{3,})$/.test(t)
    || (t.includes('|') && nextLine !== undefined && TABLE_SEP_RE.test(nextLine))
}

/**
 * Lightweight, XSS-safe Markdown renderer (pure React elements, zero HTML injection).
 */
function Markdown({ text, botMentions = true }: { text: string; botMentions?: boolean }) {
  const context = BotMentionContext ? useContext(BotMentionContext) : EMPTY_MENTION
  const mention = botMentions ? context : EMPTY_MENTION
  const blocks = useMemo(() => {
    const out: React.ReactNode[] = []
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
    let i = 0
    let key = 0

    while (i < lines.length) {
      const line = lines[i] ?? ''
      const trimmed = line.trim()

      const fence = /^(```+|~~~+)\s*([A-Za-z0-9_+.#-]*)/.exec(trimmed)
      if (fence) {
        const marker = fence[1]!
        const codeLines: string[] = []
        i += 1
        while (i < lines.length && !(lines[i] ?? '').trim().startsWith(marker)) {
          codeLines.push(lines[i] ?? '')
          i += 1
        }
        if (i < lines.length) i += 1
        out.push(<CodeBlock key={`b-${key++}`} lang={fence[2] || ''} code={codeLines.join('\n')} />)
        continue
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
        out.push(<blockquote key={`b-${key++}`}><SafeMarkdown text={qLines.join('\n')} /></blockquote>)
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
        while (i < lines.length && (lines[i] ?? '').trim() !== '' && (lines[i] ?? '').includes('|')) {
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
  }, [text, mention])

  return <div className="cete_md">{blocks}</div>
}

export const SafeMarkdown = typeof React.memo === 'function' ? React.memo(Markdown) : Markdown
