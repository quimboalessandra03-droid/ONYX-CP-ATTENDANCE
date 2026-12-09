@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24, then run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing application dependencies...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist dist\index.html (
  echo Building the application...
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Open http://127.0.0.1:3000 in your browser.
call npm start
pause
