import type { SkillInput, SkillRecord } from '@cete/contracts/types.ts'
import { CeteError } from '../errors.ts'
import type { SaveSkillInput } from '../store.ts'

function yamlEscape(val: string): string {
  const clean = val.replace(/\r?\n/g, ' ').trim()
  if (/[:#[\]{},&*!|>'"%@`]/.test(clean) || clean.startsWith('-') || clean.startsWith(' ')) {
    return JSON.stringify(clean)
  }
  return clean
}

function unquote(val: string): string {
  const trimmed = val.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    try {
      if (trimmed.startsWith('"')) return JSON.parse(trimmed) as string
    } catch {}
    return trimmed.slice(1, -1)
  }
  return trimmed
}

/**
 * Export a SkillRecord to a portable SKILL.md document with YAML frontmatter.
 */
export function exportSkillToMarkdown(skill: SkillRecord): string {
  const fm: string[] = ['---']
  fm.push(`name: ${yamlEscape(skill.name)}`)
  if (skill.description?.trim()) fm.push(`description: ${yamlEscape(skill.description)}`)
  if (skill.triggers && skill.triggers.length > 0) {
    fm.push('triggers:')
    for (const tr of skill.triggers) fm.push(`  - ${yamlEscape(tr)}`)
  }
  if (skill.tags && skill.tags.length > 0) {
    fm.push('tags:')
    for (const tag of skill.tags) fm.push(`  - ${yamlEscape(tag)}`)
  }
  if (skill.requiredTools && skill.requiredTools.length > 0) {
    fm.push('requiredTools:')
    for (const tool of skill.requiredTools) fm.push(`  - ${yamlEscape(tool)}`)
  }
  fm.push(`version: ${skill.version ?? 1}`)
  fm.push(`source: ${skill.source ?? 'manual'}`)
  fm.push('---')

  const body: string[] = [`# ${skill.name}`]
  if (skill.description?.trim()) {
    body.push(`\n## 适用场景\n${skill.description.trim()}`)
  }
  if (skill.inputs && skill.inputs.length > 0) {
    const lines = skill.inputs.map(i =>
      `- ${i.name}${i.required ? ' (必填)' : ''}${i.description ? `: ${i.description}` : ''}`,
    )
    body.push(`\n## 必要输入\n${lines.join('\n')}`)
  }
  body.push(`\n## 执行步骤\n${skill.instructions.trim()}`)
  if (skill.outputFormat?.trim()) {
    body.push(`\n## 输出格式\n${skill.outputFormat.trim()}`)
  }
  if (skill.validation && skill.validation.length > 0) {
    body.push(`\n## 验证要求\n${skill.validation.map(v => `- ${v}`).join('\n')}`)
  }

  return `${fm.join('\n')}\n\n${body.join('\n')}\n`
}

interface ParsedFrontmatter {
  scalars: Record<string, string>
  lists: Record<string, string[]>
  body: string
}

function parseFrontmatter(markdown: string): ParsedFrontmatter {
  const normalized = String(markdown ?? '').replace(/\r\n/g, '\n').trim()
  if (!normalized.startsWith('---\n')) {
    return { scalars: {}, lists: {}, body: normalized }
  }
  const endIdx = normalized.indexOf('\n---', 4)
  if (endIdx < 0) {
    return { scalars: {}, lists: {}, body: normalized }
  }
  const rawFm = normalized.slice(4, endIdx)
  const body = normalized.slice(endIdx + 4).replace(/^\s*\n/, '')
  const scalars: Record<string, string> = {}
  const lists: Record<string, string[]> = {}

  let activeListKey: string | null = null
  for (const rawLine of rawFm.split('\n')) {
    const line = rawLine.trimEnd()
    if (!line.trim() || line.trim().startsWith('#')) continue
    const listMatch = /^\s*-\s+(.+)$/.exec(line)
    if (listMatch && activeListKey) {
      const val = unquote(listMatch[1]!)
      if (val) {
        const arr = lists[activeListKey] ?? []
        arr.push(val)
        lists[activeListKey] = arr
      }
      continue
    }
    const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!kvMatch) continue
    const key = kvMatch[1]!
    const rest = kvMatch[2]!.trim()
    if (!rest) {
      activeListKey = key
      if (!lists[key]) lists[key] = []
      continue
    }
    activeListKey = null
    if (rest.startsWith('[') && rest.endsWith(']')) {
      const inner = rest.slice(1, -1).trim()
      lists[key] = inner ? inner.split(',').map(s => unquote(s)).filter(Boolean) : []
    } else {
      scalars[key] = unquote(rest)
    }
  }

  return { scalars, lists, body }
}

const KNOWN_SECTION_KEYS = new Set([
  '适用场景', 'when to use', 'description', '场景',
  '执行步骤', '执行流程', 'instructions', 'steps', '步骤',
  '输出格式', '输出内容', 'output format', 'output',
  '验证要求', '验证方式', 'validation', 'checks',
  '必要输入', '输入', 'inputs',
])

