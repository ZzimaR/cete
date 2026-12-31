export type ShellName = 'pwsh' | 'bash'

/** Programs joined by pipes, each as its words. `after` says how it follows the one before it. */
export interface Pipeline { after?: ';' | '&&'; stages: string[][] }

const silenced = /^2>(?:&1|\/dev\/null|\$null)(?=[\s;|&]|$)/i

/**
 * Split a command line that means exactly what it says. Anything a shell would expand, substitute, redirect or
 * continue is refused as a whole, so what comes back is safe to compare with a list of known commands.
 */
export function parseCommand(command: string, shell: ShellName): Pipeline[] | undefined {
  // PowerShell reads typographic quotes as quotes.
  if (/[\x00-\x08\x0a-\x1f\x7f\u2018-\u201f\u2028\u2029]/.test(command)) return
  const plain = shell === 'pwsh' ? /^[\p{L}\p{N}_./:=@+^~%\\-]+/u : /^[\p{L}\p{N}_./:=@+^~%,-]+/u
  const pipelines: Pipeline[] = [{ stages: [[]] }]
  const words = () => pipelines.at(-1)!.stages.at(-1)!
  let rest = command.trim()
  while (rest) {
    const redirected = silenced.exec(rest)
    const operator = /^(?:;|&&|\|(?!\|))/.exec(rest)?.[0]
    if (redirected) rest = rest.slice(redirected[0].length)
    else if (operator) {
      if (!words().length) return
      if (operator === '|') pipelines.at(-1)!.stages.push([])
      else pipelines.push({ after: operator as ';' | '&&', stages: [[]] })
      rest = rest.slice(operator.length)
    } else {
      let word = ''
      let start = true
      while (rest && !/^[\s;|&]/.test(rest)) {
        const quoted = /^(?:'([^']*)'|"([^"$`]*)")/.exec(rest)
        const part = quoted ? quoted[1] ?? quoted[2]! : plain.exec(rest)?.[0]
        if (part === undefined || (quoted?.[2] !== undefined && shell === 'bash' && part.includes('\\'))) return
        if (!quoted && start && /^[~=@]/.test(part)) return
        word += part
        start = false
        rest = rest.slice(quoted ? quoted[0].length : part.length)
        // A doubled quote is an escaped quote in PowerShell.
        if (quoted && /^['"]/.test(rest)) return
      }
      // Nothing was read, so this is an operator that is not supported.
      if (start || word === '--%') return
      words().push(word)
    }
    rest = rest.trimStart()
  }
  if (pipelines.length > 1 && pipelines.at(-1)!.after === ';' && !words().length && pipelines.at(-1)!.stages.length === 1) pipelines.pop()
  return pipelines.every(pipeline => pipeline.stages.every(stage => stage.length)) ? pipelines : undefined
}

export interface TextView { files: string[]; change(text: string): string }

const onLines = (pick: (lines: string[]) => string[]) => (text: string) => {
  const lines = text.split('\n')
  if (!lines.at(-1)) lines.pop()
  return pick(lines).join('\n')
}
const first = (count: number) => onLines(lines => lines.slice(0, count))
const last = (count: number) => onLines(lines => count ? lines.slice(-count) : [])

/** Programs that print a file, or what a pipe gives them, whole or in part. */
export function textView(stage: readonly string[], shell: ShellName): TextView | undefined {
  const [name, ...args] = shell === 'pwsh' ? [stage[0]!.toLowerCase(), ...stage.slice(1)] : stage
  const view = (files: string[], change = (text: string) => text, limit = 1): TextView | undefined =>
    files.length <= limit && files.every(file => file && !file.startsWith('-')) ? { files, change } : undefined

  if (shell === 'pwsh' && ['get-content', 'gc', 'cat', 'type'].includes(name!)) {
    let change: TextView['change'] | undefined
    const files: string[] = []
    for (let i = 0; i < args.length; i++) {
      const option = args[i]!.toLowerCase()
      const count = /^\d+$/.test(args[i + 1] ?? '') ? Number(args[i + 1]) : undefined
      if (option === '-raw' || option === '-literalpath' || option === '-path') continue
      if (option === '-encoding' && /^utf-?8$/i.test(args[i + 1] ?? '')) { i++; continue }
      if (/^-(?:totalcount|head|first|tail|last)$/.test(option)) {
        if (count === undefined || change) return
        change = /^-(?:tail|last)$/.test(option) ? last(count) : first(count)
        i++
        continue
      }
      files.push(args[i]!)
    }
    return view(files, change)
  }
  if (shell === 'pwsh' && (name === 'select-object' || name === 'select')) {
    if (args.length === 4 && /^-skip$/i.test(args[0]!) && /^-first$/i.test(args[2]!) &&
      /^\d+$/.test(args[1]!) && /^\d+$/.test(args[3]!)) {
      const start = Number(args[1])
      return view([], onLines(lines => lines.slice(start, start + Number(args[3]))))
    }
    if (args.length !== 2 || !/^\d+$/.test(args[1]!)) return
    if (/^-first$/i.test(args[0]!)) return view([], first(Number(args[1])))
    if (/^-last$/i.test(args[0]!)) return view([], last(Number(args[1])))
    return
  }
  if (shell === 'pwsh' && name === 'out-string') return args.length ? undefined : view([])
  if (name === 'cat') {
    if (args[0] === '-n') return view(args.slice(1), onLines(lines => lines.map((line, i) => `${String(i + 1).padStart(6)}\t${line}`)))
    return view(args[0] === '--' ? args.slice(1) : args, undefined, 20)
  }
  if (name === 'head' || name === 'tail') {
    const joined = /^-(?:n)?(\d+)$/.exec(args[0] ?? '')?.[1]
    const count = joined ?? (args[0] === '-n' && /^\d+$/.test(args[1] ?? '') ? args[1] : undefined)
    const files = count === undefined ? args : args.slice(joined === undefined ? 2 : 1)
    return view(files, (name === 'head' ? first : last)(Number(count ?? 10)))
  }
  if (name === 'sed') {
    const range = args[0] === '-n' && /^(\d+)(?:,(\d+|\$))?p$/.exec(args[1] ?? '')
    if (!range || range[1] === '0') return
    return view(args.slice(2), onLines(lines => lines.slice(Number(range[1]) - 1, range[2] === '$' ? undefined : Number(range[2] ?? range[1]))))
  }
  if (name === 'wc' && args[0] === '-l') return view(args.slice(1), text => String(text.split('\n').length - (text.endsWith('\n') || !text ? 1 : 0)))
}
