# ADR-0027: Effect ops dispatch through registries checked against a shared catalog

- Status: accepted
- Date: 2026-11-27
- Related: T-DATA-004 in [the backlog](../../tasks/BACKLOG.md), [catalog](../../spec/engine/README.md), [parity](../parity.md), [domain model](../domain-model.md), [memory](../../MEMORIES/effect-op-registry.md)

## Context

Typed block effects were resolved by one hand-written `switch` per mirror (`applyTypedBlockEffect`). Every new printed effect edited the same switch in both languages. Nothing proved the two switches handled the same kinds, or that each schema kind was executed, reserved or deliberately inert. Unknown kinds fell through silently. The data-driven plan (Phase 4, not the roadmap's game-modes phase) needs a stable unit of executable effect that agents can add, port and verify in parallel.

## Decision

1. **One op per file.** An op has a surface-agnostic kebab id and one handler per mirror. The Go handler is `internal/engine/op_<snake_id>.go`, registered from `init()` via `registerOp`; it records its file with `runtime.Caller`. The TS handler is `src/engine/op-<id>.ts`, exporting `op = defineOp({...})` and listed in `ops-index.ts` between marker lines.
2. **A binding table** maps `(surface, kind)` to `op`, `reserved`, `delegated` or `legacy`. Dispatch looks up the bound op (`boundOp`). An unbound kind fails closed (T-DATA-009): construction rejects it outside the frozen fixture (`validateDeclaredOps`), and dispatch errors except for a delegated card kind.
3. **The catalog `spec/engine/ops.json` is a contract, never engine input.** Parity tests in both mirrors require each registry to equal it in both directions. `tools/ops-lib.ts` (from validate-spec) holds it to the schemas, `spec/data`, rule modules and cited files. It is not in the validation manifest. If an engine ever loads it, it must join the closure entries of the packs that read it in the validation manifest, with a provisional-v1 fallback.
4. **Pure moves first.** Each existing kind maps 1:1 to an op whose body moves verbatim. Pre-existing Go/TS differences are copied per mirror and recorded as `knownDivergence` with a task id (T-DATA-015, T-DATA-016), never fixed in the move. Constructor validators stay whole-block; ops only name their owning validator.
5. **TS registration is lazy and TDZ-safe.** `ops-define.ts` is a leaf with type-only imports. `ops-registry.ts` builds its index on the first lookup. Op modules never read an imported value at module top level. In Go, no package-level variable initialiser may call `boundOp`, because `init()` has not run yet.
6. **Randomness** stays the injected seeded RNG (`State.RNG` / `state.rng`) reached through the op context.

## Consequences

- Adding or porting an effect is local: one catalog entry, two op files and two tests. The registry parity and characterization tests catch drift between the mirrors, and between code and catalog.
- Slice 1 (T-DATA-004) moves the block switch only. Feature goldens, the 22 frozen fixture files and `rulesVersion` `source-v21` are unchanged. Later slices move the card surface (T-DATA-005), search eligibility and bonus demand (T-DATA-006) and constructor validators (T-DATA-007). Constructor precedence is aligned (T-DATA-008) and unbound kinds fail closed (T-DATA-009) before agent tooling and composition land.
- TS `placePawnEffect` becomes an exported engine function so `op-place-pawn.ts` can call it.

## Alternatives considered

- **Engines load `ops.json` at runtime.** Rejected: it would add a runtime input to both loaders, the manifest and the frozen-fixture fallback, for metadata the engines do not need.
- **Generated registration code or schema `$defs`.** Rejected: generated code conflicts with parallel edits and hides the mapping. Hand-written one-op files plus parity tests give the same guarantee.
- **One op file per (surface, kind).** Rejected: `place-pawn` serves blocks and cards with one resolver. Surface-specific kinds with colliding names (card `area-attack`) stay separate bindings.

## Addendum: vocabulary (T-DATA-011)

Status unchanged (accepted). A block slot or card effect may be an **effect node** `{op, trigger?, when?, target?, params?, text?}` instead of a legacy `{kind, ...}` descriptor; the grammar lives in `spec/schema/effect.schema.json`, whose `vocab-*` definitions are copied byte-identically into the block and action-card schemas (no generated schema text).

1. **Nodes name ops, not kinds.** A primitive node resolves through its op exactly as its binding's legacy descriptor on that surface would: the engines build that descriptor from the node params (`nodeEffect`), so no op resolver changes. A **composer** op (catalog `class: "composer"`, `nodeParams`) has no binding and resolves child nodes; `sequence` is the first.
2. **Ops declare their class and suspension.** `OpDef` carries `Class`, `Suspends` and `NodeParams`, compared with the catalog. Composer steps must never suspend; a continuation stack for suspending steps is deferred (T-DATA-024, since delivered: see its addendum).
3. **Go decodes nodes strictly.** `BlockEffect` / `CardEffect` decode an `op` object into `EffectNode` with unknown fields rejected, so Go's default decoder cannot drop node keys (`TestTypedDecodeDropsNothing`), and reject an unexpanded `use` reference. The TS loader applies the same checks to its raw JSON.
4. **Fail closed on what cannot be policed.** Construction rejects nodes with `when` (no predicate yet) or a `target` selector, and primitive nodes whose op is owned by a whole-block constructor validator: those validators read the legacy slot descriptor, so they cannot see inside a node, and their ops re-read that descriptor when they resolve. Lifting this needs node-aware validators.
5. **No content adopts nodes in Phase 4.** Feature goldens stay byte-identical; `golden/op-sequence.json` is the synthetic cross-mirror proof.

## Addendum: for-each and when (T-DATA-013)

Status unchanged (accepted). Point 4 of the vocabulary addendum is narrowed: a node `target` and a `when` are now accepted where the engines can execute them.

1. **Selectors belong to the op.** An op declares the node `target` selectors it accepts (catalog `selectors`, `OpDef.Selectors`, parity-checked); a node naming it must give one of them, and every other op takes no target. Only the composer `for-each` declares selectors (`each-player`, `each-controlled-pawn`).
2. **Iteration rebinds the actor only.** `for-each` resolves its steps once per selected actor in `s.Players` order, changing only the context actor, so its steps must be actor-scoped primitives (catalog `actorScoped`) that never suspend. It is atomic: actors, step guards and the summed step `Demand` are read before anything changes, and one `RequireBonusReserve` check rejects a shortfall before the first step resolves.
3. **Predicates are registered like ops.** A `when` names a predicate registered from its own file per mirror (`predicate_<snake_id>.go` / `predicate-<id>.ts`) and catalogued under `predicates`; both registries must equal the catalog. Construction rejects an unknown predicate or invalid params; at resolution a node whose guard fails resolves to nothing. The first predicate, `actor-controls-pawns`, landed with `for-each`, its first consumer.

## Addendum: choice and optional (T-DATA-014)

Status unchanged (accepted). Effect nodes may now suspend for a player's decision.

1. **A composer suspends only through an effect choice.** `choice` (pick one option) and `optional` (pick one option or `skip`) open a PendingChoice of kind `effect-choice` for the context actor; options are offered when their `when` holds and a dry run on a cloned state resolves them without error, so a `choice` (no `skip`) never strands its chooser. Options never suspend, so no composer nests a suspending node until a continuation stack exists (T-DATA-024, since delivered: see its addendum).
2. **Addressed by node path, re-resolved from data.** The pending choice's `effectId` is the composer node's address `"<surface>:<recordId>:<trigger>#<json-pointer>"` (pointer relative to the authored record). The response re-reads the node from `GameData`, so the state gains no field and existing snapshots are unchanged; the context carries the address (`OpContext.Address`), and composers pass each child its own.
3. **Placement rules keep the chooser defined and the order honest.** On a block an effect choice belongs only in the `underControl` slot (its controller chooses); on a card it must be its trigger's last effect, because later effects would otherwise resolve before the answer; and a block whose `underControl` node suspends cannot coexist with a card `on-icebreak` effect, which a successful Icebreak resolves after it. Both engines and `tools/ops-lib.ts` enforce these rules. (T-DATA-024 lifts the last two: see its addendum.)

## Addendum: continuation stack (T-DATA-024)

Status unchanged (accepted). Composer children may suspend on an effect choice and resume in order. This supersedes the "never suspend" clauses of the vocabulary and choice addenda.

1. **The remainder is state, not a closure.** What would resolve after an open effect choice is kept in `GameState.effectContinuations`, innermost frame last. A frame names a `sequence` or `for-each` node by address (with its next step, or its planned iterations and the next one) or a card trigger's effect list (`card:<id>:<trigger>#/effects`, next position), plus the context actor and coordinate. Frames are re-read from `GameData` like an effect choice, so snapshots, clones and replays carry the stack and resumption is deterministic.
2. **Depth-based insertion.** Each resolver records the stack depth at entry and inserts its own frame there when a child suspends with work left, so inner remainders resume first. The pending-choice reducer resumes frames after the answer and before phase effects, until another decision opens or the game is won.
3. **Only an effect choice suspends a composer.** Primitive pending-choice and batch suspensions are still rejected as composer steps. `choice` and `optional` are actor-scoped, so a card `for-each` may ask every selected actor; on a block an effect choice asks the controller and cannot sit under a `for-each`.
4. **Card order and Icebreak.** A suspending card effect may precede other effects of its trigger, and a block `underControl` effect choice may coexist with card `on-icebreak` effects: a successful Icebreak defers the card's `on-icebreak` effects below the `underControl` remainder.

## Addendum: behaviours (T-DATA-012)

Status unchanged (accepted). Named reusable effects live in `spec/data/shared/behaviours.json`; content references one as `{use, with, trigger?, text?}` in a block slot or a card effect.

1. **Expanded at load time, on the raw tree.** Both loaders expand references before typed decode, so Go's decoder never drops `use`/`with` and the engines never see a reference; `GameData` keeps no library. An expanded body may not hold another reference.
2. **Loaders check names, the spec gate checks types.** The loaders check the id, the surface, the required `with` keys and undeclared keys, with identical messages; `tools/ops-lib.ts` checks `with` types against each behaviour's schema, the examples, and every use site's expansion as an authored effect.
3. **Optional library.** A missing library is an empty one, so the frozen `provisional-v1` corpus loads unchanged without joining the manifest.
4. **No adoption in Phase 4.** Rewriting a canonical record to use a behaviour is a Phase-5 task per record, accepted only with its feature golden byte-identical.
