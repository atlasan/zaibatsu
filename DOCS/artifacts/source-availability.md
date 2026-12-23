# Source availability

The original rulebooks, component sheets and archives are copyrighted, so they
are never committed. Each machine holds its own copy under the ignored
`DOCS/Original/` folder. [source-catalog.json](source-catalog.json) records
each file's path, byte count and SHA-256. That record is how any machine can
tell whether its copy is complete and unmodified. This page covers how to
check a machine, how to restore the files, and what works without them.

## Check a machine

From the repository root on any machine:

```
bun tools/verify-artifacts.ts --require-originals
```

- **It exits 0:** all 55 catalogued files are present and match their byte
  counts and SHA-256.
- **A file is missing:** the output prints `missing ignored source <id>: <path>`.
- **A file is wrong:** the output prints `byte count mismatch` or
  `SHA-256 mismatch`. A wrong edition, a re-saved PDF or a partial copy is
  rejected, so it cannot be mistaken for the catalogued file.

Without the flag the command is clone-safe. It warns about absent files but
fails only on catalog or metadata errors, and that is the mode the verify
recipe runs.

The catalog lists 55 files (35 PDF, 18 RAR, 2 TXT). Of these, 34 are primary
(rulebooks, block, control and action-card sheets, pawns and markers) and 21
are supporting (readmes, archives and printable backs). To list them:

```
jq -r '.assets[] | "\(.authority)\t\(.path)"' DOCS/artifacts/source-catalog.json
```

## Restore the files

1. Copy the files onto the machine at exactly the paths the catalog gives.
   The paths start with `DOCS/Original/`, and the folder and file names must
   match, including spaces and parentheses.
2. Run `bun tools/verify-artifacts.ts --require-originals` until it passes.
3. Rebuild the extracted renders with `python -m tools.artifacts refresh-core`.
   This writes the ignored `tmp/artifacts/build/` folder.
4. Optionally, regenerate the vision candidates with
   `python -m tools.hexvision --asset <artifactId> generate` (see
   [ingestion](ingestion.md)).

Do not commit the files or `tmp/`. If you have a different edition or
language, it is a new source: add it to the catalog with its own id, path,
byte count, SHA-256, edition, language, role and authority, per
[lifecycle](../lifecycle.md#source-handling). Do not overwrite an existing
entry.

## What happens without them

Everything committed still works. The data, schemas, goldens, transcripts and
the asset-review sidecar are in the repository.

| Area | Without the originals |
|---|---|
| Both engines, all tests, goldens and Go/TS parity | Work unchanged. |
| `bun tools/verify.ts` (every group) | Passes. `docs: verify artifacts` warns about each missing file but does not fail. |
| Playing, the sandbox and the Test Lab | Work. Canonical content lives in `spec/data/`. |
| Content already promoted, plus the homebrew packs | Unaffected. |
| Rule text checks against tracked transcripts (`DOCS/rules/transcripts/`) | Work. The transcripts are committed review artifacts. |
| Block editor artwork (`/api/artifact/...`) | Returns 404 "Local extracted image is unavailable". Geometry and zone editing still work from canonical fallback centres. |
| New vision candidates and `python -m hexvision compile` | Cannot run, because there is no render to analyse. |
| **Verifying a new block, card or rule against print** | **Blocked.** The governance rules ([governance](../governance.md)) need a catalogued primary source as authority. A transcript or memory of the card is not enough, so new content can only land as `provisional: true`. |
| `verify-artifacts --require-originals` | Fails, listing every missing file. |

In short, missing originals never break the build or change engine behaviour.
They only stop new source verification. Work that needs print evidence either
waits for a machine with the files, or lands as provisional and is tracked in
`tasks/BACKLOG.md` until someone verifies it against the source.

## Known machine state

Update this table when you check a machine.

| Machine | Date | `DOCS/Original/` | `tmp/artifacts/build/` | Notes |
|---|---|---|---|---|
| Linux workstation | 2026-12-14 | 0 / 55 present | absent | Freeside (Speedrunners blocks p8 tile1) is waiting on the source. Check other machines. |
| Windows workstation (D:\ZAIBATSU) | 2026-12-23 | 55 / 55 present, `--require-originals` passes | present | Print verification can continue here, starting with Freeside (Speedrunners blocks p8 tile1). |
