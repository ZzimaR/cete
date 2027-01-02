import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { zh } from '../packages/workbench/src/i18n/zh-strings.ts'
import { zhAuthorization } from '../packages/workbench/src/i18n/zh-authorization.ts'

const ROOT = process.cwd()
const HAN = /\p{Script=Han}/u
const CONTEXT_PREFIX = /^[a-z][a-z0-9_-]*::/
const NON_UI_LOCALIZE_KEYS = new Set(['id', 'mode', 'icon', 'tone', 'color', 'palette', 'sprite', 'background'])
const AUTHORIZATION_FILE = join(ROOT, 'apps/desktop/official/plans/chatgpt/authorization.ts')

function collectSourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      files.push(...collectSourceFiles(full))
    } else if (/\.(?:ts|tsx)$/.test(entry)) {
      files.push(full)
    }
  }
  return files
}

function placeholderSet(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]!))].sort()
}

function stringLiteralText(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }
  return undefined
}

function propertyNameText(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return undefined
}

interface FoundKey {
  file: string
  line: number
  kind: 't' | 'tFor' | 'localize' | 'notice'
  key: string
  params?: string[]
}

function parseSource(filePath: string) {
  const content = readFileSync(filePath, 'utf8')
  const rel = relative(ROOT, filePath).replaceAll('\\', '/')
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  return ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, kind)
}

function extractKeys(filePath: string, host = false): FoundKey[] {
  const sf = parseSource(filePath)
  const found: FoundKey[] = []
  const hostDisplayNotices = /packages\/core\/src\/(?:routes\/[^/]+|schedules|tasks\/delivery-audit)\.ts$/.test(sf.fileName)

  const record = (node: ts.Node, sourceKind: FoundKey['kind'], key: string, params?: string[]) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    found.push({ file: sf.fileName, line: line + 1, kind: sourceKind, key, params })
  }

  const walkLocalize = (node: ts.Node) => {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
      walkLocalize(node.expression)
      return
    }
    const lit = stringLiteralText(node)
    if (lit !== undefined) {
      record(node, 'localize', lit)
      return
    }
    if (ts.isArrayLiteralExpression(node)) {
      for (const elem of node.elements) walkLocalize(elem)
      return
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (!ts.isPropertyAssignment(prop)) continue
        const name = propertyNameText(prop.name)
        if (name && NON_UI_LOCALIZE_KEYS.has(name)) continue
        walkLocalize(prop.initializer)
      }
    }
  }

  function recordTemplate(arg: ts.Expression, fn: 't' | 'tFor' | 'notice', params?: string[]) {
    const lit = stringLiteralText(arg)
    if (lit !== undefined) record(arg, fn, lit, params)
    else if (ts.isConditionalExpression(arg)) {
      recordTemplate(arg.whenTrue, fn, params)
      recordTemplate(arg.whenFalse, fn, params)
    }
  }

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fn = node.expression.text
      // Core also uses notices to format tool results shown only to models. Only
      // check host templates when they have an explicit user-facing boundary.
      const throwsToClient = ts.isNewExpression(node.parent) && ts.isIdentifier(node.parent.expression) &&
        node.parent.expression.text === 'CeteError' && node.parent.arguments?.[0] === node
      if ((!host && (fn === 't' || fn === 'tFor')) || (fn === 'notice' && (!host || hostDisplayNotices || throwsToClient))) {
        const index = fn === 'tFor' ? 1 : 0
        const key = node.arguments[index]
        const params = node.arguments[index + 1]
        const names = params && ts.isObjectLiteralExpression(params) && params.properties.every(prop =>
          ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop))
          ? params.properties.flatMap(prop => (prop.name && propertyNameText(prop.name)) || []) : undefined
        if (key) recordTemplate(key, fn, names)
      } else if (!host && fn === 'localize' && node.arguments.length >= 1) {
        walkLocalize(node.arguments[0]!)
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return found
}

const WORKBENCH_FILES = collectSourceFiles(join(ROOT, 'packages/workbench/src')).filter(file => !file.endsWith('.data.ts'))
const TARGET_FILES = [
  ...WORKBENCH_FILES,
  ...collectSourceFiles(join(ROOT, 'apps/desktop/src')),
  AUTHORIZATION_FILE,
]
const HOST_FILES = ['packages/contracts/src', 'packages/core/src'].flatMap(dir => collectSourceFiles(join(ROOT, dir)))

