@echo off
REM MediWish sandbox: one-click start for Windows. Needs Node.js 22.13 or newer (https://nodejs.org).
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split(\".\").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install version 22.13 or newer from https://nodejs.org.
  pause
  exit /b 1
)
if not exist .env copy .env.example .env >nul
start "" http://localhost:8080/
node --disable-warning=ExperimentalWarning server\index.js
pause
