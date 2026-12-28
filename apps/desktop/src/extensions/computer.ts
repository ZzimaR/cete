import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

export interface WindowTarget {
  executable: string
  title: string
  buttons: string[]
}

// The script is fixed. Only data is passed through the environment.
// Use the accessibility tree rather than global keystrokes or screen coordinates.
const automation = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$target = ConvertFrom-Json -InputObject $env:CETE_UI_TARGET
$windows = @(Get-Process | Where-Object {
  $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowTitle -ceq $target.title -and $_.Path -eq $target.executable
})
if ($windows.Count -ne 1) { throw 'Ambiguous or missing window' }
$owner = $windows[0]
$root = [System.Windows.Automation.AutomationElement]::FromHandle($owner.MainWindowHandle)
if ($root.Current.ProcessId -ne $owner.Id -or $root.Current.Name -cne $target.title) { throw 'Window changed' }
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$controls = @()
$selected = @()
foreach ($item in $all) {
  $info = $item.Current
  if ($info.ProcessId -ne $owner.Id -or $info.IsPassword -or $info.IsOffscreen -or !$info.IsEnabled) { continue }
  $kind = $info.ControlType.ProgrammaticName
  if ($kind -notin @('ControlType.Text','ControlType.Button','ControlType.TabItem','ControlType.CheckBox')) { continue }
  if ($controls.Count -lt 100 -and $info.Name) {
    $controls += @{ name = $info.Name.Substring(0, [Math]::Min($info.Name.Length, 160)); type = $kind }
  }
  if ($target.button -and $kind -eq 'ControlType.Button' -and $info.Name -ceq $target.button) { $selected += $item }
}
if ($target.button) {
  if ($selected.Count -ne 1 -or $root.Current.Name -cne $target.title) { throw 'Button unavailable' }
  $button = $selected[0]
  if ($button.Current.Name -cne $target.button -or $button.Current.ProcessId -ne $owner.Id) { throw 'Control changed' }
  $pattern = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
  $pattern.Invoke()
  Write-Output 'Invoked'
} else {
  ConvertTo-Json -Compress -Depth 3 -InputObject $controls
}
`

export async function controlWindow(target: WindowTarget, button: string | undefined, signal: AbortSignal) {
  if (process.platform !== 'win32' || !process.env.SystemRoot || (button !== undefined && !target.buttons.includes(button))) {
    throw Error('Window action unavailable')
  }
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const { stdout } = await promisify(execFile)(shell, [
    '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(automation, 'utf16le').toString('base64'),
  ], {
    windowsHide: true, signal, timeout: 15000, maxBuffer: 128 * 1024,
    env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.SystemRoot, TEMP: process.env.TEMP,
      TMP: process.env.TMP, CETE_UI_TARGET: JSON.stringify({ title: target.title, executable: target.executable, button }) },
  })
  return stdout.trim()
}
