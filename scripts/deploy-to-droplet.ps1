param(
  [Parameter(Mandatory = $true)]
  [string]$HostIp,

  [string]$KeyPath = "$env:USERPROFILE\.ssh\fintech-quants",
  [string]$RemoteDir = "/opt/banknifty"
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Archive = Join-Path $env:TEMP "banknifty-deploy.tar.gz"

Set-Location $ProjectRoot

if (Test-Path -LiteralPath $Archive) {
  Remove-Item -Force -LiteralPath $Archive
}

tar `
  --exclude="./node_modules" `
  --exclude="./.next" `
  --exclude="./.git" `
  --exclude="./.pnpm-store" `
  --exclude="./algo_bot/config.local.json" `
  --exclude="./algo_bot/runtime.ui.json" `
  --exclude="./algo_bot/state.json" `
  --exclude="./dev-server*.log" `
  -czf $Archive .

ssh -i $KeyPath "root@$HostIp" "mkdir -p $RemoteDir"
scp -i $KeyPath $Archive "root@${HostIp}:/tmp/banknifty-deploy.tar.gz"
ssh -i $KeyPath "root@$HostIp" "tar -xzf /tmp/banknifty-deploy.tar.gz -C $RemoteDir && bash $RemoteDir/scripts/setup-droplet.sh $RemoteDir"

Write-Host ""
Write-Host "Deploy complete."
Write-Host "Start a tunnel with:"
Write-Host "ssh -i `"$KeyPath`" -L 3000:127.0.0.1:3000 root@$HostIp"
Write-Host "Then open: http://localhost:3000"
