# Content packs

Game content ships as **packs** ([ADR-0028](adr/0028-content-packs.md)). A pack
is a directory `spec/data/<id>/` with a `pack.json` descriptor validated by
[`spec/schema/pack.schema.json`](../spec/schema/pack.schema.json). This guide is
the authoring reference: what a pack declares, how packs combine, and what each
check reports.

## Delivery status

The content-pack wave lands in slices (T-DATA-031…042 in
[the backlog](../tasks/BACKLOG.md)). Today:

- **Landed (T-DATA-031):** the schema, the three canonical pack.json files, the
  pure descriptor decode and load order in both mirrors (Go
  `DecodePack`/`PackLoadOrder`, TS `decodePack`/`packLoadOrder`), and
  `tools/pack-lib.ts`, whose registry and structure checks run in
  `bun tools/validate-spec.ts`.
- **Landed (T-DATA-032):** game ids are open. The schemas accept any pack id in
  block, pawn and control-card `expansion`, mode `expansions`, knowledge
  `expansion`, work-queue `game` and component-review `game`, and any
  `[A-Z]{2,4}` prefix in rule ids (work-queue `refs.rule`, behaviour and
  ops-catalog `rules`). The data-driven replacement for the old enums runs from
  validate-spec: pack-lib's record phase (ownership and play-set membership,
  below), the knowledge `expansion` check against the registry, and
  `bun tools/work-queue.ts --check`, which requires every item `game` to be a
  pack.
- **Landed (T-DATA-033):** the pure composition core in both mirrors (Go
  `ComposePacks`, TS `composePacks`, and the RFC 7396 `mergePatch`): duplicate
  ids, `extend`, mode selection and the play set, with the messages below and
  the shared vectors in `golden/pack-composition.json`. The loaders do not call
  it yet; pack-lib's materialization phase does (T-DATA-034).
- **Landed (T-DATA-034):** validate-spec and ops-lib are pack-driven. Every
  declared file is checked against its declared schema, and every mode of every
  playable pack is composed and checked on its play set (record and
  materialization checks below). ops-lib walks every declared file plus every
  extend result, resolving each `{use}` in the library of the record's pack
  closure. The validation manifest is derived from the pack declarations
  (`manifestEntries(…, 1)` reproduces the v1 manifest byte-for-byte), and a
  recipe target must be the file its pack declares.
