@echo off
setlocal
set "UNI=%~dp0..\.venv\Scripts\uni.exe"
if not exist "%UNI%" set "UNI=%USERPROFILE%\.local\bin\uni.exe"
"%UNI%" stop
echo Uni-Claude stopped.
timeout /t 2 >nul
