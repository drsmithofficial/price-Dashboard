@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $url='http://127.0.0.1:4317/dist/dashboard/index.html'; function Test-SwmPortal { try { return (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 1).Content.Contains('SWM Rates Portal') } catch { return $false } }; if (-not (Test-SwmPortal)) { Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'server/app.mjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden; for ($i=0; $i -lt 30; $i++){ Start-Sleep -Milliseconds 300; if (Test-SwmPortal) { break } } }; if (-not (Test-SwmPortal)){ throw 'Could not start SWM. Check Node.js and port 4317.' }; Start-Process $url"
if errorlevel 1 pause
