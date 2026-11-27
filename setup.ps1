<#
.SYNOPSIS
  One-command developer setup for Windows. Linux/macOS: ./setup.sh.
.DESCRIPTION
  Installs Bun and Go with winget when missing (Go must be at least the version in
  impl/go/go.mod), Bun packages for impl/ts and tools/block-editor, Python tooling
  into .venv from requirements.txt and Playwright Chromium, then runs the quick
  checks. Poppler (pdftoppm) and Tesseract are only checked.
.EXAMPLE
  .\setup.bat
  .\setup.bat -NoBrowsers -NoVerify
#>
[CmdletBinding()]
param(
  [switch]$NoBrowsers,
  [switch]$NoVerify,
  [string]$Python = "python"
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Note($m) { Write-Host "    $m" }
function Has($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}
function Invoke-Checked([scriptblock]$Block, [string]$What) {
  & $Block
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}
function Winget-Install($id, $what) {
  if (-not (Has winget)) { throw "$what is missing and winget is unavailable. Install $what manually, then rerun setup." }
  Note "installing $what with winget ($id)"
  Invoke-Checked { winget install --id $id -e --accept-source-agreements --accept-package-agreements } "winget install $id"
  Refresh-Path
}

Step "Bun"
if (-not (Has bun)) { Winget-Install "Oven-sh.Bun" "Bun" }
if (-not (Has bun)) { throw "Bun was installed but is not on PATH yet. Open a new terminal and rerun setup." }
Note "bun $(bun --version)"

Step "Go"
$required = [version]((Select-String -Path impl/go/go.mod -Pattern '^go (\S+)').Matches[0].Groups[1].Value)
function Go-Ok {
  if (-not (Has go)) { return $false }
  $have = (go env GOVERSION) -replace '^go', '' -replace '[^0-9.].*$', ''
  return ([version]$have -ge $required)
}
if (-not (Go-Ok)) { Winget-Install "GoLang.Go" "Go" }
if (-not (Go-Ok)) { throw "Go $required or newer is required. Open a new terminal and rerun setup." }
Note (go version)
Push-Location impl/go; Invoke-Checked { go mod download } "go mod download"; Pop-Location

Step "Bun packages"
Push-Location impl/ts; Invoke-Checked { bun install --frozen-lockfile } "bun install (impl/ts)"; Pop-Location
Push-Location tools/block-editor; Invoke-Checked { bun install --frozen-lockfile } "bun install (block-editor)"; Pop-Location

Step "Python tooling (.venv)"
$venvPy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPy)) {
  if (-not (Has $Python)) { Winget-Install "Python.Python.3.12" "Python" }
  Invoke-Checked { & $Python -m venv .venv } "python -m venv"
}
Invoke-Checked { & $venvPy -m pip install --quiet --upgrade pip } "pip upgrade"
Invoke-Checked { & $venvPy -m pip install --quiet -r requirements.txt } "pip install"
Note (& $venvPy --version)

if (-not $NoBrowsers) {
  Step "Playwright Chromium"
  Push-Location tools/block-editor; Invoke-Checked { bunx playwright install chromium } "playwright install"; Pop-Location
}

Step "System tools"
if (Has pdftoppm) { Note "pdftoppm: ok" } else { Note "pdftoppm missing (needed to extract artifacts from PDFs): winget install oschwartz10612.Poppler, or pass -Pdftoppm to tools\refresh-artifacts.ps1" }
if (Has tesseract) { Note "tesseract: ok (optional OCR)" } else { Note "tesseract missing (optional OCR): winget install UB-Mannheim.TesseractOCR" }

if (-not $NoVerify) {
  Step "Quick checks"
  Invoke-Checked { bun test } "bun test"
  Push-Location impl/go; Invoke-Checked { go test ./... } "go test"; Pop-Location
  Push-Location impl/ts; Invoke-Checked { bun run typecheck } "typecheck"; Pop-Location
  Push-Location impl/ts; Invoke-Checked { bun run typecheck:tools } "tools typecheck"; Pop-Location
  Invoke-Checked { & $venvPy -m pytest -q tools/hexvision } "hexvision tests"
  Invoke-Checked { & $venvPy -m unittest discover -q -s tools/artifacts/tests } "artifacts tests"
}

Step "Done"
Note "Python tools: .venv\Scripts\activate   (run-hexvision.bat and run-extract-artifacts-from-pdf.bat use .venv automatically)"
