<#
.SYNOPSIS
    One-step local project setup for Uni-Claude on Windows.
.DESCRIPTION
    Bootstraps uv (if missing), syncs the locked Python 3.14.10 environment,
    verifies the `uni` CLI, and optionally launches interactive key setup.
#>
[CmdletBinding()]
param(
    [switch]$WithPlaywright,
    [switch]$Interactive,
    [string]$Key = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

Write-Host "==> Uni-Claude Project Setup" -ForegroundColor Cyan

$uvCmd = Get-Command uv -ErrorAction SilentlyContinue
if (-not $uvCmd) {
    $fallbackScripts = Join-Path $env:APPDATA "Python\Python313\Scripts"
    if (Test-Path (Join-Path $fallbackScripts "uv.exe")) {
        $env:PATH = "$fallbackScripts;$env:PATH"
        $uvCmd = Get-Command uv -ErrorAction SilentlyContinue
    }
}
if (-not $uvCmd) {
    Write-Host "Installing uv package manager..." -ForegroundColor Yellow
    Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression
    $env:PATH = "$env:USERPROFILE\.local\bin;$env:PATH"
}

if (-not (Test-Path (Join-Path $RepoRoot ".git")) -and -not $env:SETUPTOOLS_SCM_PRETEND_VERSION) {
    $env:SETUPTOOLS_SCM_PRETEND_VERSION = "0.1.0"
}

Write-Host "==> Syncing Python 3.14 environment (.venv)..." -ForegroundColor Cyan
uv sync --locked

if ($WithPlaywright) {
    Write-Host "==> Installing Playwright Chromium for browser E2E checks..." -ForegroundColor Cyan
    uv run playwright install chromium
}

$uniExe = Join-Path $RepoRoot ".venv\Scripts\uni.exe"
if (-not (Test-Path $uniExe)) {
    throw "Expected CLI executable missing after sync: $uniExe"
}

Write-Host "==> Verified: $(& $uniExe --version)" -ForegroundColor Green

if ($Key) {
    & $uniExe setup --key $Key
} elseif ($Interactive) {
    & $uniExe setup
} else {
    Write-Host ""
    Write-Host "Next steps:" -ForegroundColor White
    Write-Host "  1) Configure a key in one paste:  .\.venv\Scripts\uni.exe setup --key <YOUR_API_KEY>"
    Write-Host "  2) Start proxy & Admin UI:        .\.venv\Scripts\uni.exe serve"
    Write-Host "  3) Check status anytime:          .\.venv\Scripts\uni.exe status"
}
