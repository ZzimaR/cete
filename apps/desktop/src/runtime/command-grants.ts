import { parseCommand, textView, type ShellName } from './command-line.ts'
import { gitView } from './git-view.ts'

/** Removes, publishes or rewrites something, or carries a program of its own. An earlier yes says nothing about the next time. */
const alwaysAsk = new RegExp([
  String.raw`(?:^|[\s;&|({"'\\/])(?:rm|rmdir|rd|ri|del|erase|unlink|shred|remove-item|clear-content|format-volume|mkfs\S*|diskpart|shutdown|sudo|doas|runas)(?:\.exe)?(?=$|[\s;&|)}"'])`,
  String.raw`\bgit\b[^;&|]*\s(?:push|reset|clean|checkout|restore|rebase|rm|filter-branch|update-ref|gc|config)(?=$|[\s;&|])`,
  String.raw`\bgit\b[^;&|]*\s(?:--amend|--force\S*|-D|--delete|drop|clear)(?=$|[\s;&|=])`,
  String.raw`\b(?:npm|pnpm|yarn|bun|npx|bunx|cargo|gh|docker|podman|twine|vercel|netlify|wrangler|firebase|kubectl|helm|terraform|make|poetry|uv)\b[^;&|]*(?:\s|\w[:_-])(?:publish|unpublish|deploy|release|upload|push|apply|destroy)(?=$|[\s:;&|_-])`,
  String.raw`(?:^|[\s;&|({"'\\/])(?:node|bun|deno|python[\d.]*|py|ruby|perl|php|pwsh|powershell|cmd|bash|sh|zsh)(?:\.exe)?["']?\s(?:[^;&|]*\s)?(?:-e|-p|-pe|--eval(?:=.*)?|--print|-r|-c|-lc|-ec|-command|-enc\w*|-ec|/c|/k|eval)(?=$|\s)`,
  String.raw`(?:^|[\s;&|({])(?:iex|invoke-expression|eval)(?=\s)`,
].join('|'), 'i')

const outside = /(?:^|[\\/=:]|^-\w+)\.\.(?:[\\/]|$)|^[\\/]|[=:][\\/]|^-\w[\\/]|(?:^|=)[a-z]:|^~|[=:]~/i
/** Runs text from the command line, or moves the work to another folder or settings file. */
const redirects = /^(?:-[eCc]|-r|--?(?:eval|print|exec|toolexec|command|call|dir|cwd|prefix|directory|project|file|config|configfile|manifest-path|rootdir|root|require|import|loader|experimental-loader|registry|userconfig|globalconfig|init-script|script-shell)(?:[=.].*)?)$/i
const contained = (args: string[]) => args.every(arg => !outside.test(arg) && !redirects.test(arg))

const scripts = /^(?:test|build|lint|typecheck|type-check|check|format|fmt|coverage)(?::[\w.-]+)?$/
const checkers = /^(?:tsc|vue-tsc|eslint|vitest|jest|mocha|prettier|biome|oxlint)$/

function checker([name, ...args]: string[]) {
  if (!name || !checkers.test(name) || !contained(args)) return
  // Looking and rewriting are different things to agree to.
  if (args.some(arg => /^(?:-w|-u|--fix-\S+|--update\S*|--unsafe)$/.test(arg) && !(name === 'tsc' && arg === '-w'))) return
  const rewrites = args.find(arg => arg === '--fix' || arg === '--write')
  return [name, ...rewrites ? [rewrites] : []].join(' ')
}

function packageManager(name: string, args: string[]) {
  while (/^(?:-s|--silent|-r|--recursive|--filter)$/.test(args[0] ?? '')) {
    const filtered = args[0] === '--filter'
    if (filtered && outside.test(args[1] ?? '')) return
    args = args.slice(filtered ? 2 : 1)
  }
  const [action = '', ...rest] = args
  if (action === 'exec') {
    const tool = checker(rest[0] === '--' ? rest.slice(1) : rest)
    return tool && `${name} exec ${tool}`
  }
  if (/^(?:install|i|ci)$/.test(action)) {
    const plain = rest.every(arg => /^--(?:frozen-lockfile|prefer-offline|offline|ignore-scripts|no-audit|no-fund)$/.test(arg))
    return plain ? `${name} ${action === 'i' ? 'install' : action}` : undefined
  }
  const named = action === 'run' || action === 'run-script'
  const script = action === 't' ? 'test' : named ? rest[0] ?? '' : action
  if (!(named ? /^[\w][\w:.-]*$/ : scripts).test(script) || !contained(named ? rest.slice(1) : rest)) return
  if (named && rest.slice(1).some(arg => /^--(?:fix|write)$/.test(arg))) return
  return script === 'test' ? `${name} test` : `${name} run ${script}`
}

