@echo off
setlocal
cd /d "%~dp0"
where bun >nul 2>nul || (echo Bun is required. Install Bun, then run this command again. & exit /b 1)
rem Runs the engines group of .github\localonly_workflows\verify.yml: Bun suites, Go suite and go vet.
bun tools\verify.ts engines %*
