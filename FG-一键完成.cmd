@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\veyr-fgu-install-autostart.ps1"
set "VEYR_EXIT=%ERRORLEVEL%"
if not "%VEYR_EXIT%"=="0" (
  echo.
  echo Fantasy Grounds 自动接线没有完成，错误码 %VEYR_EXIT%。
  pause
  exit /b %VEYR_EXIT%
)
echo.
echo Fantasy Grounds 自动接线已完成。
pause
