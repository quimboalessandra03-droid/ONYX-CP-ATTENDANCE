@echo off
cd /d "%~dp0"
set "EVENT_NGROK=ngrok"
if exist ".tools\ngrok\ngrok.exe" (
  set "EVENT_NGROK=%~dp0.tools\ngrok\ngrok.exe"
  goto connectaccount
)
where ngrok >nul 2>nul
if errorlevel 1 (
  echo First install ngrok from https://ngrok.com/download/windows
  pause
  exit /b 1
)
:connectaccount
echo Create a FREE ngrok account at https://dashboard.ngrok.com/signup
echo Copy Your Authtoken from the ngrok dashboard, then paste it at the hidden prompt.
echo Your token stays on this computer. Do not send it in chat.
powershell -NoProfile -Command "$eventToken = Read-Host 'Paste your ngrok authtoken (hidden)' -AsSecureString; try { $eventCredential = New-Object System.Net.NetworkCredential('', $eventToken); if ([string]::IsNullOrWhiteSpace($eventCredential.Password)) { Write-Host 'No token entered.'; exit 1 }; & $env:EVENT_NGROK config add-authtoken $eventCredential.Password; exit $LASTEXITCODE } finally { $eventToken.Dispose(); $eventCredential = $null }"
if errorlevel 1 (
  echo Account connection did not finish. Check the token and try again.
) else (
  echo Account connected. You can now run Start Internet Access.cmd.
)
pause
