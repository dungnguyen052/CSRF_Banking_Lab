@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\project.ps1" -Action start -OpenBrowser
set "banklab_result=%ERRORLEVEL%"
if not "%banklab_result%"=="0" pause
exit /b %banklab_result%