function parseMarkdownSections(body: string): { title?: string; sections: Map<string, string>; fallbackBody: string } {
  const lines = body.split('\n')
  let title: string | undefined
  const sections = new Map<string, string>()
  let currentKey: string | null = null
  let currentLines: string[] = []
  const preamble: string[] = []
  let activeFence: { char: '`' | '~'; len: number } | null = null

  const flush = () => {
    if (currentKey) {
      sections.set(currentKey, currentLines.join('\n').trim())
    }
    currentLines = []
  }

  for (const line of lines) {
    const trimmed = line.trimStart()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      const ch = marker[0] as '`' | '~'
      if (!activeFence) {
        activeFence = { char: ch, len: marker.length }
      } else if (activeFence.char === ch && marker.length >= activeFence.len && trimmed.slice(marker.length).trim() === '') {
        activeFence = null
      }
      if (currentKey) currentLines.push(line)
      else preamble.push(line)
      continue
    }

    if (!activeFence) {
      const h1 = /^#\s+(.+)$/.exec(line)
      if (h1 && !title) {
        title = h1[1]!.trim()
        continue
      }
      const h2 = /^##\s+(.+)$/.exec(line)
      if (h2) {
        const headingKey = h2[1]!.trim().toLowerCase()
        if (KNOWN_SECTION_KEYS.has(headingKey)) {
          flush()
          currentKey = headingKey
          continue
        }
      }
    }

    if (currentKey) currentLines.push(line)
    else preamble.push(line)
  }
  flush()

  return {
    title,
    sections,
    fallbackBody: preamble.join('\n').trim() || body.trim(),
  }
}

function parseBullets(text?: string): string[] {
  if (!text) return []
  return text
    .split('\n')
    .map(l => l.replace(/^\s*[-*•]\s+/, '').trim())
    .filter(Boolean)
}

function parseInputs(text?: string): SkillInput[] {
  return parseBullets(text).map(line => {
    const required = /\(必填\)|\(required\)/i.test(line)
    const stripped = line.replace(/\s*\((?:必填|required)\)\s*/gi, ' ').trim()
    const sep = stripped.search(/[:：]/)
    if (sep > 0) {
      return {
        name: stripped.slice(0, sep).trim().slice(0, 80),
        description: stripped.slice(sep + 1).trim().slice(0, 200),
        ...(required ? { required: true } : {}),
      }
    }
    return {
      name: stripped.slice(0, 80),
      ...(required ? { required: true } : {}),
    }
  }).filter(i => Boolean(i.name))
}

/**
 * Parse a SKILL.md document (with optional YAML frontmatter) into a SaveSkillInput.
 */
export function parseSkillMarkdown(markdown: string): SaveSkillInput {
  if (!markdown || !markdown.trim()) {
    throw new CeteError('SKILL.md 内容不能为空。', 'CETE_INVALID_ARGS')
  }
  const { scalars, lists, body } = parseFrontmatter(markdown)
  const { title, sections, fallbackBody } = parseMarkdownSections(body)

  const name = (scalars.name || title || '').trim().slice(0, 80)
  if (!name) {
    throw new CeteError('SKILL.md 缺少技能名称（请在 frontmatter 中提供 name 或以 "# 技能名称" 开头）。', 'CETE_INVALID_ARGS')
  }

  const pickSection = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const found = sections.get(k)
      if (found) return found
    }
    return undefined
  }

  const description = (
    scalars.description
    || pickSection('适用场景', 'when to use', 'description', '场景')
    || ''
  ).trim().slice(0, 200)

  const instructions = (
    pickSection('执行步骤', '执行流程', 'instructions', 'steps', '步骤')
    || fallbackBody
  ).trim()

  if (!instructions) {
    throw new CeteError('SKILL.md 缺少执行步骤或指令正文。', 'CETE_INVALID_ARGS')
  }

  const outputFormat = pickSection('输出格式', '输出内容', 'output format', 'output')
  const validation = parseBullets(pickSection('验证要求', '验证方式', 'validation', 'checks'))
  const inputs = parseInputs(pickSection('必要输入', '输入', 'inputs'))

  const triggers = lists.triggers ?? (scalars.triggers ? scalars.triggers.split(/[,，]/).map(s => s.trim()).filter(Boolean) : undefined)
  const tags = lists.tags ?? (scalars.tags ? scalars.tags.split(/[,，]/).map(s => s.trim()).filter(Boolean) : undefined)
  const requiredTools = lists.requiredTools ?? lists['required_tools']

  return {
    name,
    description,
    instructions,
    ...(triggers && triggers.length > 0 ? { triggers } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(inputs.length > 0 ? { inputs } : {}),
    ...(outputFormat ? { outputFormat } : {}),
    ...(validation.length > 0 ? { validation } : {}),
    ...(requiredTools && requiredTools.length > 0 ? { requiredTools } : {}),
    source: 'imported',
  }
}
