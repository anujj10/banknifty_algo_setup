$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ConfigPath = Join-Path $ProjectRoot "algo_bot\config.local.json"

if (-not (Test-Path -LiteralPath $ConfigPath)) {
  throw "Missing config: $ConfigPath"
}

$PythonCandidates = @(
  "py",
  "python",
  "python3",
  "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
)

$PythonExe = $null
foreach ($Candidate in $PythonCandidates) {
  if ($Candidate -eq "py" -or $Candidate -eq "python" -or $Candidate -eq "python3") {
    $Resolved = Get-Command $Candidate -ErrorAction SilentlyContinue
    if ($Resolved) {
      $PythonExe = $Resolved.Source
      break
    }
  } elseif (Test-Path -LiteralPath $Candidate) {
    $PythonExe = $Candidate
    break
  }
}

if (-not $PythonExe) {
  throw "Python was not found. Install Python 3.11+ or add it to PATH."
}

Set-Location $ProjectRoot
& $PythonExe -m algo_bot.bot --config $ConfigPath
