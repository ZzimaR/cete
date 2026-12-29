import type { WindowCommand } from '@cete/contracts/desktop.ts'

/** Passed by the system at sign-in, so the window stays closed until it is wanted. */
export const hiddenArgument = '--hidden'
export const commandArguments: Record<WindowCommand, string> = { new: '--new-session', settings: '--settings' }

/** What a second launch was started for, such as a task on the taskbar icon. */
export function commandFrom(argv: readonly string[]): WindowCommand | undefined {
  return (Object.keys(commandArguments) as WindowCommand[]).find(command => argv.includes(commandArguments[command]))
}

/** The file Linux desktops read at sign-in. Every argument is quoted the way the Desktop Entry format requires. */
export function autostartEntry(command: readonly string[]) {
  const quote = (value: string) => '"' + value.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%') + '"'
  return ['[Desktop Entry]', 'Type=Application', 'Name=Cete', 'Exec=' + command.map(quote).join(' '), 'Terminal=false', ''].join('\n')
}
