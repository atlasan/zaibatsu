---
title: Effect ops live one per file and match the shared catalog
type: decision
---
Typed effects dispatch through an op registry in each mirror (ADR-0027). Each op has one file per mirror: Go `impl/go/internal/engine/op_<snake_id>.go` registers from `init()` via `registerOp`, and TS `impl/ts/src/engine/op-<id>.ts` exports `op = defineOp(...)` listed in `ops-index.ts`. A binding table maps `(surface, kind)` to an op. Reserved, unknown and string-form kinds fail closed outside the provisional-v1 fixture (`validateDeclaredOps`, T-DATA-009); delegated card kinds are accepted. `spec/engine/ops.json` is the catalog, and both registries must equal it (`TestOpRegistryMatchesCatalog`, `impl/ts/test/ops-catalog.test.ts`). `tools/ops-lib.ts` checks it from validate-spec.

**Why:** One shared switch per mirror gave no proof that both languages handled the same kinds. A per-op file lets parallel agents add or port effects without conflicts, and the catalog makes every schema kind's disposition explicit.

**How to apply:** Engines never read `ops.json`; it is not in the validation manifest. Keep TS registration lazy: never read an imported value at an op module's top level, and keep `ops-define.ts` type-only. In Go, never call `boundOp` from a package-level var initialiser. When moving legacy code into an op, copy it verbatim per mirror. Record any Go/TS difference as `knownDivergence` with a task id instead of fixing it in the move. The shared characterization tables must not change in a pure move. Start a new or ported op from its `planned` catalog entry with `bun tools/scaffold.ts op <id>` (the `implement-op` queue item, T-DATA-010), never by hand; a port waits until its surface's `dispatch` is `registry`.
