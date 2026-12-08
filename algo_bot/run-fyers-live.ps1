$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ConfigPath = Join-Path $ProjectRoot "algo_bot\fyers-live.local.json"
if (-not (Test-Path -LiteralPath $ConfigPath)) {
  throw "Missing $ConfigPath. Copy algo_bot\fyers-live.example.json to fyers-live.local.json first."
}

$Python = (Get-Command py -ErrorAction SilentlyContinue).Source
if (-not $Python) { $Python = (Get-Command python -ErrorAction SilentlyContinue).Source }
if (-not $Python) { throw "Python was not found. Install Python 3.11+ and the requirements first." }

Set-Location $ProjectRoot
& $Python -m algo_bot.fyers_live_bot --config $ConfigPath
