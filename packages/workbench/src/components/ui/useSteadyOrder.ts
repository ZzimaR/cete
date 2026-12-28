import { useLayoutEffect, useRef } from 'react'

/** Keep known rows in the order the user is looking at. New rows still take their natural place. */
export function holdOrder<T extends { id: string }>(rows: readonly T[], held: readonly string[]): T[] {
  const rank = new Map(held.map((id, index) => [id, index]))
  const known = rows.filter(row => rank.has(row.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
  let next = 0
  return rows.map(row => rank.has(row.id) ? known[next++]! : row)
}

/** Rows must not move under the pointer. A changed `intent`, such as a new pin or sort order, applies at once. */
export function useSteadyOrder<T extends { id: string }>(rows: readonly T[], hold: boolean, intent: string): T[] {
  const shown = useRef<{ intent: string; ids: string[] }>({ intent, ids: [] })
  const result = hold && shown.current.intent === intent ? holdOrder(rows, shown.current.ids) : [...rows]
  useLayoutEffect(() => { shown.current = { intent, ids: result.map(row => row.id) } })
  return result
}
