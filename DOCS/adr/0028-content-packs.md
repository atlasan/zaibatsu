# ADR-0028: Content ships as packs: dependency closure for availability, mode expansions for play

- Status: accepted
- Date: 2026-12-08
- Related: T-DATA-030…048 in [the backlog](../../tasks/BACKLOG.md), [content packs guide](../content-packs.md), [pack schema](../../spec/schema/pack.schema.json), [parity](../parity.md), [domain model](../domain-model.md), [memory](../../MEMORIES/content-packs.md), [ADR-0027](0027-effect-op-registry.md)

## Context

Game content lives in `spec/data/<game>/` as one directory per product, but nothing declares what a directory is. The loaders, validate-spec, build-knowledge, the work queue and the block editor each hard-code the two game names, their file lists and the `SR`/`SH` rule prefixes. Shadowraiders extends Speedrunners (SH-SETUP-001), but no data says so: a Shadowraiders mode such as Outbreak plays Speedrunners blocks, while `Load("shadowraiders")` would have to guess where they come from. The data-driven plan (Phase 3, not the roadmap's "Phase 3 — Shadowraiders expansion") needs one declared unit of content that an official expansion, a promo or a homebrew variant can ship as, without engine changes and without a homebrew pack ever changing official play.

## Decision

1. **A pack is a directory `spec/data/<id>/` with a `pack.json`** (`spec/schema/pack.schema.json`). Packs are found by listing directories; there is no central registry file. Every directory under `spec/data/` needs a pack.json; only the listed top-level files (`block-layouts.json` and the editor-only `block-layout-overrides.json`) may sit beside them. The identity chain is checked: pack id = directory = source-catalog game = recipe game = `spec/provenance/<id>.json` = knowledge `game:<id>` = record `expansion` = work-queue `game`. pack.json has no top-level key named after a collection, because the record walks treat such keys as record lists.
2. **Two relations.** `dependsOn` is *availability*: what is loaded, hash-checked and referenceable, including the behaviour library. A mode's `expansions` is the *play set*: which packs' records reach `GameData`; when absent it is the mode's owning pack. A library is never in a play set.
3. **`GameData` depends only on the selected mode.** Official modes can list only packs in their own closure, and homebrew is never in an official closure, so a merely loaded homebrew pack never alters an official mode.
4. **Load order** is depth-first post-order over `dependsOn` in declared order, each pack once, root last. One pure function per mirror (Go `PackLoadOrder`, TS `packLoadOrder`); the tools import the TS one.
5. **Ids are unique per collection across the loaded closure**, within one pack as well as across packs; the loaders reject a duplicate. validate-spec also enforces registry-wide uniqueness for official packs and mode ids. Homebrew records, extend results and modes carry the `<packId>-` prefix. The engine keeps bare-id lookup.
6. **Patches have one op, `extend`,** in this phase: a new record built from a target file record in the patcher's closure by an RFC 7396 merge on the raw JSON tree, before typed decode and before behaviour expansion. The loader sets `id`, and sets `expansion` to the patching pack when the target has that key. `override` and `remove` are specified for later (T-DATA-043) and not built.
7. **The central-core rule stays per load.** validate-spec enforces "exactly one central core" per mode only for modes without `setup` steps, the only executable ones; modes with setup steps (Outbreak, Total War, …) are T-PLAY-002 and T-DATA-044.
8. **The validation manifest version picks the code path.** v1 is the frozen `provisional-v1` corpus and loads through a synthesized legacy descriptor; v2 is keyed by `pack`, and each entry lists the pack's whole closure. Both run one pipeline. A v1 manifest beside a pack.json is an error, so canonical data never silently falls back. Loaders verify the root entry only and refuse to read a file it does not list.
9. **Kinds** are `base`, `expansion`, `promo`, `homebrew` and `library`. Kinds affect validation only; the loaders treat every kind alike, except that a library cannot be a load root.
10. **No domain or engine change.** No new `GameData` or `Mode` field. Go `Expansion` stays a string newtype documented as "pack id"; TS `Expansion` becomes `PackId = string`. `rulesVersion` stays `source-v21`; every feature golden and the 22 frozen fixture files stay byte-identical.
11. **`Modes` keeps its meaning:** the `modes`-collection records across the closure in load order, or `[Mode]` when there are none, in both mirrors.
12. **Failures are explicit.** `Load("shadowraiders")` fails with `mode "shadowraiders" plays packs shadowraiders but none declares blocks`; `LoadThreats(pack)` returns the threats available in the closure.
13. **The behaviour library composes with packs** as ADR-0027's "Addendum: behaviours" fixed it: references are expanded at load time on the raw tree, after extends (point 1); the loaders check names and the spec gate checks types (point 2); a missing library is an empty one, so the frozen corpus loads unchanged (point 3). The library is the closure's `behaviours` collection; `loadBehaviours` and `parseBehaviours` keep their contracts.

## Consequences

- Content gains a declared shape that every tool can read instead of hard-coding two games, and a homebrew pack can be built from data alone (proved by T-DATA-042).
- Delivery is staged so each slice lands green on its own: descriptors and structural checks (T-DATA-031), open enums (T-DATA-032), the pure composition core (T-DATA-033), pack-driven validation that reproduces today's manifest byte-for-byte (T-DATA-034), one loader pipeline under the v1 manifest (T-DATA-035), the v2 flip (T-DATA-036), pack-driven knowledge, docs and queue tools (T-DATA-037), justified knowledge corrections (T-DATA-038), agent tooling (T-DATA-039) and the block editor (T-DATA-040). `golden/loader-characterization.json` (T-DATA-030) is never refreshed during the wave.
- A v2 closure entry couples packs: a stale Speedrunners file also blocks `LoadThreats("shadowraiders")`. This is intended (closure = availability); one validate-spec run regenerates every entry.
- Packs compose the existing effect vocabulary only. A pack cannot add ops, bindings, predicates or surfaces; a new mechanic is an `implement-op` item. How the official `op.data` lists treat homebrew and extend records is decided with T-DATA-034 and recorded here then.
- Deferred: `override`/`remove` (T-DATA-043), `mode.centralCores` (T-DATA-044), pack-scoped layouts (T-DATA-045), per-pack transcript profiles (T-DATA-046), folding `mode.json` into `modes.json` (T-DATA-047) and deriving the `play.ts` checksums from packs (T-DATA-048, after T-DATA-026).

## Alternatives considered

- **A central registry file listing packs.** Rejected: a second source of truth beside the directories. Discovery by directory plus a required pack.json gives the same guarantee.
- **The dependency closure as the play set.** Rejected: loading Shadowraiders would put every Speedrunners record in play for every mode, and a loaded homebrew pack would leak into official modes.
- **Absence-based legacy fallback** (no pack.json means legacy). Rejected: a deleted pack.json would silently switch canonical data to the legacy path. The manifest version decides instead.
- **Two permanent loader paths** (legacy and pack). Rejected: one pipeline with a synthesized legacy descriptor keeps the frozen corpus loading without duplicated logic.
- **Override and remove patches now.** Rejected until a consumer exists; `extend` covers variants without changing any existing record.
