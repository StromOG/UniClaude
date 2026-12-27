# Launch Uni-Claude Studio as a sleek chromeless Windows-native app window.
$ErrorActionPreference = "SilentlyContinue"
$repoRoot = Split-Path -Parent $PSScriptRoot
$uniExe = Join-Path $env:USERPROFILE ".local\bin\uni.exe"
if (-not (Test-Path $uniExe)) { $uniExe = Join-Path $repoRoot ".venv\Scripts\uni.exe" }
$pyExe = Join-Path $repoRoot ".venv\Scripts\python.exe"

$healthy = $false
try {
  $h = Invoke-RestMethod -Uri "http://127.0.0.1:8082/health" -TimeoutSec 2
  if ($h.status -eq "healthy") { $healthy = $true }
} catch {}

if (-not $healthy) {
  $pyw = Join-Path (Split-Path -Parent $pyExe) "pythonw.exe"
  if (Test-Path $pyw) {
    Start-Process -FilePath $pyw -ArgumentList "-c","from uni_claude.cli.entrypoints import serve; serve(['--no-browser', '--auto-started'])" -WindowStyle Hidden
  } else {
    Start-Process -FilePath $uniExe -ArgumentList "serve","--no-browser" -WindowStyle Hidden
  }
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 350
    try {
      $h = Invoke-RestMethod -Uri "http://127.0.0.1:8082/health" -TimeoutSec 1
      if ($h.status -eq "healthy") { $healthy = $true; break }
    } catch {}
  }
}

if (-not $healthy) {
  Write-Error "Uni-Claude failed to start on http://127.0.0.1:8082. Check ~/.uni-claude/logs/server.log"
  exit 1
}

& $pyExe -c "from uni_claude.cli.desktop_window import open_native_app_window; open_native_app_window('http://127.0.0.1:8082/admin')"
