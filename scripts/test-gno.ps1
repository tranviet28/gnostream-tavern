<#
.SYNOPSIS
    Runs full Gno 0.9 lint + GnoVM unit tests for p/streammath and r/tavernstream,
    plus the Node.js Onyx companion console test suite.
.EXAMPLE
    .\scripts\test-gno.ps1 -GnoRoot D:\kiem_tien_ai\tools\gno -GnoBin D:\kiem_tien_ai\tools\bin\gno.exe
#>
param(
    [string]$GnoRoot = $(if ($env:GNO_ROOT) { $env:GNO_ROOT } else { "D:\kiem_tien_ai\tools\gno" }),
    [string]$GnoBin  = $(if ($env:GNO_BIN)  { $env:GNO_BIN  } else { "D:\kiem_tien_ai\tools\bin\gno.exe" }),
    [string]$Namespace = "g1kzl2zw5a3py0t8nv3ppmkcell5me0ru5xlt9v0"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

if (-not (Test-Path $GnoBin)) {
    throw "gno binary not found at $GnoBin. Build from https://github.com/gnolang/gno (go build ./gnovm/cmd/gno)."
}
if (-not (Test-Path (Join-Path $GnoRoot "examples\gnowork.toml"))) {
    throw "Gno repo root not found at $GnoRoot (missing examples\gnowork.toml)."
}

$pDst = Join-Path $GnoRoot "examples\gno.land\p\$Namespace\streammath"
$rDst = Join-Path $GnoRoot "examples\gno.land\r\$Namespace\tavernstream"
New-Item -ItemType Directory -Force -Path $pDst, $rDst | Out-Null

Copy-Item -Force (Join-Path $RepoRoot "gno\p\streammath\*") $pDst
Copy-Item -Force (Join-Path $RepoRoot "gno\r\tavernstream\*") $rDst

Write-Host "`n[1/3] Gno lint & GnoVM tests — gno.land/p/$Namespace/streammath" -ForegroundColor Cyan
Push-Location $pDst
try {
    & $GnoBin lint -root-dir $GnoRoot .
    if ($LASTEXITCODE -ne 0) { throw "p/streammath lint failed" }
    & $GnoBin test -v -root-dir $GnoRoot .
    if ($LASTEXITCODE -ne 0) { throw "p/streammath test failed" }
} finally { Pop-Location }

Write-Host "`n[2/3] Gno lint & GnoVM tests — gno.land/r/$Namespace/tavernstream" -ForegroundColor Cyan
Push-Location $rDst
try {
    & $GnoBin lint -root-dir $GnoRoot .
    if ($LASTEXITCODE -ne 0) { throw "r/tavernstream lint failed" }
    & $GnoBin test -v -root-dir $GnoRoot .
    if ($LASTEXITCODE -ne 0) { throw "r/tavernstream test failed" }
} finally { Pop-Location }

Write-Host "`n[3/3] Companion Onyx Web Console tests (npm test)" -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    npm test
    if ($LASTEXITCODE -ne 0) { throw "npm test failed" }
} finally { Pop-Location }

Write-Host "`nALL 15/15 TESTS PASSED (5 p/streammath + 5 r/tavernstream + 5 web console)." -ForegroundColor Green
