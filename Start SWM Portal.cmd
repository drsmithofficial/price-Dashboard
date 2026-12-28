@echo off
setlocal
cd /d "%~dp0"
node server/launch.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
if /i not "%~1"=="--no-browser" start "" "http://127.0.0.1:4317/dist/dashboard/index.html"
