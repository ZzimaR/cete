# Run a disposable DSH Web process, with no persistent profile edits.
param(
  [ValidateSet('workload','warm','scrutiny','trust','repeat','adapt','selective','calibration','audit','audience','organize','challenge','competition','varied','synthesis','compound','feedback','boundaries','holdout','calendar','probes','revisions','base','followup','operations','history','contrast','lessons','transfer','continuity','retry-revision-2')]
  [string]$Part = 'base',
  [ValidateSet('A','B','C','D','E','F','phase1','phase2','phase3','phase4','phase5','phase6','phase7','phase8','phase9','phase10','phase11')]
  [string]$Stage = 'phase11'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$run = Join-Path $root ("evals/reports/memory-$Stage-$Part-" + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $run | Out-Null
$entry = (Join-Path $PSScriptRoot 'live.mjs').Replace('\','/') | ConvertTo-Json -Compress
$patch = Join-Path $run 'session.yml'
@"
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: deepseek-account
    model: deepseek-flash
- insert:
    - id: memory-eval
      name: $entry
"@ | Set-Content -LiteralPath $patch -Encoding utf8
Write-Output "Report directory $run"
$env:CETE_MEMORY_DISPOSABLE='1'
$env:CETE_MEMORY_RUN=$run
$env:CETE_MEMORY_PART=$Part
$env:CETE_MEMORY_STAGE=$Stage
try {
  dsh --profile web --patch $patch --host 127.0.0.1 --port 0 --no-open *> (Join-Path $run 'host.log')
  if ($LASTEXITCODE -ne 0) { throw "DSH run failed. Check the local host log." }
} finally {
  Remove-Item Env:CETE_MEMORY_DISPOSABLE,Env:CETE_MEMORY_RUN,Env:CETE_MEMORY_PART,Env:CETE_MEMORY_STAGE -ErrorAction SilentlyContinue
}