test('static UI source keys are English, translated, and receive all supplied placeholders', () => {
  const cjkKeys: string[] = []
  const missingZh: string[] = []
  const missingAuth: string[] = []
  const badParams: string[] = []

  for (const file of [...TARGET_FILES, ...HOST_FILES]) {
    const isAuth = file === AUTHORIZATION_FILE
    for (const item of extractKeys(file, HOST_FILES.includes(file))) {
      const location = `${item.file}:${item.line} (${item.kind}): ${JSON.stringify(item.key)}`
      if (HAN.test(item.key)) {
        cjkKeys.push(location)
      }
      if (isAuth) {
        if (!Object.hasOwn(zhAuthorization, item.key)) {
          missingAuth.push(location)
        }
      } else if (!Object.hasOwn(zh, item.key)) {
        missingZh.push(location)
      }
      if (item.params && placeholderSet(item.key).some(name => !item.params!.includes(name))) badParams.push(location)
    }
  }

  assert.deepEqual(cjkKeys, [], `Found CJK characters in source i18n keys:\n${cjkKeys.join('\n')}`)
  assert.deepEqual(missingAuth, [], `Missing keys in zhAuthorization:\n${missingAuth.join('\n')}`)
  assert.deepEqual(missingZh, [], `Missing keys in zh dictionary:\n${missingZh.join('\n')}`)
  assert.deepEqual(badParams, [], `Static calls omit required interpolation parameters:\n${badParams.join('\n')}`)
})

test('merged Chinese dictionaries define each source key only once', () => {
  const dir = join(ROOT, 'packages/workbench/src/i18n')
  const definitions = new Map<string, string>()
  const duplicates: string[] = []
  for (const filename of readdirSync(dir).filter(name => /^zh-.*\.ts$/.test(name) && name !== 'zh-authorization.ts')) {
    const sf = parseSource(join(dir, filename))
    const visit = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
        for (const field of node.initializer.properties) {
          if (!ts.isPropertyAssignment(field)) continue
          const key = propertyNameText(field.name)
          if (!key) continue
          const line = sf.getLineAndCharacterOfPosition(field.getStart(sf)).line + 1
          const location = `${filename}:${line}`
          const previous = definitions.get(key)
          if (previous) duplicates.push(`${JSON.stringify(key)} in ${previous} and ${location}`)
          else definitions.set(key, location)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  assert.deepEqual(duplicates, [], `Duplicate translation keys:\n${duplicates.join('\n')}`)
})

test('Workbench JSX uses translation for prose and known UI labels', () => {
  const untranslated: string[] = []
  const attributes = new Set(['aria-label', 'aria-description', 'label', 'placeholder', 'title', 'alt'])
  for (const file of WORKBENCH_FILES.filter(name => name.endsWith('.tsx'))) {
    const sf = parseSource(file)
    const record = (node: ts.Node, value: string, placeholder = false) => {
      const text = value.trim().replace(/\s+/g, ' ')
      const known = Object.hasOwn(zh, text) && zh[text] !== text
      const prose = !placeholder && (/^\p{L}[\p{L}\s-]+\s+\p{Ll}[\p{L}\s.!?]+$/u.test(text) || HAN.test(text))
      if (!known && !prose) return
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
      untranslated.push(`${sf.fileName}:${line}: ${JSON.stringify(text)}`)
    }
    const visit = (node: ts.Node) => {
      if (ts.isJsxText(node)) record(node, node.text)
      if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && attributes.has(node.name.getText(sf))) {
        record(node, node.initializer.text, node.name.getText(sf) === 'placeholder')
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  assert.deepEqual(untranslated, [], `Untranslated JSX copy:\n${untranslated.join('\n')}`)
})

test('zh and zhAuthorization entries preserve placeholders and valid context prefixes', () => {
  const dictionaries: Array<[string, Record<string, string>]> = [
    ['zh', zh],
    ['zhAuthorization', zhAuthorization],
  ]
  const placeholderMismatches: string[] = []
  const badValuePrefixes: string[] = []
  const badKeyPrefixes: string[] = []

  for (const [dictName, dict] of dictionaries) {
    for (const [key, value] of Object.entries(dict)) {
      const keyVars = placeholderSet(key)
      const valVars = placeholderSet(value)
      if (keyVars.join(',') !== valVars.join(',')) {
        placeholderMismatches.push(
          `${dictName}: ${JSON.stringify(key)} has {${keyVars.join(', ')}} vs ${JSON.stringify(value)} has {${valVars.join(', ')}}`,
        )
      }
      if (CONTEXT_PREFIX.test(value)) {
        badValuePrefixes.push(`${dictName}: value for ${JSON.stringify(key)} has ctx prefix: ${JSON.stringify(value)}`)
      }
      if (key.includes('::') && !CONTEXT_PREFIX.test(key)) {
        badKeyPrefixes.push(`${dictName}: malformed ctx prefix in key ${JSON.stringify(key)}`)
      }
    }
  }

  assert.deepEqual(placeholderMismatches, [], `Placeholder mismatches:\n${placeholderMismatches.join('\n')}`)
  assert.deepEqual(badValuePrefixes, [], `Values must not have ctx:: prefixes:\n${badValuePrefixes.join('\n')}`)
  assert.deepEqual(badKeyPrefixes, [], `Malformed ctx:: prefixes in keys:\n${badKeyPrefixes.join('\n')}`)
})
