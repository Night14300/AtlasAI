@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing the one needed package, this only happens once...
  call npm install --omit=dev --no-audit --no-fund
)
curl -s -o nul http://localhost:3000/api/whoami && (
  echo Atlas is already running. Opening it.
  start "" http://localhost:3000
  exit /b
)
node server.js --open
pause
