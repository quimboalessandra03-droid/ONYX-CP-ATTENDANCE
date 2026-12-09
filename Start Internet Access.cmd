@echo off
cd /d "%~dp0"
set "EVENT_NGROK=ngrok"
if exist ".tools\ngrok\ngrok.exe" (
  set "EVENT_NGROK=%~dp0.tools\ngrok\ngrok.exe"
  goto checkserver
)
where ngrok >nul 2>nul
if errorlevel 1 (
  echo Install the free ngrok app first:
  echo https://ngrok.com/download/windows
  echo Then connect your free ngrok account using its setup instructions.
  pause
  exit /b 1
)
:checkserver
powershell -NoProfile -Command "try { $eventHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 5; if ($eventHealth.service -ne 'onyx-attendance') { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo Start the attendance app using Start Attendance.cmd first.
  echo Leave that window open, then run this file again.
  pause
  exit /b 1
)
echo Keep this window and the attendance server running during the event.
echo Share the HTTPS Forwarding address shown below with the administration team.
echo Administrators and staff must sign in using their individual app accounts.
echo Press Ctrl+C here when you want to stop internet access.
"%EVENT_NGROK%" http http://127.0.0.1:3000 --inspect=false
pause
