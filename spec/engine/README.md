# Effect-op catalog

`ops.json` is the shared catalog of executable effect operations
([ADR-0027](../../DOCS/adr/0027-effect-op-registry.md)). Its shape is
[`spec/schema/ops-catalog.schema.json`](../schema/ops-catalog.schema.json).

It is a **contract, not engine input**. Neither engine reads it at runtime,
and it is not in `spec/validation/manifest.json`. Three checks hold it:

- `TestOpRegistryMatchesCatalog` (Go) and `impl/ts/test/ops-catalog.test.ts`
  (TS) require each mirror's op registry to equal it in both directions. They
  compare ops, statuses, hook presence, the registering file, every
  `disposition: "op"` binding with its triggers, and the `delegated` bindings
  (Go `delegatedOpKinds`, TS `DELEGATED_OP_KINDS`; none since T-DATA-023).
- `tools/ops-lib.ts`, called from `bun tools/validate-spec.ts`, checks the
  schema, canonical formatting and sort order. It requires each surface's
  binding kinds to equal the schema enums named in `schemaKinds` (both
  directions), binding triggers to be surface triggers, op `params` to use the
  schema-lib subset, and every typed `spec/data` block effect to sit on a bound
  slot, match its op's `params` (with `kind` removed) and appear in its op's
  `data` list. Every `spec/data` card effect must sit on a bound trigger (the
  surface `defaultTrigger` when absent) and be either delegated or match its
  op's `params` and `data` list. Handlers, test evidence, goldens and rule ids
  must exist. Each op `validator` must appear in `blockValidatorOrder`, whose
  entries must be unique, pair each Go name with the same name starting
  lower-case in TS, and be listed in both mirrors' ordered block-validator
  lists (`block_validation.go` / `block-validation.ts`).
- `TestBlockContentValidatorsCoverCatalog` (Go) and "block content validators
  cover the catalog" (TS) require every op with a `validator` to be owned by
  exactly one entry of that mirror's list, under that name, and every op a list
  entry owns to name it. `TestBlockContentValidatorsFollowCatalogOrder` (Go)
  and "block content validators follow the catalog order" (TS) require each
  list to run in `blockValidatorOrder` (T-DATA-008).
- The shared characterization tables (`ops_characterization_test.go` /
  `ops-characterization.test.ts`) pin dispatch results for every bound,
  reserved and string-form kind.

## Vocabulary

- **Op**: a surface-agnostic kebab id with one handler file per mirror:
  `impl/go/internal/engine/op_<snake_id>.go` (registered in `init()`) and
  `impl/ts/src/engine/op-<id>.ts` (listed in `ops-index.ts`).
- **Status**: `implemented` (resolves the effect), `blocked` (registered, but
  always rejects because the rule is unresolved) or `planned` (catalogued,
  never registered).
- **Binding**: `(surface, kind)` mapped to a disposition:
  - `op`: dispatched to the named op;
  - `reserved`: schema enum only; the engines reject it at construction and
    dispatch (T-DATA-009);
  - `delegated`: resolved by another engine path (none since T-DATA-023, when
    card `gain-target-control` was bound to its op);
  - `legacy`: still on its old dispatcher.
- **Binding triggers** equal exactly what the kind's constructor validator
  accepts. A kind without a validator lists every surface trigger.
- **`events`** are event types the op's own code appends, from its resolver or
  its choice responder. Events from shared elimination and cleanup helpers are
  not listed. **`callerEvents`** are emitted by the trigger site, not the op.
- **`actorScoped`** marks an op whose resolver takes its acting player from
  the context actor.
- **`eligibility.search`** describes the op's search eligibility hook
  (`Eligible`/`eligible`; `null` means none, so the effect is never eligible).
  **`demand`** says whether the op has a bonus demand hook
  (`Demand`/`demand`). The parity tests compare both with the registries.
- **`vectors`** are shared cases that both mirrors execute
  (`TestOpCatalogVectors`, "op catalog vectors hold in TS"). A vector's
  `effect` omits `kind`, which the binding supplies, and never uses `0`,
  `false` or `""`, because Go reads them as absent. `spaces` are partial block
  spaces. `search` and `demand` expectations use the block `inCybernet` slot,
  and `demand` needs `players`. A `search: true` effect must match `params`.
  `validate` and `validateStrict` expectations run the vector block through
  `validateBlockContent` (non-strict and official-strict) against the canonical
  `speedrunners` data; each is `"ok"` or a substring of the first error, and
  any slot may be used. A rejected vector may violate one validator only, so
  its message does not depend on the validator order.
  Every vector declares at least one expectation.
- **`validator`** names the op's owning whole-block constructor validator.
  Validators run for every block, whatever kinds it uses, from an ordered list
  per mirror (`blockContentValidators` / `BLOCK_CONTENT_VALIDATORS`). An op
  only names its owner; space-level validators own no op.
- **`blockValidatorOrder`** is the shared constructor order of all twelve
  whole-block validators as `{go, ts}` name pairs. Both mirrors' lists must
  equal it, so content that breaks several validators reports the same first
  error in both mirrors (T-DATA-008).

