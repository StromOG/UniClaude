@echo off
setlocal
set "UNI=%~dp0..\.venv\Scripts\uni.exe"
if not exist "%UNI%" set "UNI=%USERPROFILE%\.local\bin\uni.exe"
"%UNI%" status
echo.
pause
