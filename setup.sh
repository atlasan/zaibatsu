#!/usr/bin/env bash
# One-command developer setup for Linux and macOS. Windows: setup.bat.
#
#   ./setup.sh               install everything, then run the quick checks
#   ./setup.sh --no-browsers skip the Playwright Chromium download
#   ./setup.sh --no-verify   install only
#
# Installs, without sudo:
#   - Bun (official installer) if missing
#   - Go (official tarball, sha256-verified) into ~/.local/go if missing or older than impl/go/go.mod
#   - Bun packages for impl/ts and tools/block-editor (frozen lockfiles)
#   - Python tooling into ./.venv from requirements.txt
#   - Playwright Chromium for the sandbox browser tests
# System packages (pdftoppm, tesseract) are only checked; the script prints the
# install command for your OS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

BROWSERS=1
VERIFY=1
for arg in "$@"; do
  case "$arg" in
    --no-browsers) BROWSERS=0 ;;
    --no-verify) VERIFY=0 ;;
    -h|--help) sed -n 2,16p "$0"; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
note() { printf '    %s\n' "$*"; }
PATH_HINTS=()

# ── Bun ─────────────────────────────────────────────────────────
step "Bun"
if ! command -v bun >/dev/null 2>&1 && [ -x "$HOME/.bun/bin/bun" ]; then
  export PATH="$HOME/.bun/bin:$PATH"
  PATH_HINTS+=('export PATH="$HOME/.bun/bin:$PATH"')
fi
if ! command -v bun >/dev/null 2>&1; then
  note "installing Bun with the official installer"
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
  PATH_HINTS+=('export PATH="$HOME/.bun/bin:$PATH"')
fi
note "bun $(bun --version)"

# ── Go ──────────────────────────────────────────────────────────
step "Go"
GO_REQUIRED="$(awk '/^go /{print $2; exit}' impl/go/go.mod)"
if ! command -v go >/dev/null 2>&1 && [ -x "$HOME/.local/go/bin/go" ]; then
  export PATH="$HOME/.local/go/bin:$PATH"
  PATH_HINTS+=('export PATH="$HOME/.local/go/bin:$PATH"')
fi
go_ok() {
  command -v go >/dev/null 2>&1 || return 1
  local have; have="$(go env GOVERSION 2>/dev/null | sed 's/^go//')"
  [ "$(printf '%s\n%s\n' "$GO_REQUIRED" "$have" | sort -V | head -n1)" = "$GO_REQUIRED" ]
}
if ! go_ok; then
  case "$(uname -s)" in Linux) os=linux ;; Darwin) os=darwin ;; *) echo "unsupported OS for automatic Go install" >&2; exit 1 ;; esac
  case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; arm64|aarch64) arch=arm64 ;; *) echo "unsupported CPU for automatic Go install" >&2; exit 1 ;; esac
  read -r GO_FILE GO_SHA < <(curl -fsSL 'https://go.dev/dl/?mode=json' | python3 -c '
import json, sys
os_, arch = sys.argv[1], sys.argv[2]
release = next(r for r in json.load(sys.stdin) if r["stable"])
f = next(f for f in release["files"] if f["os"] == os_ and f["arch"] == arch and f["kind"] == "archive")
print(f["filename"], f["sha256"])' "$os" "$arch")
  note "installing $GO_FILE into ~/.local/go (needs go >= $GO_REQUIRED)"
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "https://go.dev/dl/$GO_FILE" -o "$tmp/$GO_FILE"
  if command -v sha256sum >/dev/null 2>&1; then actual="$(sha256sum "$tmp/$GO_FILE" | awk '{print $1}')"; else actual="$(shasum -a 256 "$tmp/$GO_FILE" | awk '{print $1}')"; fi
  [ "$actual" = "$GO_SHA" ] || { echo "Go download checksum mismatch" >&2; exit 1; }
  mkdir -p "$HOME/.local"
  rm -rf "$HOME/.local/go"
  tar -C "$HOME/.local" -xzf "$tmp/$GO_FILE"
  export PATH="$HOME/.local/go/bin:$PATH"
  [[ " ${PATH_HINTS[*]-} " == *".local/go/bin"* ]] || PATH_HINTS+=('export PATH="$HOME/.local/go/bin:$PATH"')
fi
note "$(go version)"
(cd impl/go && go mod download)

# ── Bun packages ────────────────────────────────────────────────
step "Bun packages"
(cd impl/ts && bun install --frozen-lockfile)
(cd tools/block-editor && bun install --frozen-lockfile)

# ── Python tooling ──────────────────────────────────────────────
step "Python tooling (.venv)"
PY="${PYTHON:-python3}"
command -v "$PY" >/dev/null 2>&1 || { echo "python3 is required (3.10+)" >&2; exit 1; }
if [ ! -x .venv/bin/python ]; then
  "$PY" -m venv .venv || { echo "could not create .venv; on Debian/Ubuntu: sudo apt install python3-venv" >&2; exit 1; }
fi
.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet -r requirements.txt
note "$(.venv/bin/python --version) with $(.venv/bin/python -m pip list 2>/dev/null | wc -l) packages"

# ── Playwright browser ──────────────────────────────────────────
if [ "$BROWSERS" = 1 ]; then
  step "Playwright Chromium"
  (cd tools/block-editor && bunx playwright install chromium)
fi

# ── System tools (checked only) ─────────────────────────────────
step "System tools"
missing=()
command -v pdftoppm >/dev/null 2>&1 && note "pdftoppm: ok" || missing+=(poppler)
command -v tesseract >/dev/null 2>&1 && note "tesseract: ok (optional OCR)" || missing+=(tesseract)
if [ ${#missing[@]} -gt 0 ]; then
  note "missing: ${missing[*]} (pdftoppm is needed to extract artifacts from PDFs; tesseract is optional)"
  if command -v apt-get >/dev/null 2>&1; then
    pkgs=(); for m in "${missing[@]}"; do [ "$m" = poppler ] && pkgs+=(poppler-utils) || pkgs+=(tesseract-ocr); done
    note "install with: sudo apt install ${pkgs[*]}"
  elif command -v brew >/dev/null 2>&1; then
    note "install with: brew install ${missing[*]}"
  fi
fi

# ── Quick checks ────────────────────────────────────────────────
if [ "$VERIFY" = 1 ]; then
  step "Quick checks"
  bun test
  (cd impl/go && go test ./...)
  (cd impl/ts && bun run typecheck)
  (cd impl/ts && bun run typecheck:tools)
  .venv/bin/python -m pytest -q tools/hexvision
  .venv/bin/python -m unittest discover -q -s tools/artifacts/tests
fi

step "Done"
if [ ${#PATH_HINTS[@]} -gt 0 ]; then
  note "Add these to your shell profile (~/.bashrc or ~/.zshrc) so new terminals find the tools:"
  for hint in "${PATH_HINTS[@]}"; do note "  $hint"; done
fi
note "Python tools: source .venv/bin/activate   (or call .venv/bin/python directly)"
