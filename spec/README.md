# Shared specification

`spec/` is the language-neutral contract consumed by both engine mirrors.
It contains no executable game behavior.

| Location | Role |
|----------|------|
| `schema/` | JSON Schema definitions for individual content records |
| `schema/effect.schema.json` | Effect vocabulary node (T-DATA-011): the canonical `vocab-*` definitions, copied byte-identically into `block.schema.json` and `action-card.schema.json` (checked by `tools/ops-lib.ts`); not in the validation manifest itself |
| `engine/ops.json` | Effect-op catalog (ADR-0027): a contract both mirrors' op registries must equal; read by tests and `tools/ops-lib.ts`, never by the engines ([workflow](engine/README.md)) |
| `data/<pack>/` | Shared mode and game-content JSON of one content pack (ADR-0028) |
| `data/<pack>/pack.json` | Pack descriptor: id (= directory), kind, `dependsOn`, data files by collection with their schemas, extend patches and rule docs. Read by `tools/pack-lib.ts` (validate-spec); the loaders adopt it in T-DATA-035. See [content packs](../DOCS/content-packs.md) |
| `data/shared/behaviours.json` | Behaviours library (T-DATA-012): named reusable effects that block slots and card effects may reference as `{"use": id, "with": {...}}`; both loaders expand references before typed decode, and the file is in every validation-manifest closure entry. No canonical record uses one yet |
| `schema/pack.schema.json` | Shape of a pack descriptor; each declared file's `schema` is pinned by const, and `tools/pack-lib.ts` checks the rules the schema subset cannot express |
| `schema/behaviour.schema.json` | Shape of one behaviour; `tools/ops-lib.ts` (`behaviourErrors`) checks its `with` schemas, `$with` names, examples and every use site |
| `validation/manifest.json` | Generated checksum gate proving `tools/validate-spec.ts` last approved the executable data bundle: version 2, one entry per content pack listing its whole dependency closure (T-DATA-036) |
| `provenance/<pack>.json` | Source evidence for canonical transcriptions; required for base, expansion and promo packs, whose `files` keys must equal the declared data files |

## Content workflow

1. Identify the source artifact in
   [`DOCS/artifacts/source-catalog.json`](../DOCS/artifacts/source-catalog.json).
2. Record rule facts or ambiguity decisions in `DOCS/rules/`.
3. Extend a schema before using a new data field.
4. Add the content data and a provenance entry with source id plus a page/card
   locator. Mark evidence `verified` only after the source check.
5. Update both data loaders/domain types, the domain model and parity contract.
6. Add equivalent Go and TypeScript behavior tests.

## Validation status

`bun tools/validate-spec.ts` is the schema authority for the executable shared
bundle. It validates every content pack's declared files against the schemas
their `pack.json` declares, then writes `spec/validation/manifest.json` (version
2) with the approved file checksums: one entry per pack, listing the pack's whole
dependency closure.

Both Go and TypeScript loaders require that manifest and verify every hash of
the load root's entry before loading `spec/data`, and read only files that entry
lists. A v1 manifest is accepted only without pack.json files (the frozen
`spec/fixtures/provisional-v1/` corpus). A data or schema edit therefore fails loudly
until the validation step is rerun. The loaders still keep their light
post-parse structural checks as a final engine-facing guard.

## Provisional data

The current Speedrunners corpus mixes verified records with provisional fixtures. Each record retains its actual source maturity; complete official-match readiness remains open. Preserve `spec/fixtures/provisional-v1/` and use explicit regression loaders for historical scenarios. Remove a provisional marker only after the relevant transcription, interpretation and provenance checks complete.
