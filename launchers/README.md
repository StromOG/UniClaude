# Uni-Claude Windows Launchers

Clean, tiny native Windows `.exe` binaries (compiled directly with .NET Framework 4.x `csc.exe`, zero bloat) plus matching `.bat` wrappers.

## Executables (`.exe`)

| Launcher | What It Does |
| --- | --- |
| `UniClaude.exe` | Starts daemon silently (via `pythonw.exe`, zero console flash) and opens **UniClaude** in a sleek chromeless app window (`1280x820`, zero tabs/address bar). |
| `UniClaude-Silent.exe` | Starts the background daemon completely silently with no window at all. |
| `UniClaude-Tray.exe` | Launches the native Windows system tray companion (**Open UniClaude**, **Quick Popover**, **Free Hub**, **Auto-Start**, **Restart**, **Quit**). |
| `UniClaude-Setup.exe` | Dark GUI Setup & Repair Wizard (install dependencies, paste API key, enable slash commands, register auto-start). |

## Useful Flags

Pass any flag to `UniClaude.exe`:
- `--popover` — Open the compact floating **Quick Popover** (`390x560`).
- `--free-hub` — Open **Free Hub** (Token Pool, Bandit Weights, Cache, Forecast, Fusion) directly.
- `--restart` — Restart the background server cleanly.
- `--stop` — Stop the running server.

## Batch Wrappers (`.bat`)

- `UniClaude.bat` — Launches `UniClaude.exe`.
- `UniClaude-Silent.bat` — Launches `UniClaude-Silent.exe`.
- `UniClaude-Setup.bat` — Launches `UniClaude-Setup.exe`.
- `UniClaude-Status.bat` — Prints live `uni status`.
- `UniClaude-Stop.bat` — Stops the running daemon.

## Cross-Platform Scripts

macOS/Linux scripts and PowerShell helpers live cleanly inside `cross-platform/`.

## Rebuild All EXEs

```powershell
.\launchers\build.ps1
```
