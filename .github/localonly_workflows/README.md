# Local verification

GitHub Actions discovers workflows only in `.github/workflows/`. This directory
is outside that path on purpose, so `verify.yml` does not run on push or pull
request. The file keeps the full repeatable check list.

The recipe covers Python artifact tests, documentation, knowledge rebuild,
spec validation, coverage freshness, frozen fixtures, work-queue freshness,
both engine suites, TypeScript checking of the engine and of `tools/`, a clean diff of generated knowledge and manifest files,
and the block-editor browser suite. It does not need the ignored primary PDFs,
generated page renders, or local OCR caches. An audit that requires the
originals is `bun tools/verify-artifacts.ts --require-originals`.

Run it with `bun tools/verify.ts` on any OS. Each `run` step is named
`<group>: <description>`; pass group names to run part of the recipe
(`bun tools/verify.ts docs engines`), `quick` for python + engines + types, or
`--list` to see every step. The `lint` group runs Biome lint over
`impl/ts` and `tools` (`biome.json`; Biome is pinned in `impl/ts`, so run
`bun install` there first) and `bun tools/check-gofmt.ts`, which fails when
gofmt would change a Go file. Biome formatting is configured but not enforced:
the tree does not pass it yet. `bun tools/verify.ts --install-hook` writes a
local `.git/hooks/pre-commit` running `docs types lint`; it refuses to replace a
hook it did not write, and `--uninstall-hook` removes it. The `install` group runs only when named.
`check-docs.bat` runs the `docs` group, `test-engines.bat` the `engines` group,
and the setup scripts run `quick`. To add a check, add a named step here; the
wrappers pick it up. Commands must be a plain program and arguments (no pipes,
quoting or `&&`), and `python` resolves to the repository `.venv`.

After `bun tools/build-knowledge.ts` and `bun tools/validate-spec.ts`,
`spec/knowledge/catalog.json`, `spec/knowledge/relations.json`, and
`spec/validation/manifest.json` must have no uncommitted diff.