- **`class`**: `primitive` (reached through bindings or as an effect node leaf)
  or `composer` (no binding; reached only as an effect node, with `nodeParams`
  naming its array params of child nodes, e.g. `sequence` `steps`). **`suspends`**
  is `never`, `pending-choice` or `batch`; composer steps must be `never`. A
  composer suspends only as an effect choice (`choice`, `optional`): `suspends:
  "pending-choice"`, `choice: "effect-choice"`, `resolution:
  "pending-effect-choice"` (T-DATA-014).
  Class, suspension and node params, and the `params` property names other
  than `trigger` (the only params an effect node naming the op may set), are
  compared with both registries (T-DATA-011).
- **Effect nodes** (`spec/schema/effect.schema.json`, T-DATA-011): a
  `spec/data` block slot or card effect written as `{op, params}` is checked
  by `nodeErrors`: every node, composer steps included, matches the
  `vocab-op` shape of `effect.schema.json`; the op is implemented or blocked; a primitive is bound on
  the surface and slot, its params are descriptor fields that match its
  `params` and are never `0`, `false` or `""`, and it has no `validator`; a
  node `target` only from its op's `selectors`; `when` only with a catalogued
  predicate and matching params; no trigger on a block slot node or a composer
  step; composer steps never suspend; an effect choice only in a block's
  `underControl` slot or last among its card trigger's effects; and every named
  op's `data` lists the record. `vocabularyErrors` requires the `vocab-*`
  `$defs` in `block.schema.json` and `action-card.schema.json` to equal the
  canonical copy and their effect `oneOf` to reference `vocab-node`.
- **`actorScoped`** marks an op that reads the actor only from its context, so
  `for-each` may run it once per selected actor; **`selectors`** (composers
  only, sorted) lists the node `target` selectors an op accepts. A node naming
  an op with selectors must give one of them; any other node omits `target`.
  Steps of a composer with selectors must be actor-scoped (T-DATA-013).
- **`predicates`** lists the `when` predicates: id, summary, `params` schema
  and test evidence in both mirrors. Each is registered from
  `impl/go/internal/engine/predicate_<snake_id>.go` and
  `impl/ts/src/engine/predicate-<id>.ts` (listed in `ops-index.ts`
  `builtinPredicates()`); both registries must equal this list. A node `when`
  must name one with params matching its schema (T-DATA-013).

- **Surface dispatch**: `registry` (effects dispatch through the op
  registry; both mirrors' test registry-surface sets must equal these
  surfaces) or `legacy` (still on the old dispatcher named by `legacyOwner`).
  Nothing on a legacy surface may dispatch to an op; a surface hook flips the
  surface to `registry` (`surface-hook:<surface>` in the work queue). A
  registry surface names no `legacyOwner` and keeps no `legacy` binding.
  `attach-phase` was the first hook (T-DATA-017), `pawn-phase` the second
  (T-DATA-018), `space-effect` the third (T-DATA-019), `space-modifier`
  the fourth (T-DATA-020; its ops answer continuous queries through
  `OpDef.Query` and resolve no effect), `elimination-prevention` the
  fifth (T-DATA-021), `control-marker` the sixth (T-DATA-022; the
  `GainPawnControl` shell keeps its guards and resolves the op once control
  changes) and `card-attach` the seventh and last (T-DATA-023; the attach path
  resolves the card's on-attach effect through the op once the card is
  attached). Every surface now dispatches through the registry. Each of their ops
  that opens a pending choice also answers it
  through `OpDef.Choices`, keyed by the op's catalog `choice`
  (`TestOpChoicesMatchCatalog` and its TS twin). A ported op keeps its `port`
  entry as provenance.
- **Planned ops and ports**: a `reserved` or `legacy` binding may name the
  `planned` op it will dispatch to. A planned op names no handlers. A `port`
  (surface, kinds, legacy files, order) marks a planned op that moves an
  existing legacy kind; it must cover exactly the bindings that name the op.
  `spec/data` effects on the Phase-5 surfaces are checked against their
  binding and planned op like block and card effects. A registered op must not
  contain `TODO(scaffold)` in its handler or test evidence, and an implemented
  op needs a golden or test evidence in both mirrors.

## Workflow

For a planned op, `tools/task-lib.ts` emits an `implement-op` work-queue item
and `bun tools/scaffold.ts op <id>` writes the stub handlers, tests and
`ops-index.ts` lines and flips the catalog entry to `implemented`; see
[`DOCS/work-queue.md`](../../DOCS/work-queue.md#implement-op). Otherwise:

1. Edit `ops.json` and keep it canonical (`JSON.stringify(x, null, 2)` plus a
   newline): ops sorted by id, bindings by surface then kind.
2. Change both mirrors' op files (and `ops-index.ts`) to match.
3. Run `bun tools/validate-spec.ts`, `go test ./...` and `bun test`.
4. Update [the parity contract](../../DOCS/parity.md) and
   [the domain model](../../DOCS/domain-model.md).
