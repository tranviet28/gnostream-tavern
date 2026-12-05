<#
.SYNOPSIS
    Deploys TavernStream packages (p/streammath then r/tavernstream) to Gno.land Onyx Testnet (onyx-1).
.DESCRIPTION
    Checks testnet ugnot balance on rpc.onyx.testnets.gno.land first.
    Requires a funded key in gnokey (faucet: https://faucet.gno.land).
    Never stores or hardcodes passphrases or mnemonics.
.EXAMPLE
    .\scripts\deploy-onyx.ps1
#>
param(
    [string]$GnokeyBin = $(if ($env:GNOKEY_BIN) { $env:GNOKEY_BIN } else { "D:\kiem_tien_ai\tools\bin\gnokey.exe" }),
    [string]$KeyHome   = $(if ($env:GNOKEY_HOME) { $env:GNOKEY_HOME } else { "D:\kiem_tien_ai\tools\gnokey-home" }),
    [string]$KeyName   = $(if ($env:GNOKEY_NAME) { $env:GNOKEY_NAME } else { "tranviet28_onyx" }),
    [string]$Namespace = "g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0",
    [string]$Remote    = "https://rpc.onyx.testnets.gno.land:443",
    [string]$ChainId   = "onyx-1",
    [string]$GasFee    = "1000000ugnot",
    [string]$GasWanted = "10000000"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

if (-not (Test-Path $GnokeyBin)) {
    throw "gnokey binary not found at $GnokeyBin"
}

Write-Host "Checking live Onyx Testnet ($ChainId) status & balance for $Namespace ..." -ForegroundColor Cyan
$status = Invoke-RestMethod -Uri "https://rpc.onyx.testnets.gno.land/status"
Write-Host ("  Network: {0} | Latest Height: {1}" -f $status.result.node_info.network, $status.result.sync_info.latest_block_height)

$balResp = Invoke-RestMethod -Uri ("https://rpc.onyx.testnets.gno.land/abci_query?path=%22bank/balances/{0}%22" -f $Namespace)
$rawVal = $balResp.result.response.ResponseBase.Value
$decoded = if ($rawVal) { [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($rawVal)) } else { "" }
Write-Host "  Balance query: $decoded"

if ([string]::IsNullOrWhiteSpace($decoded) -or $decoded -eq '""' -or $decoded -notmatch "ugnot") {
    Write-Host "`n[ACTION REQUIRED] Account $Namespace has 0 ugnot on onyx-1." -ForegroundColor Yellow
    Write-Host "  1. Open https://faucet.gno.land in your browser"
    Write-Host "  2. Paste address: $Namespace"
    Write-Host "  3. Complete reCAPTCHA & claim testnet GNOT, then re-run this script."
    exit 1
}

$pDir = Join-Path $RepoRoot "gno\p\streammath"
$rDir = Join-Path $RepoRoot "gno\r\tavernstream"

Write-Host "`n[1/2] Deploying pure package gno.land/p/$Namespace/streammath ..." -ForegroundColor Cyan
& $GnokeyBin maketx addpkg `
    -home $KeyHome `
    -pkgpath "gno.land/p/$Namespace/streammath" `
    -pkgdir $pDir `
    -gas-fee $GasFee `
    -gas-wanted $GasWanted `
    -chainid $ChainId `
    -remote $Remote `
    -broadcast `
    $KeyName

if ($LASTEXITCODE -ne 0) { throw "Failed to deploy p/streammath" }

Write-Host "`n[2/2] Deploying realm gno.land/r/$Namespace/tavernstream ..." -ForegroundColor Cyan
& $GnokeyBin maketx addpkg `
    -home $KeyHome `
    -pkgpath "gno.land/r/$Namespace/tavernstream" `
    -pkgdir $rDir `
    -gas-fee $GasFee `
    -gas-wanted $GasWanted `
    -chainid $ChainId `
    -remote $Remote `
    -broadcast `
    $KeyName

if ($LASTEXITCODE -ne 0) { throw "Failed to deploy r/tavernstream" }

Write-Host "`nDeployed cleanly to $ChainId!" -ForegroundColor Green
Write-Host "  gnoweb URL: https://onyx.testnets.gno.land/r/$Namespace/tavernstream"
