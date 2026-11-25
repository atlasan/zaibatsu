@echo off
setlocal
cd /d "%~dp0"
set "PY=python"
if exist ".venv\Scripts\python.exe" set "PY=%~dp0.venv\Scripts\python.exe"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\refresh-artifacts.ps1" -Python "%PY%" -Pdftoppm "C:\Program Files\Calibre2\app\bin\pdftoppm.exe"
