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
      if (relative(ROOT, full).replaceAll('\\', '/') === 'packages/workbench/src/i18n') continue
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
  kind: 't' | 'localize'
  key: string
}

function extractKeys(filePath: string): FoundKey[] {
  const content = readFileSync(filePath, 'utf8')
  const rel = relative(ROOT, filePath).replaceAll('\\', '/')
  const kind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, kind)
  const found: FoundKey[] = []

  const record = (node: ts.Node, sourceKind: 't' | 'localize', key: string) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    found.push({ file: rel, line: line + 1, kind: sourceKind, key })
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

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const fn = node.expression.text
      if (fn === 't' && node.arguments.length >= 1) {
        const arg = node.arguments[0]!
        const lit = stringLiteralText(arg)
        if (lit !== undefined) {
          record(arg, 't', lit)
        } else if (ts.isConditionalExpression(arg)) {
          const whenTrue = stringLiteralText(arg.whenTrue)
          const whenFalse = stringLiteralText(arg.whenFalse)
          if (whenTrue !== undefined) record(arg.whenTrue, 't', whenTrue)
          if (whenFalse !== undefined) record(arg.whenFalse, 't', whenFalse)
        }
      } else if (fn === 'localize' && node.arguments.length >= 1) {
        walkLocalize(node.arguments[0]!)
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return found
}

const TARGET_FILES = [
  ...collectSourceFiles(join(ROOT, 'packages/workbench/src')),
  join(ROOT, 'apps/desktop/src/renderer/renderer.tsx'),
  AUTHORIZATION_FILE,
]

test('static t() and localize() source keys are English and exist in Chinese dictionaries', () => {
  const cjkKeys: string[] = []
  const missingZh: string[] = []
  const missingAuth: string[] = []

  for (const file of TARGET_FILES) {
    const isAuth = file === AUTHORIZATION_FILE
    for (const item of extractKeys(file)) {
      if (HAN.test(item.key)) {
        cjkKeys.push(`${item.file}:${item.line} (${item.kind}): ${JSON.stringify(item.key)}`)
      }
      if (isAuth) {
        if (!Object.hasOwn(zhAuthorization, item.key)) {
          missingAuth.push(`${item.file}:${item.line} (${item.kind}): ${JSON.stringify(item.key)}`)
        }
      } else if (!Object.hasOwn(zh, item.key)) {
        missingZh.push(`${item.file}:${item.line} (${item.kind}): ${JSON.stringify(item.key)}`)
      }
    }
  }

  assert.deepEqual(cjkKeys, [], `Found CJK characters in source i18n keys:\n${cjkKeys.join('\n')}`)
  assert.deepEqual(missingAuth, [], `Missing keys in zhAuthorization:\n${missingAuth.join('\n')}`)
  assert.deepEqual(missingZh, [], `Missing keys in zh dictionary:\n${missingZh.join('\n')}`)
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
