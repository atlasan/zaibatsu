---
title: Content ships as packs; the mode's play set is not the dependency closure
type: decision
---
Every directory under `spec/data/` is a content pack declared by its `pack.json` (ADR-0028, `spec/schema/pack.schema.json`, guide `DOCS/content-packs.md`). `dependsOn` decides *availability* (what is loaded, hash-checked and referenceable, including behaviours); the selected mode's `expansions` decides the *play set* (which packs' records reach `GameData`). The validation manifest version picks the path: v1 is the frozen `provisional-v1` corpus (synthesized legacy descriptor), v2 entries are keyed by `pack` and list the pack's whole closure. Ids are unique per collection across the closure; homebrew ids carry the `<packId>-` prefix. pack.json never has a top-level key named after a collection (`blocks`, `modes`, …).

**Why:** Shadowraiders modes play Speedrunners blocks, and a homebrew pack must never change official play. Treating the closure as the play set would put every loaded record in every mode; an absence-based legacy fallback would let a deleted pack.json silently switch canonical data to the legacy path; and record walks (task-lib `verifyRecords`, knowledge) read any top-level collection-named key as records.

**How to apply:** add content to a pack and declare the file under `files` with its pinned schema; never hard-code a game list in a new tool, read packs through `tools/pack-lib.ts` (which reuses the loaders' `decodePack`/`packLoadOrder`). Keep `PackCollections` / `PACK_COLLECTIONS` equal to the schema's `files` order. Until T-DATA-035/036 the loaders still read the v1 manifest and ignore pack.json; `bun tools/validate-spec.ts` already runs the registry and structure checks.
