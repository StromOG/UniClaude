<#
.SYNOPSIS
    Uni-Claude PowerShell setup launcher.
#>
[CmdletBinding()]
param(
    [string]$Key = "",
    [switch]$WithPlaywright,
    [switch]$NoCommands,
    [switch]$NoAutostart
)
$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$SetupPs1 = Join-Path $RepoRoot "scripts\setup.ps1"

if (Test-Path $SetupPs1) {
    $psArgs = @()
    if ($Key) { $psArgs += @("-Key", $Key) }
    if ($WithPlaywright) { $psArgs += "-WithPlaywright" }
    & $SetupPs1 @psArgs
    $env:PATH = "$env:APPDATA\Python\Python313\Scripts;$env:USERPROFILE\.local\bin;$env:PATH"
    $env:SETUPTOOLS_SCM_PRETEND_VERSION = "0.1.0"
    Push-Location $RepoRoot
    try {
        uv tool install --editable . --force
    } finally {
        Pop-Location
    }
} else {
    & ([scriptblock]::Create((irm "https://raw.githubusercontent.com/StromOG/UniClaude/main/scripts/install.ps1")))
}

$uni = @("$env:USERPROFILE\.local\bin\uni.exe", (Join-Path $RepoRoot ".venv\Scripts\uni.exe")) | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($uni) {
    if (-not $NoCommands) { & $uni commands install }
    if (-not $NoAutostart) { & $uni autostart enable --mode silent }
    Write-Host "==> Ready! Run UniClaude.exe or `"$uni serve`"" -ForegroundColor Green
}
