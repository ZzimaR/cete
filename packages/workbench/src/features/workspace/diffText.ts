export type DiffRow = { kind: 'context' | 'add' | 'delete'; oldNo?: number; newNo?: number; text: string }

/** Read the text of a change back into numbered rows. A `note` row is a gap between changes or a remark. */
export function readDiff(text: string): (DiffRow | { kind: 'note'; text: string })[] {
  const rows: ReturnType<typeof readDiff> = []
  let oldNo: number | undefined, newNo: number | undefined, shift = 0
  for (const line of text.split('\n')) {
    const start = /^@@ L(\d+) .* @@$/.exec(line)
    if (start) {
      if (rows.length) rows.push({ kind: 'note', text: '' })
      oldNo = Number(start[1])
      newNo = Number.isNaN(shift) ? undefined : oldNo + shift
    } else if (line.startsWith('+ ')) {
      rows.push({ kind: 'add', newNo, text: line.slice(2) })
      shift++
      if (newNo) newNo++
    } else if (line.startsWith('- ')) {
      rows.push({ kind: 'delete', oldNo, text: line.slice(2) })
      shift--
      if (oldNo) oldNo++
    } else if (line) {
      // The middle of a long change is left out, so later numbers of the new file are unknown.
      rows.push({ kind: 'note', text: line })
      oldNo = newNo = undefined
      shift = NaN
    }
  }
  return rows
}