- **Landed (T-DATA-035):** both loaders run one pack pipeline (below): the
  manifest gate, fail-closed reads of listed files only, the dependency closure
  of a v2 entry or the synthesized legacy descriptor of a v1 entry, composition
  of the selected mode's play set, behaviour expansion at each record's origin,
  decode and validation. Canonical data still loaded through the v1 legacy
  descriptor in this slice, so `GameData` was unchanged; the v2 path was proven
  on temporary copies (`golden/pack-loader-cases.json`, "pack load matches the
  legacy load").
- **Landed (T-DATA-036):** validate-spec writes the v2 manifest
  (`manifestEntries(…, 2)`): one entry per pack keyed `pack`, each listing the
  pack's whole closure (shared 4 files, speedrunners 18, shadowraiders 25).
  Canonical data now loads through the pack path, with the same `GameData`. The
  v1 pack.json guard is on in both loaders, so v1 is the frozen
  `provisional-v1` corpus only.
- **Landed (T-DATA-037):** knowledge, coverage, docs and queue tools read the
  packs. build-knowledge emits one `game/<pack>` entry per pack (titled
  `name`), takes rule docs and transcripts from each pack's `rules`, provenance
  through `packProvenancePath` (optional for a homebrew pack: status from the
  record's `provisional` flag, no provenance path or relation), records from
  the declared files of playable packs plus their extend results (data path
  `data/<pack>/pack.json`), and source and asset games from the source
  catalog. Two temporary lists keep the knowledge bytes until T-DATA-038:
  `LEGACY_MODE_GAMES` (inventory mode games) and `PRE_PACK_UNCATALOGUED`
  (the Speedrunners control cards). rules-coverage gives a rule the pack whose
  `rules.prefix` starts its id and a mode its `modeOwner`; validate-docs
  requires every `DOCS/rules/<dir>/` (transcripts aside) to be a pack with
  `rules`, each rule id to carry that pack's prefix and every rules pack to
  have a landing page; the work queue reads every pack.json as an input,
  verifies provisional records of declared files only (homebrew and library
  packs skipped) and resolves record files through the declarations. Rule-id
  prefixes are open (`[A-Z]{2,4}`) everywhere, checked against the declared
  prefixes.
- **Landed (T-DATA-038, outbreak):** build-knowledge files each inventory mode
  under its `modeOwner`, the game rules-coverage already gave it, so
  `mode/outbreak` moved from Speedrunners to Shadowraiders (expansion, game
  tag, content docs and `belongs-to-expansion`). `LEGACY_MODE_GAMES` is gone.
- **Landed (T-DATA-038, control cards):** `PRE_PACK_UNCATALOGUED` is gone, so
  build-knowledge catalogues every declared file of every playable pack: the 10
  Speedrunners control cards are now `control-card/*` entries (verified by
  provenance) with their relations. The Shadowraiders control-card and mission
  files hold no records yet, and the shared behaviours library stays
  uncatalogued.
- **Landed (T-DATA-039):** agent tooling. `bun tools/scaffold.ts pack <id>
  --kind <kind> [--depends a,b] [--name "…"] [--rules-prefix XX]` writes
  `pack.json` (`files: {}`) and a README, inserts the `game:<id>` taxonomy tag
  as text (re-parsed: exactly one new tag), and for official kinds writes
  `spec/provenance/<id>.json`, with a rules prefix also `DOCS/rules/<id>.md` and
  its registry entry; it refuses an existing directory, a bad id, an unknown
  dependency, a homebrew or library rules prefix, a used prefix, an uncatalogued
  official or library pack, a catalogued homebrew one and a git-ignored path.
  `bun tools/scaffold.ts pack-file <pack> <collection>` writes the empty file
  (or adopts an existing undeclared one as is), declares it in canonical
  collection order and adds its provenance file entry with candidate sources;
  both entries are inserted as text, so hand-formatted files keep their layout. The `pack-file:<pack>/<collection>` queue item
  replaces the `target-file:` blocker (today `pack-file:shadowraiders/blocks`
  and `pack-file:shadowraiders/cards`, which block 24 and 54 imports).
  `bun tools/promote.ts apply` refuses a target its pack does not declare and
  takes provenance through `packProvenancePath` (a homebrew pack without one
  skips it with a note); ingest-lib requires every recipe game to be a pack and
  reads targets through `declaredTarget`. `bun tools/packs.ts list | closure |
  where | check` inspects the packs, and `tools/pack-smoke.test.ts` rehearses
  the Phase 6 homebrew pack on a temporary copy.
- **Landed (T-DATA-040):** the block editor reads the packs.
  `GET /api/packs` lists them in load order with their block and action-card
  targets (the declared file, or the recipe target with `declared: false`);
  every served asset carries its source-catalog `game` (no `sh-` prefix
  fallback; an uncatalogued artifact fails); both UIs group sources and build
  the Expansion select from the packs; exports and the per-pack deck export
  write to those targets and note an undeclared one. `play.ts` keeps its
  literal checksum lists, guarded by `tools/block-editor/play-files.test.ts`.
- **Landed (T-DATA-042, Phase 6 proof):** the homebrew demo pack `neon-heist`
  (below, [worked example](#worked-example-the-neon-heist-homebrew-pack)),
  built with the Phase 3 tools only. It added data, docs and tests: no engine,
  loader or tool code changed.

## The packs in the repository

| Pack | Kind | `dependsOn` | Closure (load order) | Files |
|---|---|---|---|---|
| `shared` | library | — | shared | `behaviours` |
| `speedrunners` | base | shared | shared, speedrunners | `blocks`, `pawns`, `cards`, `mode`, `controlCards`, `modes` |
| `shadowraiders` | expansion | speedrunners | shared, speedrunners, shadowraiders | `controlCards`, `threats`, `missions`, `modes` |
| `neon-heist` | homebrew (demo) | speedrunners | shared, speedrunners, neon-heist | `behaviours`, `cards`, `modes`; one `extend` patch |

Shadowraiders depends on Speedrunners because SH-SETUP-001 says the expansion
extends the base game. It declares no blocks yet (T-PLAY-002). `neon-heist` is
not a printed product: it is the homebrew demo pack of T-DATA-042, and every
record in it is provisional.

## What a pack.json declares

| Field | Meaning |
|---|---|
| `packVersion` | Always `1`. |
| `id` | Lowercase pack id (`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`); must equal the directory name. |
| `name`, `description` | Display name (the knowledge `game/<id>` title) and optional summary. |
| `kind` | `base`, `expansion`, `promo`, `homebrew` or `library` (rules below). |
| `dependsOn` | Direct dependencies in load order; the closure is computed. |
| `products` | `spec/inventory.json` product ids of this pack. |
| `defaultMode` | A mode declared by this pack's own `mode` or `modes` file. |
| `files` | Data files by collection: `{path, schema}`; `path` is a file directly in the pack directory, `schema` is pinned by const. |
| `patches` | `extend` patches (below). |
| `rules` | `prefix` (2-4 capitals, unique) and tracked `transcripts`; the landing page is `DOCS/rules/<id>.md`. |

pack.json never has a top-level key named after a collection (`blocks`,
`modes`, …), because the record walks treat such keys as record lists.

### Collections

In canonical order (Go `PackCollections`, TS `PACK_COLLECTIONS`, and the
property order of `files` in the schema):

| Collection | Default file | Schema | Record kind |
|---|---|---|---|
| `behaviours` | `behaviours.json` | `behaviour.schema.json` | `behaviour` |
| `blocks` | `blocks.json` | `block.schema.json` | `block` |
| `pawns` | `pawns.json` | `pawn.schema.json` | `pawn` |
| `cards` | `action-cards.json` | `action-card.schema.json` | `action-card` |
| `mode` | `mode.json` | `mode.schema.json` (one record) | `mode` |
| `controlCards` | `control-cards.json` | `control-card.schema.json` | `control-card` |
| `threats` | `threats.json` | `threat.schema.json` | `threat` |
| `missions` | `missions.json` | `mission-card.schema.json` | `mission` |
| `modes` | `modes.json` | `mode.schema.json` | `mode` |

### Kinds

| Kind | Rules |
|---|---|
| `library` | Depends only on libraries; declares only `behaviours`; no `defaultMode`, `patches`, `products` or `rules`; never a load root or in a play set. |
| `base` | Depends only on libraries; declares `blocks`, `pawns` and `cards`; needs `defaultMode` and `products`. |
| `expansion` | Its closure holds a base and no homebrew; needs `defaultMode` and `products`. |
| `promo` | Like an expansion, but `defaultMode` is optional. |
| `homebrew` | Its closure holds a base; needs `defaultMode`; no `products`, `rules` or ingest recipe, and not a source-catalog game. Its records, extends and modes carry the `<id>-` prefix and are `provisional: true`. |

Base, expansion, promo and library packs are source-catalog games with an
ingest recipe. Base, expansion and promo packs need `spec/provenance/<id>.json`,
whose `files` keys equal `data/<id>/<path>` of the declared files and whose
`records` keys name records the pack owns.

## How packs combine

- **Load order.** Depth-first post-order over `dependsOn` in declared order,
  each pack once, root last. A diamond keeps the first visit.
- **Availability vs play.** The `dependsOn` closure decides what is loaded,
  hash-checked and referenceable (including behaviours). The selected mode's
  `expansions` decides which packs' records reach `GameData`; when absent it is
  the mode's own pack. An official mode can only list packs in its closure, so a
  loaded homebrew pack never changes official play.
- **Ids.** Unique per collection across the loaded closure; mode ids share one
  space across `mode` and `modes` files.
- **Extend patches.** `{op: "extend", collection, target, id, set, note?}`
  builds a new record from a file record of a pack in the patcher's closure by
  an RFC 7396 merge on the raw JSON (objects merge, `null` deletes, arrays
  replace). `set` may not contain `id` or `expansion`; the loader sets `id`, and
  sets `expansion` to the patching pack when the target has that key. The new
  record belongs to the patching pack and is in play only when that pack is.
  Replacing an effect through `set` must null every target key it does not
  restate, and a `{use}` reference is valid only where the loaders expand one
  (block slots and card effects). Arrays replace whole, so changing one step of
  a composer's `params.steps` or one entry of `cards[].effects` restates the
  whole array; this also changes the paths effect choices use to address
  composer children (T-DATA-014), which matters only for homebrew traces.
- **Effect vocabulary and op data lists.** `spec/engine/ops.json` is official
  and global: a pack composes the existing ops, bindings, predicates and
  surfaces but cannot add any. Each op's `data` list names the official records
  that use it: a file record of a base, expansion or promo pack by its own id,
  and an extend of such a record by its **target** id. Homebrew file records,
  and extends of them (by their own pack or another homebrew pack), are exempt
  from the data list and get every other node, binding and parameter check; the
  owner of the target decides, not the patching pack.
- **Central core.** "Exactly one central core" holds per load; modes with
  `setup` steps (Outbreak, Total War, …) wait for T-PLAY-002.

## How packs load

Both loaders (Go `data.Load`, TS `loadGameData`; T-DATA-035) run one pipeline
for a load root and an optional mode:

1. **Manifest gate.** `spec/validation/manifest.json` must hold an entry for the
   root (`pack` for v2, `expansion` for v1); every file it lists must exist with
   its recorded hash.
2. **Load order.** v2: read each closure pack.json and compute the load order;
   a library root is refused. v1: synthesize a legacy descriptor (the root alone,
   declaring each of `blocks.json`, `pawns.json`, `action-cards.json`,
   `mode.json`, `control-cards.json`, `threats.json`, `missions.json` and
   `modes.json` that exists in its own directory). It reads
   `spec/data/shared/behaviours.json`, when it exists, as the root's behaviours
   source without declaring it, since descriptor paths name files inside
   `spec/data/<root>/`. The manifest version picks the path, never the presence of files;
   a v1 entry beside a pack.json is an error (T-DATA-036), so only the frozen
   `provisional-v1` corpus (no pack.json) takes the legacy path.
3. **Guarded reads.** Every declared file (and `block-layouts.json`) is read
   only if the root's entry lists it, so a loader never reads an unvalidated
   file. Each behaviours file is parsed strictly first (`duplicate behaviour`
   within a file keeps its message).
4. **Compose** with `ComposePacks` / `composePacks`: the selected mode (default:
   the root's `defaultMode`, or the legacy root's mode file) and its play set.
   `LoadMode` / `loadMode` recompose for the requested mode, so a cross-pack
   mode such as Outbreak plays the Speedrunners records.
5. **Play-set diagnostics.** The play set must hold blocks, pawns and cards.
6. **Expand** `{use}` references with the closure library, record by record at
   the record's origin: a file record at `<collection>[<i>]` of its file, an
   extend result at `patches[<k>].set` of its pack.json.
7. **Decode** (Go: typed decode per record), resolve block layouts and run the
   unchanged structural checks ("exactly one Central Core block", …).
   `Modes` / `modes` are the closure's `modes` records in load order, or
   `[mode]` when there are none (both mirrors).

`LoadThreats` / `loadThreats` (and `LoadThreatsFrom` / `loadThreatsFrom` for a
given directory) return the threats *available* to the root: the threats files
of its whole closure in load order, ids unique. A v2 entry lists the root's
whole closure, so a stale file of a dependency also blocks loading a dependent
pack (a stale Speedrunners file blocks `LoadThreats("shadowraiders")`); one
`bun tools/validate-spec.ts` run regenerates every entry.

## Error catalogue

### Descriptor decode (both mirrors, identical text)

| Message | Fix |
|---|---|
| `pack <dir>: invalid JSON: …` | Repair the JSON. |
| `pack <dir>: pack.json must be a JSON object` | The file must hold one object. |
| `pack <dir>: unknown field "<k>"` | Remove or rename the key (top level, `files`, a file entry, `rules` or a patch). Keys are checked in code-point order, so the first unknown key in that order is named. |
| `pack <dir>: field "<path>" has the wrong type` | Give the field its schema type (`files.blocks.path`, `dependsOn[1]`, `patches[0]`, …). |
| `pack.json in directory <dir> declares id "<id>"` | Make `id` equal the directory name. |
| `pack <id>: unsupported packVersion <n>` | Use `"packVersion": 1`. |
| `pack <id>: unknown kind "<k>"` | Use one of the five kinds. |
| `pack <id>: file path "<p>" must be a file name inside the pack directory` | Use a lowercase `*.json` name in the pack directory, never `pack.json`. |
| `pack <id> patch <pid>: unsupported op "<op>"` | Only `extend` exists (T-DATA-043 adds more). |

### Load order (both mirrors, identical text)

| Message | Fix |
|---|---|
| `pack <parent> depends on unknown pack <id>` | Add the pack or fix `dependsOn`. |
| `pack dependency cycle: a -> b -> a` | Break the cycle; the path starts at the first repeated pack. |
| `unknown pack <id>` | The requested root has no pack.json. |

### Composition (both mirrors, identical text)

`ComposePacks` / `composePacks` (T-DATA-033; the loaders run it since T-DATA-035)
reports the first error in this order: file-record index, extends, mode, play set.

| Message | Fix |
|---|---|
| `duplicate <collection> id "<id>" in packs <a> and <b>` | Two packs of the closure (named in load order) declare the same id; rename one. Mode files and `modes` share the `modes` id space, and extend results count even when their pack is not in play. |
| `duplicate <collection> id "<id>" in pack <a>` | One pack declares the id twice (in a file, or a file record and an extend); rename one. |
| `pack <p> <collection> record <i> has no id` | Give the record a non-empty string `id`. |
| `pack <P> patch <id>: unsupported collection "<c>"` | Extend only `blocks`, `pawns`, `cards`, `controlCards`, `threats` or `missions`. |
| `pack <P> patch <id>: <collection> target "<t>" is not available` | Target a file record of a pack in P's own closure (P included); an extend result cannot be a target. Add the owning pack to `dependsOn` or fix `target`. |
| `pack <P> patch <id>: set must be an object` | Write `set` as a JSON object (an RFC 7396 merge patch). |
| `pack <P> patch <id>: set may not change id or expansion` | Remove `id` and `expansion` from `set` (even as `null`); the loader sets both. |
| `pack <root> declares no default mode` | Give the root a `defaultMode`, or request a mode explicitly. |
| `unknown mode "<id>"` | Request (or default to) a mode declared in the closure. |
| `mode "<m>" plays pack <p> outside the loaded packs` | List only packs in the root's closure in `expansions`. |
| `mode "<m>" plays library pack <p>` | Remove the library from `expansions`; a library is never played. |
| `mode "<m>" expansions must be a list of pack ids` | Write `expansions` as an array of pack-id strings. |

### Loaders (both mirrors, identical text)

| Message | Fix |
|---|---|
| `spec validation manifest has no entry for pack <root>; run …` (v1: `… for expansion <root>; …`) | Run `bun tools/validate-spec.ts`; the root must be a pack whose files all exist. |
| `validated spec file is missing: <path>; run …` / `spec validation manifest is stale for <path>; …` | Restore the file, or rerun validate-spec after a deliberate edit. |
| `pack <root>: <path> is not listed in its validation manifest entry; run …` | A declared file (or a closure pack.json, or `block-layouts.json`) is missing from the root's entry; rerun validate-spec. |
| `spec validation manifest v1 cannot validate spec/data/<root>/pack.json; run …` | A pack directory needs the v2 manifest (T-DATA-036); rerun validate-spec, which writes v2. |
| `pack <root> is a library and cannot be loaded as a game` | Load a base, expansion, promo or homebrew pack. |
| `mode "<m>" plays packs <p, …> but none declares <collection>` | The selected mode's play set has no `blocks`, `pawns` or `cards` (checked in that order), so it cannot be played (Shadowraiders until T-PLAY-002); pick a mode whose `expansions` include a pack with that collection. |
| `pack <root> declares no threats in its packs` | No pack of the root's closure declares a `threats` file. |
| `pack <root>: spec/data/block-layouts.json is missing` | v2 only: restore the layout registry. |
| `expand <file>: <behaviour message> at <site>` | The site is `blocks[<i>].effects.<slot>` or `cards[<i>].effects[<j>]` of a file record, or `patches[<k>].set.…` of an extend result in `<file>` = its pack.json; fix the `{use}` reference (ADR-0027 messages). |
| `parse <file>: …` | Repair the JSON (trailing data is rejected); `the file must be a JSON object` / `"<collection>" must be a list of records` for a malformed collection file. |

### Structure checks (`tools/pack-lib.ts`, from validate-spec)

Every message starts with the file to change and ends with the fix.

- `spec/data/<dir>/ has no pack.json; …` and `spec/data/<file> is not inside a pack; …`:
  every directory is a pack; only `block-layouts.json` and the editor-only
  `block-layout-overrides.json` may sit directly in `spec/data/`.
- `spec/data/<id>/pack.json: <decode message>` and
  `spec/data/<id>/pack.json: $.<path> <schema message> (spec/schema/pack.schema.json)`.
- Dependencies: `pack <id> depends on unknown pack <dep>; fix dependsOn` names only the
  pack.json that declares the missing dependency, never the packs that depend on it.
  A cycle is reported once, on the pack.json of its member with the lowest id, as
  `pack dependency cycle: <lowest> -> … -> <lowest>; fix dependsOn`. A pack whose
  closure fails only because of one of these errors gets no closure-based kind
  errors until it is fixed.
- Kind rules: `<kind> pack <id> may depend only on library packs, …`,
  `… must declare a <collection> file under files`, `… must declare defaultMode, …`,
  `… must list its spec/inventory.json product ids in products`,
  `… may not declare <field>; remove it`, `… must have a base pack in its dependsOn closure; …`,
  `… may not depend on a homebrew pack; …`, `… may declare only a behaviours file, …`.
- `defaultMode "<m>" is not a mode of pack <id>; …`.
- `declared <collection> file spec/data/<id>/<path> does not exist; …` and
  `spec/data/<id>/<file> is not declared in spec/data/<id>/pack.json; …`
  (`README.md` and other non-JSON files are allowed).
- Rules: `rules.prefix <P> is already used by pack <other>; …`,
  `rules landing DOCS/rules/<id>.md is missing; …`,
  `rules transcript <t> must be named DOCS/rules/transcripts/<id>-<rulebook|components>.<lang>.md`,
  `rules transcript <t> does not exist; …`.
- Identity: `spec/knowledge/taxonomy.json has no game:<id> tag; add it`,
  `… is not a game in DOCS/artifacts/source-catalog.json; …`, `… has no ingest recipe; …`,
  `DOCS/artifacts/source-catalog.json: game <g> is not a pack; …`,
  `spec/ingest/<file>: game <g> is not a pack; …`, and the homebrew opposites.
- Provenance: `provenance spec/provenance/<id>.json is missing or not valid JSON; …`,
  `spec/provenance/<id>.json: files lists <key>, which … does not declare; …`,
  `… files has no entry for declared <key>; …`,
  `… records key <kind>/<rid> is not a record of pack <id>; …`.

### Record checks (`tools/pack-lib.ts` phase "records", from validate-spec)

T-DATA-032 starts the record phase with the pack-identity rules that replace the
closed game enums; T-DATA-034 adds the schema, id, homebrew, inventory and card
rules (the id, layout and card messages keep validate-spec's former
`<pack>/<file>` labels).

- `<id>/<file>: <schema message>` against the schema the file declares
  (`spec/data/<id>/<file>: declared schema <s> is missing or not valid JSON; …`
  when it cannot be read; `… cannot parse: …; fix the JSON` for a broken file).
- `<id>/<file> has invalid or duplicate record id <rid>` and
  `<id>/<file> block <rid> must use a layout declared in spec/data/block-layouts.json`.
- `spec/data/<id>/<file>: <kind> <rid> is also declared in <other file>; official ids are unique per collection across packs (ADR-0028), rename one`
  (extend ids count, as `spec/data/<id>/pack.json patch <pid>`), and
  `mode <m> is also declared in <other file>; mode ids are unique across all packs, rename one`.
- Homebrew: `<kind> <rid> must start with "<id>-"; …`, `<kind> <rid> must set "provisional": true; …`,
  `behaviour <b> may not cite rules; …`, `patch <pid> must start with "<id>-"; …`.
- Inventory: `mode <m> has sourceId "<s>", which is not a mode in spec/inventory.json; fix sourceId`,
  `spec/inventory.json: mode <m> is played by no pack mode; …` / `… is claimed by several pack modes (…); …`,
  `spec/data/<id>/pack.json: product <p> is not a product in spec/inventory.json; …` /
  `… belongs to game <g> in spec/inventory.json, not pack <id>; …`, and
  `spec/inventory.json: product <p> has game <g>, which is not a pack; …`.
- Cards, with `{use}` references expanded in the closure library (moved from
  validate-spec unchanged): `<id>/<file> card <c> target-class restrictions require a pawn or enemy attachment`,
  `… has incompatible printed Delete fields`, `… hand visibility requires a pawn attachment`,
  `… movement restrictions require a pawn attachment`,
  `… has unsupported attachment control timing/target/cost`.
- Block slots: `<id>/<file>: <block>: unknown behaviour "<b>" at blocks[<i>].effects.<slot>` (and the
  other expansion messages of ADR-0027).

- `spec/data/<id>/<file>: <kind> <rid> has expansion "<x>", but pack <id> declares it; set expansion to "<id>" or move the record to pack <x>`.
- `spec/data/<id>/<file>: <kind> <rid> has expansion "<x>", which is not a pack; set expansion to "<id>", the pack that declares it`.
- Mode play sets (`mode` and `modes` files): `mode <m> plays "<p>", which is not a pack; …`,
  `mode <m> plays library pack <p>; a library is never in a play set, …` and
  `mode <m> plays pack <p>, which is outside the dependsOn closure of pack <id>; add it to dependsOn … or remove it from expansions`.

### Materialization checks (`tools/pack-lib.ts` phase "materialization", from validate-spec)

Every mode of every non-library pack is composed with `composePacks`, its owning
pack as load root (`materializeAllModes`; a pack without modes is composed only
to surface its patch errors). Packs are composed in registry-wide dependency
order. Each message is reported once, however many modes reach it; a dangling
reference names every mode that reaches it. While a mode does not compose, its
play-set checks (source rules, references and executable-mode rules) are
skipped; the composition error stands in for them.

- `spec/data/<id>/pack.json: mode <m> does not compose: <composition message>; …`
  (`pack does not compose: …` for a pack without modes). The message is reported
  by the lowest pack that reaches it, against the pack.json of the pack it blames
  (the patching pack, or the pack holding a record without an id or a duplicate
  id); when that is not the load root it reads `mode <m> of pack <root> does not compose: …`.
- Every extend result, built as the composer builds it: `pack <P> patch <pid> builds <kind> <pid> where <schema message> (<schema>); fix set`,
  `… without "provisional": true; …` (homebrew),
  `pack <P> patch <pid>: set at <site> must null <keys> to replace the effect`,
  `pack <P> patch <pid>: set has a {use} behaviour reference at <path>; …`,
  behaviour expansion errors at `patches[<k>].set.…`, the layout rule and the card rules
  (labelled `<P>/pack.json`).
- On each play set, with block `{use}` references expanded: the block and control-card
  source rules (`tools/validate-blocks.ts`; formerly Speedrunners only), and closed
  references: `control card <c> subject <kind> <id> is not in the play set of mode <m> (packs …); …`
  (`… is not in the play sets of modes <m> (packs …), <m2> (packs …); …` when several modes reach it),
  `block <b> space <s> threatId <t> is not in …`, `mission <m> reward pawnId <p> is not in …`.
- A mode without `setup` steps is executable: `mode <m> (packs …) has no setup steps, so it must be executable, but no played pack declares <collection>; …`,
  `… must put exactly one isCentralCore block in play, not <n>; …` and
  `… needs a starter pawn (isStarter) in play; …`.

### Op catalog checks over packs (`tools/ops-lib.ts`, from validate-spec)

ops-lib checks the effects of every declared `blocks`, `pawns` and `cards` file
and every extend result. Labels are the file path, or
`spec/data/<P>/pack.json patches[<k>]` for an extend result. Each `{use}` resolves
in the behaviour library of the record's pack closure. (The former "suspending
underControl node vs any on-icebreak card" play-set constraint was lifted with
the continuation stack, T-DATA-024.) `behaviourErrors`
checks every pack's behaviours file under its own path.

### Validation manifest and recipe targets (validate-spec)

- `manifestEntries(root, registry, 2)` writes the v2 manifest (T-DATA-036): one
  entry keyed `pack` per pack, in id order, listing `spec/schema/pack.schema.json`
  and, for every pack of its closure, its pack.json, its declared files and their
  schemas, plus `spec/data/block-layouts.json` with its schema when a closure pack
  declares blocks or extends one. Files are deduplicated and sorted by path. An
  entry is written only when every file it lists exists. `effect.schema.json`,
  `spec/engine/ops.json` and `spec/data/block-layout-overrides.json` are never
  listed: no loader reads them.
- `manifestEntries(root, registry, 1)` is the v1 derivation validate-spec wrote
  in T-DATA-034/035 (one `expansion` entry per non-library pack: its own files and
  schemas, its closure's library files, and the layout files when it declares
  blocks). No tool writes it now; the loaders reject a v1 entry beside a
  pack.json.
- Recipe targets (`recipeTargetErrors`; each distinct target once, however many
  profiles name it; a recipe game that is not a pack and an undeclared target that
  does not exist yet are skipped):
  `spec/ingest/<g>.recipe.json target <path> (<schema>) differs from the <collection> file pack <g> declares, …; make the recipe target and spec/data/<g>/pack.json agree`,
  and `spec/ingest/<g>.recipe.json target <path> exists but pack <g> does not declare its <collection> file; declare it before importing records: bun tools/scaffold.ts pack-file <g> <collection> …`
  (validate-spec still schema-checks such a file; the scaffold adopts it as is
  when it is a JSON object with the collection's array).

### Elsewhere

validate-spec reports `knowledge entry <e> has invalid expansion <x>; it must be a pack id under spec/data/`,
and `bun tools/work-queue.ts --check` reports
`tasks/queue.json: $.items[<i>] (<item id>) has game <g>, which is not a content pack; …`.

## Adding a pack

1. For an official or library pack, first catalog its sources
   (`DOCS/artifacts/source-catalog.json`) and add `spec/ingest/<id>.recipe.json`;
   for an official pack also its products in `spec/inventory.json`.
2. `bun tools/scaffold.ts pack <id> --kind <kind> --depends <packs>` writes
   `spec/data/<id>/pack.json` (with the inventory products of an official
   kind) and its README and adds the `game:<id>` tag to
   `spec/knowledge/taxonomy.json`; for an official kind it also writes
   `spec/provenance/<id>.json` and, with `--rules-prefix`, the registered
   `DOCS/rules/<id>.md` landing page. Add the transcripts to `rules.transcripts`.
3. `bun tools/scaffold.ts pack-file <id> <collection>` per data file: it writes
   the file under its default name (or the recipe target's), or adopts an
   existing undeclared file there, and declares it under `files`. Set `defaultMode` once the modes file holds a mode.
4. `bun tools/packs.ts check` (the same checks validate-spec runs) and
   `bun tools/packs.ts closure <id>` (load order and manifest files).
5. Run `bun tools/validate-spec.ts`, then `bun tools/build-knowledge.ts` and
   `bun tools/work-queue.ts`, and update [the domain model](domain-model.md).

### Homebrew checklist

- `kind: "homebrew"`, a base in the closure, a `defaultMode` of its own.
- Every record, extend id, behaviour and mode id starts with `<id>-` and is
  `provisional: true`.
- No `products`, `rules`, ingest recipe or source-catalog entry; provenance is
  optional.
- Its modes list only packs in its closure; official modes never list it.
- A pack composes the existing effect vocabulary. A new mechanic needs an
  `implement-op` item ([work queue](work-queue.md)), not a pack.

## Worked example: the `neon-heist` homebrew pack

`spec/data/neon-heist/` (T-DATA-042) is the Phase 6 proof that a pack needs no
engine, loader or tool change. It was built with these commands and edits only:

1. `bun tools/scaffold.ts pack neon-heist --kind homebrew --depends speedrunners`
   wrote `pack.json` (`files: {}`) and the README, and added the
   `game:neon-heist` taxonomy tag. A homebrew pack gets no provenance file.
2. `bun tools/scaffold.ts pack-file neon-heist modes`, then `… behaviours` and
   `… cards`, wrote the three files and declared them under `files`.
3. In `pack.json`: `"defaultMode": "neon-heist-run"` and one patch,
   `{"op": "extend", "collection": "blocks", "target": "data-haven", "id":
   "neon-heist-data-vault", "set": {"name": "Neon Heist Data Vault",
   "assetRefs": null, "provisional": true}}`. Data Haven has no `assetRefs`,
   so the `null` delete is a no-op kept as an example; the loader sets
   `expansion: "neon-heist"`.
4. In `modes.json`: mode `neon-heist-run`, `expansions: ["speedrunners",
   "neon-heist"]`, with the numbers of `speedrunners-quick-match` and
   `provisional: true`.
5. In `behaviours.json` (replacing the scaffold's example): behaviour
   `neon-heist-payout`, surface `card`, `with: {amount}`, expanding to
   `{"kind": "gain-bonus", "amount": {"$with": "amount"}}` (no `trigger`, so
   the default `on-play`), provisional, with no `rules` and one example. In
   `action-cards.json`: card `neon-heist-payday` (Icebreaker, movement 1),
   whose only effect is `{"use": "neon-heist-payout", "with": {"amount": 2}}`.
   `gain-bonus` is an implemented card op. The card is homebrew, so the official
   op catalog does not list it (ADR-0028 decision 14). The effect was authored
   on `on-play` because, before the continuation stack (T-DATA-024), an
   `on-icebreak` card effect could not share a play set with a block whose
   `underControl` node suspends. That restriction is lifted: a successful
   Icebreak now defers the card's `on-icebreak` effects behind such a node's
   choice. The card keeps `on-play`, so the pack and its generated outputs are
   unchanged; moving it to `on-icebreak` is now a one-key data change.
6. `bun tools/validate-spec.ts && bun tools/build-knowledge.ts && bun
   tools/work-queue.ts`, then `bun tools/packs.ts check`.

The result:

- `loadMode("neon-heist", "neon-heist-run")` (also the pack's default) plays 26
  blocks (the 25 Speedrunners blocks plus the extend) and the Speedrunners cards
  plus Payday. `newGame` accepts it with `allowProvisional` (the experimental
  profile), and Payday's expanded effect resolves through the existing
  `gain-bonus` op. The mode being provisional is not enough on its own: strict
  construction rejects any mode that plays the canonical Speedrunners blocks
  ("unsupported block placement effects in official content"), whether or not
  the mode is provisional, exactly as it rejects `speedrunners-quick-match`.
  Both tests assert that boundary.
- `loadDefault("speedrunners")` and `loadMode("neon-heist",
  "speedrunners-quick-match")` hold no `neon-heist-*` record (decision D3). The
  Go test `TestHomebrewPackLoadsWithoutEngineChanges` and the TS test "homebrew
  pack loads without engine changes" (`impl/ts/test/homebrew-pack.test.ts`)
  assert this on the canonical data.
- The block editor needed no change. `/api/packs` lists the pack, and because it
  declares a cards file, the action-card editor shows an empty Neon Heist source
  group and offers it as an Expansion option. It declares no blocks file, so the
  block editor does not list it.
- Generated files: a new `neon-heist` manifest entry (the speedrunners closure
  plus the pack's four files, 22 files); knowledge entries `game/neon-heist`,
  `block/neon-heist-data-vault` (file path `spec/data/neon-heist/pack.json`, no
  provenance), `mode/neon-heist-run` and `action-card/neon-heist-payday`, all
  provisional; and the queue input
  `spec/data/neon-heist/pack.json`. Homebrew data files are not queue inputs,
  and homebrew records get no verify-record items.
- **Known gap in the generated game entry.** `bun tools/build-knowledge.ts`
  writes the same game entry for every pack, so `game/neon-heist` is labelled
  `cataloged` and cites `README.md` and `spec/inventory.json`, although a
  homebrew pack has no inventory product. The follow-up is tracked in
  `tasks/BACKLOG.md` (T-DATA-043 notes).

## Related

- [ADR-0028](adr/0028-content-packs.md) and [domain model](domain-model.md#content-packs-and-play-sets)
- [Parity contract](parity.md) for the mirrored pack symbols
- [`MEMORIES/content-packs.md`](../MEMORIES/content-packs.md)
