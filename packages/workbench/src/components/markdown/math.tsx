import temml from 'temml'
import { createElement, useMemo, type ReactNode } from 'react'

interface Node {
  text?: string
  type?: string
  attributes?: Record<string, string | number | boolean>
  children?: Node[]
  classes?: string[]
  style?: Record<string, string>
}

/** Build elements from the parsed formula. No markup from a reply is ever inserted as HTML. */
function toElement(node: Node, key: number): ReactNode {
  if (node.text !== undefined) return node.text
  const children = node.children?.map(toElement) ?? []
  if (!node.type) return children
  // Links and references would let a formula point somewhere.
  const attributes = Object.fromEntries(Object.entries(node.attributes ?? {})
    .filter(([name]) => !/^(?:href|src|id|style|class|on)/i.test(name)).map(([name, value]) => [name, String(value)]))
  const className = node.classes?.filter(Boolean).join(' ')
  return createElement(node.type, { key, ...attributes, ...(className ? { className } : {}), ...(node.style ? { style: node.style } : {}) }, ...children)
}

/** A formula as native MathML. Text that is not valid TeX stays as it was written. */
export function Formula({ tex, display, raw }: { tex: string; display?: boolean; raw: string }) {
  const math = useMemo(() => {
    // Bound parsing of a pasted or unfinished expression independently of macro expansion.
    if (tex.length > 16_384) return undefined
    try {
      return toElement(temml.__renderToMathMLTree(tex, { displayMode: display, throwOnError: true, trust: false, maxExpand: 500, maxSize: [20, 200] }) as Node, 0)
    } catch { return undefined }
  }, [tex, display])
  if (!math) return <>{raw}</>
  return <span className={display ? 'cete_formula' : 'cete_inline_formula'}>{math}</span>
}
