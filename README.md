# ZAIBATSU

Zaibatsu is a digital, data-driven re-implementation of the print-and-play
cyberpunk board game by Froylan Rutiaga. Players are rival megacorporations
building the Cybernet, controlling pawns, and racing to place their control
markers. The original game remains under its CC BY-NC 2.5 MX license.

Speedrunners is the base game. Shadowraiders extends it with threats, missions,
medals, stealth, and additional modes.

## Repository shape

This workspace has one language-neutral specification and two independently
implemented, behaviorally mirrored engines.

| Path | What it is |
|---|---|
| `spec/` | Shared JSON Schema, game data, provenance, assets, and knowledge catalog. |
| `impl/go/` | Go mirror of the engine. |
| `impl/ts/` | TypeScript/Bun mirror of the engine. |
| `DOCS/` | Governed design record. Start at [DOCS/INDEX.md](DOCS/INDEX.md). |
| `MEMORIES/` | Durable project context, indexed by `MEMORIES/INDEX.md`. |
| `tasks/` | Ordered live delivery backlog. |
| `AGENTS.md` | Contributor and agent rules. |

The mirrors share `spec/`, not code. The [parity contract](DOCS/parity.md)
records their required structural and behavioral equivalence.

Original PDFs and print archives are local reference material and are not
committed. Their identities, checksums, transcripts, and source links are
tracked through the documentation and provenance workflow.

## Quick start

**Install everything (one command)**

```bash
./setup.sh          # Linux / macOS
```

```bat
setup.bat           :: Windows
```

Setup installs Bun and Go when they are missing (Go must be at least the
version in `impl/go/go.mod`). Linux/macOS put Go in `~/.local/go` without sudo;
Windows uses winget. It then installs the Bun packages for `impl/ts` and
`tools/block-editor` from their lockfiles, the Python tooling (artifacts,
hexvision, ruletext, pytest) into `.venv` from `requirements.txt`, and
Playwright Chromium, and finally runs the quick checks. It only checks system
tools: `pdftoppm` (Poppler, needed for PDF artifact extraction) and the optional
`tesseract` OCR, printing the install command when they are missing. Rerunning
it is safe. Options: `--no-browsers` / `--no-verify` (Windows: `-NoBrowsers` /
`-NoVerify`).

**Windows shortcuts**

From the repository root, double-click or run these commands from `cmd.exe`:

| Command | Purpose |
|---|---|
| `run-sandbox.bat` | Start the local Speedrunners tester at `http://localhost:4173/play/`. |
| `run-editor.bat` | Start the local game-data editor at `http://localhost:4173/` (`/action-cards/` shares the same host). |
| `stop-local-server.bat` | Stop the local tool process listening on port `4173`. |
| `check-docs.bat` | Run the `docs` checks: governed docs, knowledge, specs, artifacts, coverage, fixtures, work queue. |
| `setup.bat` | Install all toolchains and dependencies, then run the quick checks. |
| `test-engines.bat` | Run the `engines` checks: the Bun and Go suites and `go vet`. |

**Verify and status (any OS)**

The full check list is [`.github/localonly_workflows/verify.yml`](.github/localonly_workflows/verify.yml).
It stays outside `.github/workflows/`, so GitHub Actions does not run it.
`bun tools/verify.ts` runs that recipe on Linux, macOS and Windows; every step
is named `<group>: <description>`, and the Windows wrappers and setup scripts
call the runner instead of repeating commands.

```bash
bun tools/verify.ts                  # everything except installs (~1 min with the browser suite)
bun tools/verify.ts docs engines     # only some groups: python, docs, engines, types, lint, generated, browser, install
bun tools/verify.ts quick            # python + engines + types, what setup runs
bun tools/verify.ts lint             # Biome lint (TypeScript) and gofmt; format is configured but not enforced yet
bun tools/verify.ts --list           # show the groups and their commands
bun tools/verify.ts --install-hook   # opt-in git pre-commit hook running docs types lint (--uninstall-hook removes it)
bun tools/status.ts                  # one-screen status: coverage, work queue, backlog, packs, mirrors
```

The browser suite runs Playwright on Bun's runtime, so Node.js is not
required. On Linux/macOS, start the local tools with
`cd tools/block-editor && bun run dev`.

The two launchers run the same local host; use only one at a time. Before
starting, each stops the process listening on local port `4173`, so relaunching
recovers from an address-in-use error. Windows may ask for administrator
permission if the existing listener belongs to a protected process. They keep
the terminal open while the server is running. Press `Ctrl+C` or use
`stop-local-server.bat` to stop it.

**Go**

```bash
cd impl/go
go test ./...
go run ./cmd/zaibatsu
```

**TypeScript**

```bash
cd impl/ts
bun install
bun test
bun run src/index.ts
```

## Documentation and verification

For implementation, rules transcription, and content tooling, start from
[the documentation index](DOCS/INDEX.md). The Speedrunners provisional core is
implemented in both mirrors: setup, turn phases, placement, core abilities,
control changes, attachments, snapshots, and golden scenarios. Space movement,
bonus economy, and the current attachment subset execute. Full component
transcription, printed recycle obligations, broader effects, and Shadowraiders
remain in progress.

For local tools:

- `http://localhost:4173/` is the block editor.
- `http://localhost:4173/action-cards/` is the action-card editor.
- `http://localhost:4173/play/` plays an experimental 2–4 player hotseat quick
  match: first to control four blocks wins. Card/runner selection, board
  movement, combat/control, attachments, handoff, and replay save/resume are
  available, plus a separate Test Lab. Full official content remains pending.

Use [the parity contract](DOCS/parity.md) for mirror evidence and
[the backlog](tasks/BACKLOG.md) for live delivery status. For relevant changes,
run:

```bash
bun tools/verify.ts docs types      # docs, spec, artifacts, coverage, fixtures, queue, both typechecks
bun tools/verify.ts engines         # both mirrors' suites
```

To pick up queued work, use `bun tools/work-queue.ts next` and
`bun tools/check-task.ts <id>`; see [the agent work queue](DOCS/work-queue.md).
Content lives in packs: `spec/data/<pack>/`, declared by its `pack.json`
([content packs](DOCS/content-packs.md), [ADR-0028](DOCS/adr/0028-content-packs.md)).
Inspect and start them with:

```bash
bun tools/packs.ts list                      # every pack by id: kind, dependencies, default mode, declared files
bun tools/packs.ts closure shadowraiders     # load order and the manifest files the loaders verify
bun tools/packs.ts where block/data-haven    # the file (or extend patch) that declares a record
bun tools/packs.ts check                     # every pack check (a convenience; validate-spec is the gate)
bun tools/scaffold.ts pack <id> --kind <kind> [--depends a,b]
bun tools/scaffold.ts pack-file <id> <collection>
```

## License

Engine-code licensing is tracked in `tasks/BACKLOG.md`. The underlying game,
rules, names, and artwork remain the property of their creators under the
original CC BY-NC 2.5 MX license.

Current full-game completion gaps are documented in [DOCS/remaining-work.md](DOCS/remaining-work.md). Passing local engine/sandbox checks does not mean every official component or mode is implemented; the ordered live work remains [tasks/BACKLOG.md](tasks/BACKLOG.md).
