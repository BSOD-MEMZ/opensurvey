@echo off
rem OpenSurvey local dev launcher (double-click friendly).
rem   dev.cmd            start Mongo + server + web, open browser
rem   dev.cmd -Memory    in-memory Mongo instead of persistent
rem   dev.cmd -ServerOnly / -WebOnly / -NoBrowser
rem   dev.cmd -Stop      stop everything this script started
setlocal
where pwsh >nul 2>nul
if %errorlevel%==0 (
    pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev.ps1" %*
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev.ps1" %*
)
set RC=%errorlevel%
if "%~1"=="" (
    echo.
    pause
)
exit /b %RC%
