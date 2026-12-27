<#
.SYNOPSIS
    Builds all native Windows executables in launchers/ using the built-in .NET C# compiler.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$LaunchersDir = $PSScriptRoot
$RepoRoot = (Resolve-Path (Join-Path $LaunchersDir "..")).Path
$IconPath = Join-Path $RepoRoot "src\uni_claude\assets\app-icon.ico"

$Csc = @(
    "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
    "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $Csc) {
    throw "Could not find .NET Framework v4.0 csc.exe compiler."
}

$IconFlag = if (Test-Path $IconPath) { "/win32icon:$IconPath" } else { "" }

Write-Host "==> Building UniClaude-Setup.exe..." -ForegroundColor Cyan
& $Csc /nologo /optimize+ /target:winexe $IconFlag `
    "/out:$(Join-Path $LaunchersDir 'UniClaude-Setup.exe')" `
    /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    (Join-Path $LaunchersDir "src\UniClaudeSetup.cs")
if ($LASTEXITCODE -ne 0) { throw "UniClaude-Setup.exe build failed." }

$LauncherTargets = @(
    "UniClaude.exe",
    "UniClaude-Silent.exe",
    "UniClaude-Tray.exe"
)

foreach ($Target in $LauncherTargets) {
    Write-Host "==> Building $Target..." -ForegroundColor Cyan
    & $Csc /nologo /optimize+ /target:winexe $IconFlag `
        "/out:$(Join-Path $LaunchersDir $Target)" `
        /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
        (Join-Path $LaunchersDir "src\UniClaudeLauncher.cs")
    if ($LASTEXITCODE -ne 0) { throw "$Target build failed." }
}

Write-Host "==> Built EXEs cleanly in $LaunchersDir" -ForegroundColor Green
Get-ChildItem $LaunchersDir -Filter "*.exe" | Sort-Object Name | Select-Object Name, Length
