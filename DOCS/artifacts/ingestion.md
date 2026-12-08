# Ingestion: recipes, candidates and promotion

How printable source sheets become canonical `spec/data` records, and where
each decision lives. The flow is the same for every product and expansion:

```
source PDF ──artifacts (detector)──► cut assets ──hexvision (analyzer)──► vision candidates
                                                                              │ review in the block editor
canonical spec/data ◄──tools/promote.ts apply── editor patch ◄────────────────┘
        │
        └──tools/promote.ts drift──► report: record vs candidate, unclaimed assets
```

## Ingest recipes

`spec/ingest/<game>.recipe.json` (schema `spec/schema/ingest-recipe.schema.json`)
is the single source for how a catalogued role is handled. There is one recipe
per `game` value in `DOCS/artifacts/source-catalog.json`, including `shared`
for the printable backs. Each `profiles[]` entry names a catalog `role` and
declares:

- `kind` and `sheetKind`: the asset-manifest kinds for cut components and for
  whole-sheet crops.
- `detector`: a name in the artifacts detector registry
  (`tools/artifacts/pipeline.py` `DETECTORS`: `grid`, `block-hex`,
  `page-content`).
- `analyzer` (optional): a name in the hexvision analyzer registry
  (`tools/hexvision/__main__.py` `ANALYZERS`: `block`, `action-card`).
- `target` (optional, requires `analyzer`): the data file, collection key and
  item schema that reviewed records are promoted into.

`core` lists the artifacts that `python -m tools.artifacts refresh-core`
rebuilds. A new product or expansion adds catalog entries and a recipe; a new
cutting or analysis technique adds a registry entry and extends the schema
enum. Python and TypeScript tests keep each schema enum equal to its registry.
`bun tools/validate-spec.ts` rejects a printable catalog role without a
profile, a core artifact from another game, and a target outside the game's
`spec/data/<game>/` directory or with a missing schema.

A recipe's `game` is a content-pack id: recipe game = pack id = data directory
= provenance name ([content packs](../content-packs.md), ADR-0028). A target
must agree with its pack: when pack `<game>` declares the target's collection,
the target's `path` and `schema` must equal that declaration, and a target file
that exists without being declared fails validation until it is declared in
`spec/data/<game>/pack.json` (T-DATA-034).

## Vision candidates

`python -m tools.hexvision --asset <artifactId> generate` picks the analyzer
from the recipe (override with `--analyzer`) and writes
`tmp/artifacts/build/<artifactId>/hexvision/<artifactId>.vision.json`. The
document conforms to `spec/schema/vision-candidate.schema.json`: fields that
tools consume (tile geometry, edges, corners, suggested zones, card proposals,
perceptual hash) are strict, while nested OCR and icon evidence stays open.
Candidates are always `provisional: true` evidence. They never become data
without human review.

`bun tools/promote.ts check [artifactId...]` validates candidate documents
against the schema.

## Drift

`bun tools/promote.ts drift [--game <game>] [--json] [--strict]` pairs every
record in a recipe target with the candidate tiles of the assets in its
`assetRefs` and reports:

- per-record findings. Blocks compare `edges`, `bonusCorners` and the set of
  space zones against the suggested zones. Action cards compare whether the
  name appears in the OCR text and whether the expected `activates` were
  detected; both checks are skipped when OCR produced no text.
- `unclaimed` candidate tiles that no record references yet. This is the
  remaining import work for that artifact.
- `missing` asset refs whose artifact has candidates but no matching tile.

Drift is advisory because the detectors are heuristic. `--strict` fails only
for non-provisional records and for invalid candidate documents.

## Promotion

The block editor exports `tools/block-editor/exports/<name>.patch.json`. Its
`targetPath` is the file the owning pack declares for the collection, or the
recipe target while the pack has not declared it yet; such an export carries a
`pack-file` note, because `apply` refuses it (T-DATA-040). Apply a reviewed
patch with:

```bash
bun tools/promote.ts apply tools/block-editor/exports/<name>.patch.json --dry-run
bun tools/promote.ts apply tools/block-editor/exports/<name>.patch.json
```

`apply` fails closed and writes nothing if any of these hold:

- the patch format or resource type is unknown;
- the target is not declared by a recipe for that kind;
- the target's content pack does not declare that collection, or declares it
  under another path or schema (declare it first with
  `bun tools/scaffold.ts pack-file <pack> <collection>`; T-DATA-039);
- the target changed since export (the base SHA-256 differs);
- a record violates the target item schema, repeats an existing id, or names an
  expansion other than the owning pack;
- a record's source asset is not in `spec/assets/manifest.json` or is missing
  from its `assetRefs`.
- a record still holds a `TODO(scaffold)` placeholder written by
  `tools/scaffold.ts`.

On success it appends the records and writes `<kind>/<id>` provenance into
`spec/provenance/<game>.json` (a homebrew pack without provenance skips it with a
note). Every promotable target is a declared pack file, which validate-spec
requires to exist; if it is missing anyway, `apply` creates it. Knowledge hints are reported, not applied. Afterwards run
`bun tools/validate-spec.ts`, `bun test` and `go test ./...`, then update the
rule modules, parity and the backlog as `AGENTS.md` requires.

## Work queue

The [agent work queue](../work-queue.md) turns this flow into small items.
`import-record` items in `tasks/queue.json` list reviewed assets that have no
record in their recipe target. With `--live`, `review-candidate` and
`fix-drift` items list unclaimed tiles and drifting records from `drift`.
`bun tools/scaffold.ts record <id>` writes a patch skeleton under
`tmp/patches/`. `apply` rejects it until every `TODO(scaffold)` placeholder is
replaced. An import into a target whose collection its pack does not declare
yet is blocked by the queue item `pack-file:<pack>/<collection>`:
`bun tools/scaffold.ts pack-file <pack> <collection>` writes the empty file (or
adopts an existing undeclared one) and declares it in `spec/data/<pack>/pack.json`, which puts it in the validation
manifest and both loaders. `bun tools/validate-spec.ts` fails while an existing
recipe target is not declared by its pack. Every recipe game is a content pack:
recipe game == pack id == data directory == provenance name.