const builders: Record<string, RegExp> = {
  cargo: /^(?:test|build|check|clippy|fmt)$/,
  go: /^(?:test|build|vet|fmt)$/,
  dotnet: /^(?:test|build|restore)$/,
  gradle: /^(?:test|build|check)$/,
  './gradlew': /^(?:test|build|check)$/,
  mvn: /^(?:test|compile|package|verify)$/,
}

function gitChange([action, ...args]: string[]) {
  if (action === 'add') return contained(args) ? 'git add' : undefined
  if (action === 'commit') {
    for (let i = 0; i < args.length; i++) {
      if (/^-a?m$/.test(args[i]!)) i++
      else if (!/^(?:-a|-q|-s|--all|--quiet|--signoff|--message=.*)$/s.test(args[i]!)) return
    }
    return 'git commit'
  }
  if (action === 'fetch') return args.every(arg => /^(?:--(?:all|prune|tags|quiet)|-[pq]|[A-Za-z][\w-]*)$/.test(arg)) ? 'git fetch' : undefined
}

function kindOf([program, ...args]: string[]): string | undefined {
  if (!program) return
  const view = gitView([program, ...args])
  if (view) return view.command !== 'grep' && contained([...view.operands, ...view.paths]) ? `git ${view.command}` : undefined
  if (program === 'git') return gitChange(args)
  if (/^(?:npm|pnpm|yarn|bun)$/.test(program)) return packageManager(program, args)
  if (program === 'npx') {
    const tool = checker(args)
    return tool && `npx ${tool}`
  }
  if (program === 'node') {
    const at = args.indexOf('--test')
    const before = args.slice(0, at)
    return at >= 0 && before.every(arg => /^--(?:experimental-[\w-]+|enable-source-maps|no-warnings)$/.test(arg)) &&
      contained(args) && !args.includes('-p') ? 'node --test' : undefined
  }
  if (/^(?:python3?|py)$/.test(program) && args[0] === '-m' && /^(?:pytest|unittest|mypy)$/.test(args[1] ?? '')) {
    return contained(args.slice(2)) ? `${program} -m ${args[1]}` : undefined
  }
  if (program === 'pytest' || program === 'mypy') return contained(args) ? program : undefined
  if (Object.hasOwn(builders, program)) {
    // dotnet names a build flavor with -c.
    return builders[program]!.test(args[0] ?? '') && contained(program === 'dotnet' ? args.filter(arg => arg !== '-c') : args) && !args.includes('--fix') ? `${program} ${args[0]}` : undefined
  }
  if (program === 'make') return args.length < 2 && args.every(arg => /^[A-Za-z][\w.-]*$/.test(arg)) ? ['make', ...args].join(' ') : undefined
  return checker([program, ...args])
}

/**
 * What a yes for the whole session covers. Everyday checks count as one kind whatever they are pointed at inside
 * the folder, shown with a closing ellipsis. Any other command is remembered word for word, and some never are.
 */
export function rememberFor(command: string, shell: ShellName): string | undefined {
  const [pipeline, ...others] = parseCommand(command, shell) ?? []
  const [first, ...filters] = pipeline?.stages ?? []
  const literal = first && !others.length && filters.every(stage => textView(stage, shell)?.files.length === 0) &&
    // Windows PowerShell passes these on as something else.
    !first.some(word => !word || word.includes('"') || word.endsWith('\\'))
  const kind = literal ? kindOf(first) : undefined
  // A commit message may name anything, and a commit can be undone.
  if (kind === 'git commit' || !alwaysAsk.test(command)) return kind ? kind + ' …' : command
}
