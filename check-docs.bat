@echo off
setlocal
cd /d "%~dp0"
where bun >nul 2>nul || (echo Bun is required. Install Bun, then run this command again. & exit /b 1)
rem Runs the docs group of .github\localonly_workflows\verify.yml: docs, knowledge, spec, artifacts, coverage, fixtures and work queue.
bun tools\verify.ts docs %*
