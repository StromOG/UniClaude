<#
.SYNOPSIS
    Start Uni-Claude proxy & Admin UI from PowerShell.
#>
[CmdletBinding()]
param(
    [switch]$Silent,
    [switch]$Stop
)
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$uni = @("$env:USERPROFILE\.local\bin\uni.exe", (Join-Path $RepoRoot ".venv\Scripts\uni.exe"), "uni") | Where-Object {
    if ($_ -eq "uni") { return [bool](Get-Command uni -ErrorAction SilentlyContinue) }
    return (Test-Path $_)
} | Select-Object -First 1

if (-not $uni) {
    throw "uni executable not found. Run .\launchers\UniClaude-Setup.ps1 first."
}
if ($Stop) {
    & $uni stop
} elseif ($Silent) {
    & $uni autostart background
} else {
    & $uni serve
}
