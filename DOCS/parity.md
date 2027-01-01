# Parity contract

`impl/go` and `impl/ts` are mirrors. This table is the naming/structure map that
keeps them aligned. Update it whenever you add or rename a concept in either.

## Naming conventions

| Concept | Go | TypeScript |
|---------|----|-----------|
| Exported identifier | `PascalCase` | `camelCase` (types `PascalCase`) |
| Enum values | typed string consts | string-literal union types |
| Package / module dir | `internal/<layer>` | `src/<layer>` |
| Tests | `*_test.go` (`go test`) | `*.test.ts` (`bun test`) |
| Effect op (catalog id `attack-pawn`) | `internal/engine/op_attack_pawn.go`, tests `TestOpAttackPawn…` | `src/engine/op-attack-pawn.ts`, tests `test/op-attack-pawn.test.ts` |
| Scaffolded op tests (`bun tools/scaffold.ts op <id>`) | `op_<snake_id>_test.go`: `TestOp<Pascal>CatalogVectors`, `TestOp<Pascal>SharedGolden` | `test/op-<id>.test.ts`: `op <id>: catalog vectors`, `op <id>: shared golden evidence` |

## Layer ↔ directory map

| Layer | Go | TypeScript |
|-------|----|-----------|
| Domain types | `internal/domain` | `src/domain` |
| Data loader | `internal/data` | `src/data` |
| Engine | `internal/engine` | `src/engine` |
| Entry / demo | `cmd/zaibatsu` | `src/index.ts` |

## Core symbols (must exist and behave identically on both sides)

| Meaning | Go | TypeScript |
|---------|----|-----------|
| Game state | `domain.GameState` | `GameState` |
| Player | `domain.Player` | `Player` |
| Block | `domain.Block` | `Block` |
| Block visual layout | `Block.LayoutID`, `Block.BoundarySpaces`, `Block.BonusCorners`, `Block.AssetRefs` | `Block.layoutId`, `Block.boundarySpaces`, `Block.bonusCorners`, `Block.assetRefs` |
| Space visual location | `Space.Location` | `Space.location` |
| Seven-zone space geometry | `Space.ZoneIDs`, `Space.Capacity`, `Space.DisplayShape`, `Space.Neighbors` | `Space.zoneIds`, `Space.capacity`, `Space.displayShape`, `Space.neighbors` |
| Pawn | `domain.Pawn` | `Pawn` |
| Action card | `domain.ActionCard` | `ActionCard` |
| Phase enum | `domain.Phase*` | `Phase` |
| RNG (seeded) | `domain.RNG` / `NewRNG(seed)` | `RNG` / `newRng(seed)` |
| Load game data | `data.Load(specDataDir, pack, modeID...)` (one pack pipeline, T-DATA-035; default: the root's default mode) | `loadGameData(specDataDir, pack, modeId?)` |
| Select shared mode | `data.LoadMode(pack, modeID)` (recomposes the play set from the mode's `expansions`) | `loadMode(pack, modeId)` |
| Provisional mode metadata | `domain.Mode.Provisional` | `Mode.provisional` |
| Independent state and RNG copy | `engine.CloneState(state)` | `cloneGameState(state)` |
| New game | `engine.NewGame(cfg)` | `newGame(cfg)` |
| Apply action (reducer) | `engine.Apply(state, gd, action)` | `applyAction(state, gd, action)` |
| Apply live action + events | `engine.ApplyWithEvents(state, gd, action)` | `applyActionWithEvents(state, gd, action)` |
| Advance one live phase | `engine.AdvancePhase(state, gd)` | `advancePhase(state, gd)` |
| Transition contract | `engine.TransitionResult` / `engine.EngineEvent` | `TransitionResult` / `EngineEvent` |
| Advance one full turn | `engine.RunTurn(state, gd, actions)` | `runTurn(state, gd, actions)` |
| Action (tagged union) | `engine.Action{Type,…}` | `Action {type,…}` |
| Control markers by player count | `engine.ControlMarkersFor(n)` | `controlMarkersFor(n)` |
| Win check | `engine.Winner(state)` | `winner(state)` |
| Hex coordinate | `domain.Coord{Q,R}` | `Coord {q,r}` |
| Neighbor deltas | `domain.HexDirections` | `HEX_DIRECTIONS` |
| Neighbor / opposite | `Coord.Neighbor(dir)` / `domain.Opposite(dir)` | `neighbor(c,dir)` / `opposite(dir)` |
| Board | `domain.Cybernet` (`Blocks []*PlacedBlock`) | `Cybernet` (`blocks: PlacedBlock[]`) |
| Edge-space test | `engine.EdgeHasSpace(b,rot,dir)` | `edgeHasSpace(b,rot,dir)` |
| Validate placement | `engine.CanPlace(...)` | `canPlace(...)` |
| Place a block | `engine.PlaceBlock(...)` | `placeBlock(...)` |
| Enumerate placements | `engine.ValidPlacements(...)` | `validPlacements(...)` |
| Pawn on board | `domain.PawnOnBoard` | `PawnOnBoard` |
| Space capacity | `domain.SpaceCapacityFor(space)` / `domain.Unlimited` | `spaceCapacityFor(space)` / `UNLIMITED` |
| Step budget | `engine.ResolveSteps(m,rng,extra)` | `resolveSteps(m,rng,extra)` |
| Movement gating | `engine.CanActivateMovement(p,pawn)` | `canActivateMovement(p,pawn)` |
| End-on capacity check | `engine.CanEndOn(...)` | `canEndOn(...)` |
| Hex movement | `engine.MoveHex(...)` | `moveHex(...)` |
| Attack roll | `engine.AttackRoll(rng,skulls)` | `attackRoll(rng,skulls)` |
| Defense-hit test | `engine.Defeats(roll,def)` | `defeats(roll,def)` |
| Delete ability | `engine.Delete(...)` | `deleteAbility(...)` ¹ |
| Delete area | `engine.DeleteArea(...)` | `deleteArea(...)` |
| Multi-target Delete | `engine.DeleteMulti(...)` | `deleteMulti(...)` |
| Eliminate a pawn | `engine` (internal `eliminatePawn`) | `eliminatePawn(...)` |
| Eliminated pool | `domain.GameState.Eliminated` | `GameState.eliminated` |
| Block controller | `domain.PlacedBlock.OwnerID` | `PlacedBlock.ownerId` |
| ICE faces (category derivation) | `engine.IceFaces(ice)` | `iceFaces(ice)` |
| ICE faces (authored override) | `engine.iceFacesFor(faces, ice)` | `iceFacesFor(faces, ice)` — prefers `block.iceFaces`, else the category |
| Black ICE elimination | `resolveBlackIceFailure(isBlack, …)` (`iceValue==black \|\| block.blackIce`) | `resolveBlackIceFailure(isBlack, …)` |
| Effective ability (attach grants/removes) | `engine.effectiveAbility(gd, pawn, atts, name)` | `effectiveAbility(gd, pawn, atts, name)` — removes win, else innate, else a granted card-activated ability |
| Block layout registry | `domain.BlockLayout`, `GameData.Layouts`, `domain.LayoutByID`, `(*BlockLayout).EdgeZones()` | `BlockLayout`, `GameData.layouts`, `layoutById`, `layoutEdgeZones` — loaded from `spec/data/block-layouts.json` |
| Layout resolution at load | `domain.ResolveBlockLayouts(blocks, layouts)` | `resolveBlockLayouts(blocks, layouts)` — rejects undeclared layout/zone ids, then derives boundaries |
| Boundary-space derivation | `domain.(*Block).DeriveBoundarySpaces(edgeZones)` (at load) | `deriveBoundarySpaces(block, edgeZones)` (at load) — open edges + zoneIds via the block layout's entrance map (standard: E1→h3 … E6→h2) |
| Space adjacency graph | `engine.StepTargets(gd, cy, coord, spaceID)` | `stepTargets(gd, cy, coord, spaceId)` — intra-block neighbours + cross-edge boundary hops (rotation- and direction-aware) |
| One validated step | `engine.MoveStep(s, gd, pawnID, coord, spaceID)` | `moveStep(s, gd, pawnId, coord, spaceId)` — reachability + capacity checked |
| Path move under budget | `engine.MoveSteps(s, gd, pawnID, path)` / action `move-steps` | `moveSteps(s, gd, pawnId, path)` / action `"move-steps"` — pass occupied, end where capacity permits, unused steps lost |
| Card movement path | `engine.PlayMove(...)` / action `play-move` | `playMove(...)` / action `"play-move"` — uses printed card budget, consumes the card only after a legal path, leaves once-per-turn pawn movement available |
| Icebreak a block | `engine.IcebreakBlock(...)` | `icebreakBlock(...)` |
| Icebreak a pawn | `engine.IcebreakPawn(...)` | `icebreakPawn(...)` |
| Source Search declaration | `engine.BeginSearch(...)` | `beginSearch(...)` |
| Historical synchronous Search | `engine.Search(...)` | `search(...)` |
| Top-of-pile block | `engine.SearchTopBlock(s)` | `searchTopBlock(s)` |
| Valid search placements | `engine.ValidSearchPlacements(...)` | `validSearchPlacements(...)` |
| Reboot ability | `engine.Reboot(s,gd,pawn,player)` | `reboot(s,gd,pawn,player)` |
| Play card → Delete | `engine.PlayDelete(...)` | `playDelete(...)` |
| Play card → Delete area | `engine.PlayDeleteArea(...)` | `playDeleteArea(...)` |
| Play card → split/concentrated Delete | `engine.PlayDeleteMulti(...)` / `play-delete-multi` | `playDeleteMulti(...)` / `play-delete-multi` |
| Play card → Icebreak block | `engine.PlayIcebreakBlock(...)` | `playIcebreakBlock(...)` |
| Play card → Icebreak pawn | `engine.PlayIcebreakPawn(...)` | `playIcebreakPawn(...)` |
| Discard 1 → Search | `engine.PlaySearch(...)` | `playSearch(...)` |
| Discard 4 → Reboot | `engine.PlayReboot(...)` | `playReboot(...)` |
| Attachment | `domain.Attachment` (`PawnOnBoard`/`PlacedBlock.Attachments`) | `Attachment` (`.attachments`) |
| Attach to own pawn | `engine.AttachToPawn(...)` | `attachToPawn(...)` |
| Attach to enemy pawn | `engine.AttachToEnemy(...)` | `attachToEnemy(...)` |
| Attach to block | `engine.AttachToBlock(...)` | `attachToBlock(...)` |
| Effective classes | `engine.EffectivePawnClasses(...)` | `effectivePawnClasses(...)` |
| Effective slots | `engine.EffectivePawnSlots(...)` | `effectivePawnSlots(...)` |
| Canonical state snapshot | `engine.Snapshot(state)` | `snapshot(state)` |
| Canonical state JSON (sorted keys) | `engine.CanonicalState(state)` / `engine.CanonicalJSON(raw, dropEmpty)` / `engine.CanonicalValue(v, dropEmpty)` | `canonicalState(state)` / `canonicalJson(value, dropEmpty)` (`canonical.ts`) |
| Differential play CLI | `cmd/mirror-play` (`candidates`) | `src/mirror-play.ts` (`candidates`) |
| Win check / winner | `engine` (internal `checkWin`) / `engine.Winner` | `win.ts` `checkWin` / `winner` ² |
| Effect op definition | `engine.OpDef` | `OpDef` (`ops-define.ts`) |
| Effect op context / effect / binding | `engine.OpContext` / `engine.OpEffect` / `engine.OpBinding` | `OpContext` / `OpEffect` / `OpBinding` |
| Effect op surface / status | `engine.OpSurface` / `engine.OpStatus` | `OpSurface` / `OpStatus` |
| Register an op | internal `registerOp(def)` from `init()` in `op_<snake_id>.go` | `defineOp({...})` exported as `op` from `op-<id>.ts`, listed in `ops-index.ts` `builtinOps()` (not exported from `index.ts`) |
| Op index construction | internal `opIndex.add` (`newOpIndex`) | `indexOps(list)` (`ops-registry.ts`) — same rejection messages |
| Bound op / registered ops | internal `boundOp(surface, kind)` / `registeredOps()` | `boundOp(surface, kind)` / `registeredOps()` (`ops-registry.ts`, lazily indexed; not exported from `index.ts`) |
| Card effect dispatch | internal `applyCardEffect(s, gd, playerID, cardID, trigger, coord, index, effect)` → `boundOp(OpSurfaceCard, kind)`; `cardEffectsForTrigger` lists effect indices (T-DATA-014) | internal `applyCardEffect(s, gd, playerId, cardId, trigger, coord, index, effect)` → `boundOp("card", kind)` (`effects.ts`); same index list |
| Delegated op kinds | internal `delegatedOpKinds` (`ops_registry.go`; empty since T-DATA-023) | `DELEGATED_OP_KINDS` (`ops-registry.ts`; not exported from `index.ts`; empty since T-DATA-023) |
| Search eligibility (registry-driven) | `engine.SupportsSearchBlockEffect(block)` → bound op `OpDef.Eligible(OpEligibility{Use: "search", ...})`; nil hook means ineligible | `supportsSearchBlockEffect(block)` → bound op `eligible?.({use:"search",...})`; absent hook means ineligible |
| Op bonus demand | `OpDef.Demand(s, OpEffect)`, read by `BonusPlacementError` for the placement slot and summed by `for-each` before it mutates (T-DATA-013) | `OpDef.demand?.(s, OpEffect)`, read by `bonusPlacementError` for the placement slot and summed by `for-each` |
| Shared op vectors | `TestOpCatalogVectors` (`vectorBlock`, `vectorValidation`, `runCatalogOpVectors`, `ops_catalog_test.go`) | "op catalog vectors hold in TS" (`test/ops-vectors.ts` `vectorBlock`/`vectorValidation`/`runVector`/`opVectorProblems`) |
| One op's vectors (scaffolded tests) | test helper `runOpVectors(t, id) int` (reports with `t.Errorf`, returns the expectations checked) | test helper `runOpVectors(id): string[]` (returns the problems) |
| Registry surfaces | test `registrySurfaces` (`ops_catalog_test.go`: `block`, `card`, `attach-phase`, `pawn-phase`, `space-effect`, `space-modifier`, `elimination-prevention`, `control-marker`, `card-attach`: every catalogued surface), equal to the catalog surfaces with `dispatch: "registry"` | test `REGISTRY_SURFACES` (`ops-catalog.test.ts`), same rule |
| Block constructor validators | internal `blockContentValidators` (`block_validation.go`; ordered `{Name, Ops, Run}` entries in the shared `blockValidatorOrder`) | `BLOCK_CONTENT_VALIDATORS` (`block-validation.ts`; ordered frozen `{name, ops, run}` entries in the shared `blockValidatorOrder`; not exported from `index.ts`) |
| Validate one block's content | internal `validateBlockContent(block, gd, strict) error` (first error in list order), called by `NewGame` for every block outside the frozen fixture | `validateBlockContent(block, gd, strict)` (throws the first error in list order), called by `newGame` for every block outside the frozen fixture |
| Fail-closed declared ops | internal `validateDeclaredOps(gd) error` and `opBindingAllows(op, surface, kind, trigger)` (`ops_registry.go`), called by `NewGame` after the pawn validators outside the frozen fixture, in every mode | `validateDeclaredOps(gd)` (throws) and `opBindingAllows(op, surface, kind, trigger)` (`ops-registry.ts`; not exported from `index.ts`), called by `newGame` at the same point — same messages |
| Effect vocabulary node | `domain.EffectNode` / `domain.EffectCondition` (`effect_node.go`); `BlockEffect.Node` / `CardEffect.Node` set by their strict `UnmarshalJSON` when the object has an `op` key (`CardEffect.Trigger` mirrors the node trigger); `domain.DecodeEffectNode`; a `use` key fails with `domain.ErrUnexpandedBehaviour` | `EffectNode` / `EffectCondition` / `EffectSelector` / `CardEffectNode` (`types.ts`) in the `BlockEffect` and `CardEffectEntry` unions (legacy descriptor: `BlockEffectDescriptor` / `CardEffect`); `decodeEffectNode` / `checkEffectEntry` / `UNEXPANDED_BEHAVIOUR` (`domain/effect-node.ts`), applied by `loadGameData` — same messages and the same fixed first-defect order (sorted keys; an empty trigger or target is rejected) |
| Op class / suspension / params / node params | `OpDef.Class` (`OpPrimitive`, `OpComposer`), `OpDef.Suspends` (`OpSuspendsNever`, `OpSuspendsPendingChoice`, `OpSuspendsBatch`), `OpDef.Params` (catalog params property names minus `trigger`, sorted), `OpDef.NodeParams`; equal to the catalog `class` / `suspends` / `params` / `nodeParams` (`TestOpRegistryMatchesCatalog`) | `OpDef.class` / `suspends` / `params` / `nodeParams` (`OpClass`, `OpSuspension`); same check ("op registry matches spec/engine/ops.json in both directions") |
| Node adapter | internal `nodeEffect(surface, node) (*OpDef, OpEffect, error)` (`effects.go`): a primitive becomes its binding's legacy descriptor (params limited to `OpDef.Params`, typed by `nodeParamFields`), a composer gets `OpEffect.Node`; `TestNodeParamFieldsMatchCatalogAndDescriptors` ties the table to the descriptor schemas and the catalog params | `nodeEffect(surface, node)` → `{op, effect}` (`effects.ts`, `OpDef.params`, `NODE_PARAM_FIELDS`); "node param fields match the catalog and the descriptor schemas" — same messages |
| Node resolution | internal `resolveEffectNode(ctx, node)`, `composerSteps(op, node)` (`effects.go`), `registeredOp(id)` (`ops_registry.go`) | `resolveEffectNode(ctx, node)`, `composerSteps(op, node)` (`effects.ts`), `registeredOp(id)` (`ops-registry.ts`; not exported from `index.ts`) |
| Node construction check | internal `validateEffectNode(surface, trigger, node, parent)` (`ops_registry.go`), called by `validateDeclaredOps` for node slots and card nodes | `validateEffectNode(surface, trigger, node, parent?)` (`ops-registry.ts`), same call site — same messages (the validator name in the whole-block-validator rejection is each mirror's) |
| `sequence` composer | `op_sequence.go`; resolution `EffectResolution{Kind: "sequence", Steps}` (`MarshalJSON` keeps an empty `steps`) | `op-sequence.ts`; resolution `{kind: "sequence", steps}` |
| Op actor scope / selectors | `OpDef.ActorScoped`, `OpDef.Selectors` (sorted; composers only, the op index rejects a primitive with selectors); equal to the catalog `actorScoped` / `selectors` (`TestOpRegistryMatchesCatalog`) | `OpDef.actorScoped` / `selectors` (`EffectSelector[]`); same check |
| `for-each` composer | `op_for_each.go` (`resolveForEach`, internal `forEachActors(s, selector)`); resolution `EffectResolution{Kind: "for-each", Steps}` (`composedResolutionKinds`, `MarshalJSON` keeps an empty `steps`) | `op-for-each.ts` (`forEachActors(s, selector)`); resolution `{kind: "for-each", steps}` |
| Composer step check | internal `composerStepError(parent, step)` (`ops_registry.go`), used by `validateEffectNode`, `sequence` and `for-each` | `composerStepError(parent, step)` (`ops-registry.ts`) returns the `Error` — same messages |
| Predicate definition / registration | `engine.PredicateDef{ID, Params, Check, Test}`; internal `registerPredicate(def)` from `init()` in `predicate_<snake_id>.go` (`runtime.Caller` file checked), `addPredicate(index, def)`, `registeredPredicate(id)` / `registeredPredicates()` | `PredicateDef{id, params, check, test}` / `definePredicate({...})` exported as `predicate` from `predicate-<id>.ts`, listed in `ops-index.ts` `builtinPredicates()`; `indexPredicates(list)`, `registeredPredicate(id)` / `registeredPredicates()` (`ops-registry.ts`, lazily indexed) — same messages |
| Node condition | internal `checkCondition(op, cond)` (construction and resolution) and `conditionHolds(ctx, node)` (`ops_registry.go`); `resolveEffectNode` skips a node whose guard fails | `checkCondition(op, cond)` / `conditionHolds(ctx, node)` (`ops-registry.ts`); same rule — same messages |
| Effect node address | `OpContext.Address` (`"<surface>:<recordId>:<trigger>#<json-pointer>"`), set by `applyTypedBlockEffect` / `applyCardEffect` and passed to composer children; internal `blockSlotAddress`, `cardEffectAddress`, `childNodeAddress`, `effectNodeAt(gd, address)` (`effect_choice.go`) | `OpContext.address?`; `blockSlotAddress`, `cardEffectAddress`, `childNodeAddress`, `effectNodeAt(gd, address)` (`effect-choice.ts`) — same message |
| `choice` / `optional` composers | `op_choice.go` / `op_optional.go` → internal `beginEffectChoice(ctx, e, id)` (`effect_choice.go`); resolution `EffectResolution{Kind: "pending-effect-choice"}` | `op-choice.ts` / `op-optional.ts` → `beginEffectChoice(ctx, e, id)` (`effect-choice.ts`); resolution `{kind: "pending-effect-choice"}` |
| Effect choice responses / resolution | `engine.EffectChoiceResponses(s, gd)` (in `AvailableActions`), `engine.ResolveEffectChoice(s, gd, a, events)` (in `applyPendingChoice`, then `ResumePhaseEffects`); internal `effectChoiceContext`, `effectChoiceOptions`, `optionResolves` (dry run on `CloneState`) | `effectChoiceResponses(s, gd)` (exported from `index.ts`, in `availableActions`), `resolveEffectChoice(s, gd, a, events)` (in `applyActionWithEvents`, then `resumePhaseEffects`); internal `optionResolves` (dry run on `cloneGameState`) — same messages |
| Effect choice construction rules | internal `effectChoiceSlotError(op, surface, trigger)` (in `validateEffectNode` and at resolution), `suspendingCardEffectError(op, trigger)` with `cardEffectTrigger` / `laterCardEffectForTrigger` (in `validateDeclaredOps` and `ApplyCardEffectsForTrigger`), `effectChoiceIcebreakError(gd)` (in `validateDeclaredOps`) | `effectChoiceSlotError`, `suspendingCardEffectError`, `effectChoiceIcebreakError` (`effect-choice.ts`), same call sites — same messages |
| `actor-controls-pawns` predicate | `predicate_actor_controls_pawns.go` (`positiveIntegerParam`: integral JSON number ≥ 1, up to 2^53) | `predicate-actor-controls-pawns.ts` (`Number.isInteger`, ≥ 1, up to 2^53) |
| Resolution leaves | internal `effectLeaves(r)` (`effects.go`), iterated by `ResolveSearchPlacement` for caller events | `effectLeaves(r)` (`effects.ts`), iterated by `resolveSearchPlacement` |
| Typed decode round trip | `TestTypedDecodeDropsNothing` (`internal/data/typed_decode_test.go`), over every composed record of every collection of every materialized mode (temporary v2 copy; extend results and behaviour expansion included) and every behaviour example | "typed decode drops nothing" (`test/effect-node.test.ts`), the same modes: every mode loads or fails with the play-set diagnostic, and loaded records keep every composed leaf |
| Attach-phase surface hook | internal `drainPhaseEffects` resolves each pending attach-phase effect through `boundOp(OpSurfaceAttachPhase, kind)` with `phaseOpContext` and `OpEffect.Phase` (a suspending op leaves the effect pending); `engine.ValidatePhaseEffect` reads the bound op's `Params` for amount and threat mode; `engine.ResolvePhaseChoice` answers through `choiceOp(kind)` and retires the effect (T-DATA-017) | internal `drain` → `boundOp("attach-phase", kind)` with `phaseOpContext` and `OpEffect.phase` (`phase-effects.ts`); `validatePhaseEffect` reads the bound op's `params`; `resolvePhaseChoice` answers through `choiceOp(kind)` — same messages |
| Op choices | `OpDef.Choices map[string]OpChoice` (`OpChoice{Targets, Responses, Resolve}`, `OpChoiceOutcome{StoppedPawn}`; `Responses` returns `([]Action, error)` since T-DATA-019), indexed by internal `opIndex.add` (one op per choice kind) and looked up by `choiceOp(kind)`, which `AvailableActions` reads for the open choice's responses (offered alone, T-DATA-018; no option when they error) or targets; `TestOpChoicesMatchCatalog` ties them to the catalog `choice` of every attach-phase, pawn-phase and space-effect op | `OpDef.choices` (`OpChoice{targets?, responses?, resolve}`, `OpChoiceOutcome{stoppedPawn?}`, `ops-define.ts`; `responses` throws when the responses cannot be listed, and `availableActions` then offers no option, as Go does, T-DATA-019), indexed by `indexOps` and looked up by `choiceOp(kind)` (`ops-registry.ts`; not exported from `index.ts`), read by `availableActions`; "op choices match the catalog choice" — same rejection messages |
| Registry choice routing | internal `resolveOpChoice(s, gd, op, a, events)` (`phase_effects.go`), called by `applyPendingChoice` ahead of its legacy chain whenever `choiceOp(kind)` answers the open choice: a pawn-phase op goes to `ResolvePawnTheft` then `ResumePhaseEffects`, a space-effect op to `ResolveSpaceEffect` then `ResumePhaseEffects` (T-DATA-019), any other to `ResolvePhaseChoice`, which now answers only attach-phase ops (T-DATA-018) | internal `resolveOpChoice(s, gd, op, a, events)` (`phase-effects.ts`), called by `applyActionWithEvents` at the same point; `resolvePhaseChoice` answers only attach-phase ops — same messages |
| Pawn-phase surface hook | internal `phaseOpSurface(effect)` (`Source: "pawn"` → `OpSurfacePawnPhase`) and `phaseOpContext` (source: the pawn) let `drainPhaseEffects` resolve a native pending effect through `boundOp(OpSurfacePawnPhase, kind)`; `engine.ValidatePawnPhaseEffects` accepts only a kind bound on pawn-phase; `engine.ResolvePawnTheft` is the pawn-phase choice shell (staleness, the op bound to the effect's kind must answer the choice, retire) (T-DATA-018) | internal `phaseOpSurface` / `phaseOpContext` (`phase-effects.ts`) in `drain`; `validatePawnPhaseEffects` reads `boundOp("pawn-phase", kind)`; `resolvePawnTheft` (`pawn-phase-effects.ts`; not exported from `index.ts`) is the shell — same messages |
| Pawn-phase op | `op_steal_random_card.go` (`resolveStealCard` answers `steal-card`; `Responses: PawnTheftResponses`); `PawnTheftResponses` and `PawnPhaseSourceAvailable` stay in `pawn_phase_effects.go` | `op-steal-random-card.ts` (`resolveStealCard`; `responses` wraps `pawnTheftResponses` lazily); `pawnTheftResponses` (still re-exported from `index.ts`) and `pawnPhaseSourceAvailable` stay in `pawn-phase-effects.ts` |
| Space-effect surface hook | `OpSurfaceSpaceEffect`; `OpEffect.Space` (`*OpSpaceStop{Effect, PawnID, SpaceID}`); internal `spaceOpContext` (source: the block holding the space; actor: the stopping pawn's controller; coordinate: a copy of the block coordinate; trigger `on-stop`). `engine.OfferSpaceEffect` resolves the stop effect through `boundOp(OpSurfaceSpaceEffect, kind)`; `engine.ValidateSpaceEffects` accepts only a kind bound on space-effect; `engine.ResolveSpaceEffect` is the space-effect choice shell (staleness, the answering op must be bound on space-effect, run the op choice, close the choice) (T-DATA-019) | `"space-effect"`; `OpEffect.space` (`OpSpaceStop{effect?, pawnId, spaceId}`, `ops-define.ts`); internal `spaceOpContext` (`space-effects.ts`); `offerSpaceEffect`, `validateSpaceEffects` and `resolveSpaceEffect` (`space-effects.ts`; `resolveSpaceEffect` not exported from `index.ts`) — same messages |
| Space-effect op | `op_space_discard_attachment.go` (`openSpaceDiscard` opens `space-discard`; `resolveSpaceDiscard` answers it; `Responses: SpaceEffectResponses`); `SpaceEffectResponses` and `spaceEffectContext` stay in `space_effects.go` | `op-space-discard-attachment.ts` (`openSpaceDiscard`, `resolveSpaceDiscard`; `responses` wraps `spaceEffectResponses` lazily); `spaceEffectResponses` (still re-exported from `index.ts`) and `context` stay in `space-effects.ts` |
| Op queries | `OpDef.Query func(OpQuery) OpQueryResult` (`OpQuery{Name, Modifier, Dice}`, `OpQueryResult{Answered, Amount, Dice}`, the zero result is unanswered; `OpQueryName` constants `OpQueryDefenseProfile`, `OpQueryHandSize`, `OpQueryAttackSkulls`, `OpQueryIceDice`); internal `resolveQueryOp` (the `Resolve` of every query op: `a query op resolves no effect`); internal `opIndex.add` accepts `Query` only on a primitive that never suspends and opens no choice, and requires it exactly on space-modifier bindings; `TestSpaceModifierQueryOpsAnswerOneQuery` (table `spaceModifierQueries`) (T-DATA-020) | `OpDef.query?` (`OpQuery{name, modifier, dice?}`, `OpQueryResult{answered, amount, dice?}`, `UNANSWERED`, `OpQueryName` `"defense-profile"`, `"hand-size"`, `"attack-skulls"`, `"ice-dice"`, `resolveQueryOp`, all in `ops-define.ts`); `indexOps` applies the same rules; "space-modifier query ops answer one query each" (table `SPACE_MODIFIER_QUERIES`) — same messages |
| Space-modifier surface hook | `OpSurfaceSpaceModifier`; internal `querySpaceModifier(name, modifier, dice)` (`ops_registry.go`) asks `boundOp(OpSurfaceSpaceModifier, kind).Query`, unanswered for a nil modifier or an unbound kind. Query sites: `engine.DefenseProfile` (defense-profile, after `ValidateSpaceModifier` strict), `engine.HandSizeProfileFor` (hand-size; `ValidateHandSizeSpaces` runs before an answered amount is added), `engine.EffectiveAttackSkulls` (attack-skulls), internal `spaceIceModifierAmount` (ice-dice). `engine.ValidateSpaceModifier` also rejects a kind with no bound op (`unsupported space modifier "<kind>"`) (T-DATA-020) | `"space-modifier"`; `querySpaceModifier(name, modifier, dice?)` (`ops-registry.ts`; not exported from `index.ts`); `defenseProfile`, `handSizeProfile`, `effectiveAttackSkulls`, `spaceIceModifierAmount` (`icebreaker.ts`, now exported, so `index.ts` re-exports it) and `validateSpaceModifier` — same messages |
| Space-modifier ops | `op_space_defense.go` (`querySpaceDefense`), `op_space_hand_size.go` (`querySpaceHandSize`), `op_space_attack_bonus.go` (`querySpaceAttackBonus`), `op_space_ice_bonus.go` (`querySpaceIceBonus`) | `op-space-defense.ts`, `op-space-hand-size.ts`, `op-space-attack-bonus.ts`, `op-space-ice-bonus.ts` (same function names) |
| Elimination-prevention surface hook | `OpSurfaceEliminationPrevention`; `OpEffect.Prevention` (`*OpPrevention{Effect, PawnID, Cause, CardIDs}`); internal `preventionOpContext` (source: the prevention card; actor: the threatened pawn's controller; no coordinate; trigger `on-elimination`). `engine.PreventionCards` lists attached cards whose prevention kind is bound on elimination-prevention; internal `offerEliminationPrevention` resolves the first card's prevention through `boundOp(OpSurfaceEliminationPrevention, kind)`; `NewGame` rejects an unbound prevention kind (`unsupported elimination prevention handler`); `engine.ResolveEliminationChoice` is the elimination-prevention choice shell (staleness, the answering op must be bound on elimination-prevention, run the op choice, close the choice and pending elimination) (T-DATA-021) | `"elimination-prevention"`; `OpEffect.prevention` (`OpPrevention{effect?, pawnId, cause, cardIds}`, `ops-define.ts`); internal `preventionOpContext` (`prevention.ts`); `preventionCards`, `offerEliminationPrevention` and `resolveEliminationChoice` (`prevention.ts`; not exported from `index.ts`); `newGame` at the same point — same messages |
| Elimination-prevention op | `op_prevent_by_discarding_self.go` (`openPreventElimination` opens `prevent-elimination` and the pending elimination; `resolvePreventElimination` answers it; `Responses: preventEliminationResponses` wraps `PreventionResponses`); `PreventionResponses` stays in `prevention.go` | `op-prevent-by-discarding-self.ts` (`openPreventElimination`, `resolvePreventElimination`; `responses` wraps `preventionResponses` lazily); `preventionResponses` stays in `prevention.ts` |
| Control-marker surface hook | `OpSurfaceControlMarker`; `OpEffect.ControlMarker` (`*OpControlMarker{Effect, CardID}`: the pawn's authored control-marker effect and its one physical control card; the context source is the pawn, the actor the player gaining control, trigger `on-control`, no coordinate). `engine.GainPawnControl` is the control-marker shell: its checks stay in place and in order, with the literal kind check replaced by `boundOp(OpSurfaceControlMarker, kind)` (amount still 1; `unsupported control-marker effect`); after the previous allocation returns and control changes, it resolves the bound op, giving it a discard sink when the caller passed none. `NewGame` rejects an unbound kind with the same message at the same point (T-DATA-022) | `"control-marker"`; `OpEffect.controlMarker` (`OpControlMarker{effect, cardId}`, `ops-define.ts`); `gainPawnControl` (`control-markers.ts`, exported from `index.ts`) and `newGame` at the same points — same messages. Shell guard order differs in the first message only (Go rejects an unsupported effect before a duplicate allocation, TS the duplicate first; catalog `knownDivergence`, T-DATA-016) |
| Control-marker op | `op_place_on_control_card.go` (`placeOnControlCard`: allocates the actor's marker on the control card, counts it, emits `control-marker-placed`, checks victory) | `op-place-on-control-card.ts` (`placeOnControlCard`) |
| Card-attach surface hook | `OpSurfaceCardAttach`; `OpEffect.CardAttach` (`*OpCardAttach{Effect, PawnID}`: the attached card's authored on-attach effect and the target pawn; the context source is the card, the actor the attaching player, trigger `on-attach`, no coordinate). Internal `attachToPawnElementWithEvents` (`attach.go`), after the attachment joins the pawn, resolves each on-attach effect through `boundOp(OpSurfaceCardAttach, kind)`, giving the op a discard sink when the caller passed none (T-DATA-023) | `"card-attach"`; `OpEffect.cardAttach` (`OpCardAttach{effect, pawnId}`, `ops-define.ts`); internal `attachToPawnElement` (`attach.ts`) resolves the first on-attach effect bound on card-attach at the same point (attachment timing admits only one) |
| Card-attach op | `op_gain_target_control.go` (`gainTargetControl`: journals `card-discarded` for every attachment of the pawn, `discardAttachments`, then `GainPawnControl` for the actor, returning its error; resolves nothing without `CardAttach`, i.e. on the card surface, where the op is also bound) | `op-gain-target-control.ts` (`gainTargetControl`; throws the `gainPawnControl` error) |
| Attach-phase ops | `op_discard_phase_source.go`, `op_discard_hand.go`, `op_sacrifice_and_draw.go`, `op_discard_or_sacrifice.go`, `op_discard_cards.go`, `op_discard_and_relocate.go`; shared helpers `discardPhaseSource`, `sacrificePhasePawn`, `openPhaseChoice`, `discardChosen`, `threatening`, `PhaseChoiceTargets` stay in `phase_effects.go` | `op-discard-phase-source.ts`, `op-discard-hand.ts`, `op-sacrifice-and-draw.ts`, `op-discard-or-sacrifice.ts`, `op-discard-cards.ts`, `op-discard-and-relocate.ts`; helpers `discardSource`, `sacrifice`, `openPhaseChoice`, `discardChosen`, `threatening`, `phaseChoiceTargets` stay in `phase-effects.ts` (`index.ts` re-exports only its previous public functions) |
| Behaviours library | internal `loadBehaviours(specDataDir)` / `parseBehaviours(raw)` (`internal/data/behaviours.go`; strict decoder with `DisallowUnknownFields`; missing file → empty library); the loaders parse each closure pack's behaviours file with `parseBehaviours` and merge them with internal `behaviourLibrary(perPack)` in load order (T-DATA-035) | `loadBehaviours(specDataDir)` / `parseBehaviours(raw)` (`src/data/behaviours.ts`; the same key and type checks, Go's `json: unknown field "<key>"` text); `behaviourLibrary(perPack)` |
| Behaviour expansion | internal `expandBehaviourRefs(tree, lib)` / `expandRecordRefs(collection, record, lib, site)` / `expandBehaviourEntry(entry, lib, surface, path)`; `Load` expands each composed block and card with the closure library at its origin site (`blocks[<i>]…`/`cards[<i>]…` of its file, `patches[<k>].set…` of an extend's pack.json; errors `expand <file>: …`), on `UseNumber` raw trees that are re-marshalled and decoded per record (T-DATA-035; no fast path) | `expandBehaviourRefs(tree, lib)` / `expandRecordRefs(collection, record, lib, site)` / `expandBehaviourEntry(entry, lib, surface, path)` (exported for tools and the block-editor sandbox), applied by `loadGameData` per composed record at the same origin sites — same order of checks, same messages (verbatim `"<key>"` quoting, code-point key order; a library syntax error reads `parse <path>` in both) |
| Content pack descriptor | `data.Pack` (`internal/data/packs.go`; `$schema`/`$comment` kept as `SchemaRef`/`Comment`, unexported `legacy` flag: the descriptor synthesized for a v1 manifest) | `Pack` (`src/data/packs.ts`; `legacy?`) |
| Pack kind | `data.PackKind` (`PackKindBase`, `PackKindExpansion`, `PackKindPromo`, `PackKindHomebrew`, `PackKindLibrary`) | `PackKind` (string union) |
| Pack data file | `data.PackFile{Path, Schema}` | `PackFile{path, schema}` |
| Pack files by collection | `data.PackFiles` (one pointer field per collection; `Get(collection)`) | `Pack.files` (`Partial<Record<PackCollection, PackFile>>`) |
| Pack extend patch / rules | `data.PackPatch{Op, Collection, Target, ID, Set json.RawMessage, Note}`, `data.PackRules{Prefix, Transcripts}` | `PackPatch`, `Pack.rules` |
| Canonical collection order | `data.PackCollections` | `PACK_COLLECTIONS` (`PackCollection`) |
| Strict pack decode | `data.DecodePack(dir, raw)` (raw tree with `UseNumber`, exact-key shape walk in code-point order, then id, packVersion, kind, file names, patch ops) | `decodePack(dir, raw)` — same checks in the same order, same messages |
| Pack load order | `data.PackLoadOrder(root, lookup)` (depth-first post-order over `dependsOn`, explicit visiting stack) | `packLoadOrder(root, lookup)` (generic over `{id, dependsOn}`; also used by `tools/pack-lib.ts`) |
| Pack composition | `data.ComposePacks(order, records, modeID)` (pure; availability index over the closure's file records, extends, mode selection, play set, emit; T-DATA-033; run by both loaders since T-DATA-035) | `composePacks(order, records, modeId?)` — same steps in the same order, same messages |
| Composition result / raw records | `data.Composition{Order, PlayPacks, Mode, Modes, Collections, Behaviours}`, `data.PackRecords` (`map[string][]any`, trees decoded with `UseNumber`; `mode` is a one-element list) | `Composition{order, playPacks, mode, modes, collections, behaviours}`, `PackRecords` (`Partial<Record<PackCollection, unknown[]>>`) |
| Play / extendable collections | `data.PackPlayCollections` | `PACK_PLAY_COLLECTIONS` (`PackPlayCollection`) |
| RFC 7396 merge patch | `mergePatch(target, patch)` (unexported; clones, never mutates) | `mergePatch(target, patch)` (exported; own-property writes, so a `"__proto__"` key stays data) |
| Manifest gate and pack source | internal `openPackSource(specDataDir, root)` / `packSource` (`internal/data/manifest.go`): manifest v1 or v2, the root's entry (`pack` or `expansion`) hash-checked; `read` fails closed for an unlisted path; `resolve` (v2 closure via guarded pack.json reads, library root refused; v1 synthesized legacy descriptor), `records`, `origins`, `layouts`; a v1 entry beside a pack.json is rejected (T-DATA-036) | `PackSource` class (`src/data/index.ts`) with the same steps and messages, the same v1 pack.json guard |
| Resolve a load order | `data.ResolvePacks(specDataDir, root)` | `resolvePacks(specDataDir, root)` |
| Threats available to a root | `data.LoadThreats(pack, regression...)` / `data.LoadThreatsFrom(specDataDir, pack)` (the closure's threats files, ids unique) | `loadThreats(pack, regression?)` / `loadThreatsFrom(specDataDir, pack)` |
| Loader test repositories (test support) | `internal/datatest` (`TempRepo`, `CopyCanonical`, `WriteManifestV2`, `WriteManifestV1`, `Unlist`, `RemovePackDescriptors`; never imports `data`) | `test/pack-repo.ts` (`tempRepo`, `copyCanonical`, `writeManifestV2`, `writeManifestV1`, `unlist`, `removePackDescriptors`) |
| Pack id / record owner (open) | `domain.Expansion` (string newtype documented as an open pack id; `ExpSpeedrunners`/`ExpShadowraiders` name the two official packs and nothing branches on them); `Block`/`Pawn`/`ControlCard.Expansion` is the owning pack, `Mode.Expansions` the play set (T-DATA-032) | `Expansion = PackId` (`PackId = string` in `src/domain/types.ts`, re-exported by `src/data/packs.ts` so the domain never imports the data layer); the same fields |

¹ **Naming exception:** `delete` is a reserved word in JavaScript, so the TS
export is `deleteAbility`. This is the only intentional name divergence; behavior
is identical (verified: seed 123 green→yellow yields roll `[2,4]`, eliminated, on
both sides).

² Win logic lives in Go's `engine` package (internal `checkWin`, exported
`Winner`); on the TS side it is factored into `src/engine/win.ts` (`checkWin`,
`winner`) to avoid an import cycle with `icebreaker.ts`. Behavior is identical.

## Shared, not mirrored

`spec/schema/`, `spec/data/`, and `spec/validation/manifest.json` are
**shared**. A data or schema change is a single edit in the shared contract,
then `bun tools/validate-spec.ts` refreshes the validation manifest both
loaders require before they will read the bundle.

`spec/engine/ops.json` (the effect-op catalog, ADR-0027) is a shared contract
read only by the op parity tests and `tools/ops-lib.ts`. Neither engine loads
it, and it is not in the validation manifest. If an engine ever loads it, it
must join the closure entries of the packs that read it, with a provisional-v1
fallback.

`spec/schema/effect.schema.json` (the effect vocabulary node, T-DATA-011) is the
canonical copy of the `vocab-*` definitions. `block.schema.json` and
`action-card.schema.json` carry byte-identical `$defs` copies, which
`tools/ops-lib.ts` deep-equality checks; only those two embedding schemas are
in the validation manifest. Neither engine reads any schema at runtime; each
mirror's node decoder applies the same shape rules.

`golden/loader-characterization.json` (T-DATA-030) is a shared, hand-reviewed
record of what the public loaders return before the content-pack work touches
them: per call, the id lists of every `GameData` collection (layouts included),
the selected mode id and its `provisional` flag, the `modes` ids and
`regressionFixture` for `LoadDefault`/`loadDefault("speedrunners")`,
`LoadMode`/`loadMode("speedrunners", "speedrunners-quick-match")`,
`LoadRegression`/`loadRegression("speedrunners")` with and without that mode,
and `LoadThreats`/`loadThreats("shadowraiders")` canonical and frozen. TS writes
it (`UPDATE_GOLDEN=1 bun test impl/ts/src/data/characterization.test.ts`); Go
`TestLoaderCharacterization` and TS "loader characterization" assert it, and
`TestLoaderCharacterizationBoundaries` / "loader characterization: today's
boundaries" pin `loadThreats("shadowraiders") == [guard]`, the empty default
threats and the regression marker. It is never refreshed during the
content-pack migration (T-DATA-030…042): a diff means a loader changed
behaviour.

Content packs (ADR-0028, T-DATA-031) are shared: `spec/schema/pack.schema.json`
and the pack descriptors `spec/data/{shared,speedrunners,shadowraiders}/pack.json`
are single edits read by both mirrors' `DecodePack`/`decodePack` and by
`tools/pack-lib.ts`, which imports the TS decode and load order and runs the
registry and structure checks from validate-spec. Both loaders read pack.json
through the v2 manifest (T-DATA-035), which validate-spec writes for canonical
data since T-DATA-036, so canonical data loads through the pack path. `golden/pack-composition.json` holds hand-authored vectors
(never regenerated): T-DATA-031 has the five load-order cases (canonical-shaped
closure, diamond, two-cycle, self-cycle, unknown dependency); T-DATA-033 adds 29
composition cases (duplicates across and within packs, records without an id,
default, explicit and unknown modes, play sets, the legacy root, and `extend`),
asserted with identical id lists, whole trees and error strings.
`golden/pack-loader-cases.json` (T-DATA-035, hand-authored, never regenerated)
holds 23 loader-level cases over fixture packs written into temporary
repositories (manifests computed by each mirror's helper): descriptor decode,
stale, unlisted and deleted files, library roots, the v1 guard and legacy
descriptor, closure threats, the `Modes` fallback, homebrew behaviours and
extends, play-set diagnostics, origin-tagged expansion errors (messages compared
with the temporary spec/data directory written `<specData>`, so each pins the
owning pack's file) and one validator-policed extend whose `NewGame`/`newGame`
message is asserted verbatim (addendum d10; Go runs it through
`internal/data/packs_engine_test.go`, an external test package that installs
`engine.NewGame`), asserted by `TestPackLoaderCases` and "pack loader cases"
with identical ids and messages.

Validation is pack-driven (T-DATA-034) and shared, not mirrored: `tools/pack-lib.ts`
runs the record phase (every declared file against its declared schema, ids,
layouts, homebrew prefixes and provisional flags, mode sources, products, card
attach rules) and the materialization phase (every mode of every playable pack
composed with the TS `composePacks`, then the source rules, closed references and
executable-mode rules on its play set, and every extend result checked like a
record); `tools/ops-lib.ts` walks every declared file and extend result, resolving
each `{use}` in the library of the record's pack closure and checking the
per-`GameData` engine constraints per play set. validate-spec derives the
validation manifest from the declarations: since T-DATA-036 the v2 manifest
(`manifestEntries(…, 2)`), one entry keyed `pack` per pack listing its whole
closure (pack.schema.json, every closure pack's pack.json, declared files and
their schemas, and the layout files when a closure pack declares or extends
blocks). Loaders verify the root's entry only. v1 is the frozen `provisional-v1`
corpus only; both loaders reject a v1 entry beside a pack.json. No mirror reads
pack-lib at runtime. The knowledge, coverage, docs and queue tools read the packs
too (T-DATA-037): games, rule prefixes, rule docs, transcripts, provenance and
data files come from the declarations. The agent tooling is tools-only
(T-DATA-039): `scaffold.ts pack`/`pack-file`, `packs.ts`, the `pack-file:` queue
producer and fail-closed `promote.ts apply`; no mirror, loader or golden
changes. The block editor reads the packs too (T-DATA-040: `/api/packs`, asset
games from the source catalog, declared export targets); it is tools only, and
`play.ts` trace checksums are unchanged.

## Determinism contract

Same seed + same action sequence ⇒ identical resulting `GameState` on both
sides. The seeded RNG (`NewRNG`/`newRng`) must produce the same sequence given
the same seed; if the two RNGs can't be made bit-identical cheaply, document the
divergence here and compare states *modulo* RNG-internal fields.

> Current status: RNG is a simple, spec-matched LCG on both sides (see
> `domain` in each impl) so sequences match. Shuffle uses Fisher–Yates driven by
> that RNG.

### Setup RNG protocol

`NewGame` / `newGame` creates one RNG from `Config.seed` (`NewRNG(seed)`: the
state is the seed, then advanced once) and consumes it in this order and no
other. Each shuffle is the mirrored Fisher–Yates: for `i` from `len-1` down to
`1`, swap `i` with `Intn(i+1)`, where `Intn(n)` is the next 32-bit LCG output
modulo `n`.

1. **Starter pawns.** The `isStarter` pawn ids in data (pack load) order are
   shuffled; seat `i` takes element `i`.
2. **Action deck.** Every card id is repeated `max(copies, 1)` times in data
   order, then shuffled.
3. **Block pile.** The non–Central Core block ids in data order are shuffled.
4. **Threat pile** (only when the play set has threats). Every `token` threat id
   is repeated `max(copies, 1)` times in data order, then shuffled. Threat
   deployment pops from the end of that pile and draws no random numbers.
5. **Opening deal.** No shuffle: seat by seat, each player draws
   `startingHand[i]` (else `maxHandSize`) cards, each popped from the **end** of
   the deck. The discard pile is empty during setup, so a short deck deals
   fewer cards and never triggers the discard reshuffle.

Validation, control-card assignment and source-state fields draw nothing. A
new setup step that needs randomness must be appended after step 5 (or
documented here as an explicit protocol change with refreshed goldens), so
existing seeds keep their games. `TestSetupShuffleProtocol` and the TS `setup
RNG protocol` test replay steps 1–5 with a bare RNG and also check that the
next draw from the game's RNG matches, so an extra or reordered draw fails in
both mirrors.

## Differential parity harness

The shared goldens prove parity on scripted games. The differential harness
checks it on generated ones. `impl/go/cmd/mirror-play` and
`impl/ts/src/mirror-play.ts` take the same flags (`--pack`, `--mode`,
`--regression`, `--official`, `--goal`, `--seed`, `--players`, `--steps`), set up a game
with `allowProvisional` (or, with `--official`, strictly from the official
bundle with the printed starting roll, ADR-0044), and play a seeded
random-legal game:

1. Expand `AvailableActions` into concrete candidates in template order:
   listed `responses`, followed (for a template that also lists targets, such
   as a move that may stop in place or step) by its other completions; one
   action per legal `direction`; a one-space `path` per
   `target` (for a `resolve-choice`, also that target as `coord` + `spaceId`
   with option `relocate` when unset); a concentrated `assign-delete` per
   non-attacking pawn and then per live threat at the pending attack; for a
   bare `resolve-choice`, the template, then a `discard` of the responder's
   first `min(max(amount, 1), hand size)` hand cards (a short hand discards
   what it holds, ADR-0030), then `sacrifice` (each only when the
   template's option allows it); otherwise the template itself. Templates with
   `unresolvedTargets` are skipped.
2. Keep the candidates a cloned state accepts, then add "advance the phase" when
   a clone accepts it. Nothing legal ends the run with a `stuck` record.
3. Pick with a separate policy RNG, `NewRNG(seed + 0x5EED)`, and apply it.

Each step prints one canonical NDJSON record: `accepted`, `action` (canonical,
empty members dropped, or `null` for a phase advance), `candidates`, `legal`,
`events` (event types), `kind`, `state` (canonical state) and `step`. Step 0 is
the setup state. A game stops at a winner, at `stuck`, or after `--steps`.
Candidate counts and legality are part of the record, so an option-list or
validation divergence shows up as well as a state divergence.

`bun tools/mirror-diff.ts` builds the Go command, runs both commands over a
matrix (default: the official-pack `source` profile and the frozen `regression`
corpus, seeds 1–8, players 2–4, 300 steps), and compares the streams byte by
byte. For each diverging run it prints the first diverging step, every differing
JSON path with both values, and a reproducing command, then exits 1. Use
`--seeds 1-200 --steps 800`, `--players`, `--mode`, `--pack`, `--source` or
`--regression` for wider sweeps. The default matrix runs in the `engines` group
of the verify recipe, in about 10 seconds. `--official` selects the opt-in
official profile, and `--expect-winner` also fails any run that ends without a
winner. `--goal` (with `--official`) makes the policy prefer moves that take
control or finish a mission; both mirrors rank them the same way. The recipe
plays every official mode to a winner with it. The seeds are chosen for short
games, because play varies widely in length, and they must be chosen again
whenever a data correction changes the games. To find new ones, run the Go
command alone (`go run ./cmd/mirror-play --official --goal …`), then confirm
them here.

A `stuck` record means no legal action is left, which is always a bug. The
`--goal` searches found one: T-RULES-084, in Total War.

Until ADR-0044 the drivers expanded only a move's zero-step response, so
random play never left the Central Core. The first official sweeps then found
a Deja Vu softlock on Arms Industry (ADR-0045), a TS snapshot that dropped
a chosen phase effect's mark (`chosen`, ADR-0029; Go already wrote it), and a
TS discard choice that kept `amount: 0` for an empty hand where Go omits it.

The policy explores only what the option API offers, so a mechanic with no
template completion (for example a multi-step path or a split dice assignment)
is reached only through the scripted goldens.

## Parity status

| Feature | Go | TS | Notes |
|---------|----|----|-------|
| Domain types (slice) | ✅ | ✅ | |
| Data loader | ✅ | ✅ | one pack pipeline: rejects missing, stale, or unvalidated `spec/validation/manifest.json` entries before parsing, then reads only listed files |
| Content packs | implemented | implemented | v2 closure or v1 legacy descriptor, mode play sets, extends, closure behaviour library, closure threats (T-DATA-035); canonical manifest v2, v1 frozen corpus only, v1 pack.json guard on (T-DATA-036) |
| Setup + marker counts | ✅ | ✅ | |
| Turn loop + phases | ✅ | ✅ | |
| Live phase transitions + structured events | ✅ | ✅ | action-phase gate; rolls, draws, eliminations, control changes, winners, and validation failures are structured |
| Unified action reducer | ✅ | ✅ | `Apply` dispatches every ability/card/attach action; `RunTurn` drives a turn; identical (seed 123 delete) |
| Canonical snapshot + golden games | ✅ | ✅ | byte-identical snapshots; both mirrors assert the SAME `golden/*.snap` fixtures (whole-game + combat scenario) |
| Canonical state JSON + differential harness | ✅ | ✅ | sorted-key canonical encoding (`golden/game1.canonical.json`); `mirror-play` CLIs compared by `tools/mirror-diff.ts` in the verify recipe |
| Win detection | ✅ | ✅ | |
| Seeded RNG + shuffle | ✅ | ✅ | LCG, Fisher–Yates; documented setup RNG protocol with replay tests |
| Hex model + tile placement | ✅ | ✅ | axial coords; edge-connectivity + valid-orientation (Search) |
| Pawn positions + occupancy | ✅ | ✅ | pawns on core at setup; explicit capacity with legacy type fallback |
| Movement budget + activation | ✅ | ✅ | fixed/d6/2d6/hex + modifiers; card/once-per-turn/none gating |
| Hex movement execution | ✅ | ✅ | block-to-block; d6 sequence verified identical (seed 99) |
| Combat: Delete + elimination | ✅ | ✅ | single-target attack roll vs defense dice; full pipeline identical (seed 123) |
| Area attacks | ✅ | ✅ | Bomb-class area Delete and typed block `area-attack` effects apply one shared roll to every pawn in the affected block; identical across mirrors |
| Multi-target Delete | ✅ | ✅ | attack dice can be divided across co-located targets, including concentrating several dice on one target; identical across mirrors |
| Icebreaker: block + pawn control | ✅ | ✅ | roll vs ICE faces (provisional), marker placement/steal, Black-ICE penalty; identical (seed 5 → [6], success) |
| Search draw/placement decision | ✅ | ✅ | source activation commits before reveal; authorized placement retries retain the paid cost and tile; frozen synchronous behavior remains explicit |
| Reboot ability | ✅ | ✅ | eliminated pawn → Central Core under rebooting player |
| Card-use: activate abilities | ✅ | ✅ | play matching card → Delete/Icebreak; discard 1 → Search; discard 4 → Reboot; identical (seed 123) |
| Card attachment | ✅ | ✅ | attach to pawn/enemy/block, slot + cost checks, discard+refund on elimination/takeover; granted slots, recycle draw/hand modifiers, ICE-face / ICE-dice / Black-ICE modifiers, armor-style `defenseOverride`, ICE nullification, granted stealth reporting, and explicit attachment-granted movement activation with card / once-per-turn / `perTurn` / `d6` move-use budgets now resolve identically |
| Bonus economy | ✅ | ✅ | bonus icons form from authored block corners, collect once when one player controls all three contributing blocks, and pay/refund attachment costs; identical across mirrors |
| Typed effect execution | ✅ | ✅ | typed block `area-attack` and `place-pawn`, plus card-triggered `place-pawn`, execute in both mirrors with structured `pawn-placed` / combat events for the explicitly authored/tested slice; source accuracy is tracked independently |
| Effect op registry | ✅ | ✅ | typed block and card effects, attached-card phase effects, native pawn phase effects, block space stop effects, attached-card elimination preventions, pawn control-marker effects and attachment-time card effects dispatch through one-op-per-file registries (53 ops: 49 primitives and the `sequence`, `for-each`, `choice` and `optional` composers; 29 block bindings, 3 reserved; 11 card bindings, 7 reserved, none delegated; 12 attach-phase bindings; 2 control-card-phase bindings; 1 pawn-phase binding, whose op answers its own pending choice; 1 space-effect binding, whose op answers its own pending choice; 4 space-modifier bindings, whose ops answer continuous queries instead of resolving; 1 elimination-prevention binding, whose op answers its own pending choice; 1 control-marker binding; 2 card-attach bindings) that equal `spec/engine/ops.json`, including each op's class, suspension, node params, actor scope and selectors; one `when` predicate (`actor-controls-pawns`) registered from its own file per mirror, equal to the catalog `predicates`; a block slot or card effect may instead be an effect vocabulary node (`{op, params}`), strictly decoded, checked at construction and resolved through the same ops; an effect choice (`choice`, `optional`) opens a PendingChoice of kind `effect-choice` addressed by node path and re-resolved from GameData when answered; search eligibility and placement bonus demand come from op hooks; whole-block constructor validators run from one ordered list per mirror whose op ownership equals the catalog `validator` names and whose order equals the catalog `blockValidatorOrder`; 39 shared catalog vectors check search, demand and construction; the `attach-phase` (T-DATA-017), `pawn-phase` (T-DATA-018), `space-effect` (T-DATA-019), `space-modifier` (T-DATA-020), `elimination-prevention` (T-DATA-021), `control-marker` (T-DATA-022) and `card-attach` (T-DATA-023) surface hooks have landed, so every catalogued surface dispatches through the registry and no legacy binding, delegated binding or planned op remains |
| Block visual layout metadata | OK | OK | six entrances, bonus corners, asset refs, and the source-aligned 2–3–2 point-up placement layout; displayShape renders circle/capsule/compound source coverage only, with no effect or movement resolution |
| Space-to-space movement | ✅ | ✅ | intra-block neighbours + rotation-aware cross-edge boundary hops; path/capacity/budget behavior is mirror-tested, while provisional data records still need source review |
| Card-use: move / attach | ✅ | ✅ | card movement consumes its printed-budget card; attachment actions are live; attached effect grants/removals remain a separate gap |
| Shadowraiders expansion | ✅ | ✅ | every printed block, action card, pawn, control card and threat; missions, stealth, mercenaries, direction dice and medals ([below](#shadowraiders-and-its-modes-adr-0047-adr-0048)) |
| Mode recipes and automated rivals | ✅ | ✅ | all seven modes of the Shadowraiders rulebook, including the Chaos and Outbreak turns and team marker supplies |

## Content-catalog parity

The [asset review register](artifacts/asset-review.md) is a shared,
non-executable source sidecar: 228 asset records and 557 sheet parts. Neither
mirror loads it, and it creates no temporary language gap. Canonical corpus
promotion, bilingual verification, exact block topology and flagged source
interpretations remain shared gaps under T-SOURCE-REVIEW-002. Existing engine
coverage and provenance maturity are not promoted by this review.

Both loaders expose the same optional `controlCards`, `threats`, `missions`, and
`modes` collections. A collection no play pack declares loads as an empty array,
and `modes` is the closure's `modes` records in load order, or the one-item
`[mode]` fallback when there are none; since T-DATA-035 an empty `modes.json`
falls back in TS as in Go (TS used to return `[]`). Both loaders run one pack
pipeline: the v1 frozen corpus loads through a synthesized legacy descriptor
(the root alone, declaring only the legacy files that exist), every read is of
a file the root's manifest entry lists (fail closed), and pack.json is decoded
strictly (unknown keys rejected in both mirrors).

This is data-model parity only. It intentionally does not claim implementation

`spec/data/shared/behaviours.json` (the behaviours library, T-DATA-012) and its
schema `spec/schema/behaviour.schema.json` are in every closure entry of the
validation manifest (`shared`, `speedrunners` and `shadowraiders`). Unlike the collections above, the library is
loaded by both engines: the library is the `behaviours` collection of the
root's closure (a v1 legacy root reads `shared/behaviours.json` when it exists),
and each loader expands every `{use, with}` reference in composed block slots
and card effects on the raw JSON tree before typed decode, at the record's
origin site, with the same checks in the same order and the same error messages
(keys and ids are quoted verbatim and object keys are visited in Unicode
code-point order in both mirrors); neither keeps the library in `GameData`. A
missing library is an empty one, which is how the frozen `provisional-v1`
corpus (no `shared/` directory) keeps loading, and expanding with an empty
library is a no-op for content without references.

## Local quick-match delivery

Both mirrors load the provisional four-marker profile from shared
`speedrunners/modes.json` while the default mode retains official 10/8/6
markers. Live reducers enforce active-pawn ownership, free-versus-card
activation, movement-card payment, and rejection of free markers/client
combat bonuses. Rejections restore all state and the RNG. Live play freezes
after victory. Paid split Delete and combat roll events match across mirrors.
The legacy low-level utility reducers remain compatible with older demos.

Mirrored `live-match` suites assert ordinary-setup replay against
`golden/quick-match.trace.json` and `golden/quick-match.snap`, a real
four-block victory, finished-state freeze, action authority, RNG rollback,
and split-attack card cost/rolls. The older utility game golden now stops at
the winning action phase. There is no temporary mirror gap in this delivery.
Broader phase effects/non-move use budgets and
source-complete content remain shared accepted gaps in the backlog and
compatibility matrix.

## Tabletop combat wave

T-PLAY-003 changes only the local host/client transport: confirmed recovery
traces, host-scoped session identities and reconnect behavior. Neither mirror's
game state, seeded RNG protocol or game actions change.

| Concept | Go | TypeScript |
| --- | --- | --- |
| Played-card zone / recycle selection | `PlayedCards` / `ActRecycle` | `playedCards` / `recycle` |
| Matching-card Reboot | `PlayRebootCard` | `playRebootCard` |
| Validated threats available to a pack (its closure's threats files, T-DATA-035) | `data.LoadThreats` | `loadThreats` |
| Threat deployment / recovery | `DeployThreats` / `ResetThreats` | `deployThreats` / `resetThreats` |
| Public roll / assignment | `RollDelete` / `AssignDelete` | `rollDelete` / `assignDelete` |
| Fixed retaliation / collection | `AssignThreatAttack` / `CollectThreat` | `assignThreatAttack` / `collectThreat` |
| Cumulative printed skulls | `EffectiveAttackSkulls` | `effectiveAttackSkulls` |

Both mirrors test response interruption, rejection rollback, paid rolls, clone
isolation, post-roll concentration, fixed attack priority, recovery, collection,
matching-card Reboot, physical recycle copies, joint modifiers, stealth, event
deployment and discrete player-count validation. No temporary language gap.
Full source decks/blocks/pawns, missions and Chaos/Outbreak/team mode execution
remain shared gaps under T-PLAY-002.

`golden/threat-combat.snap` also fixes the complete state during the public-roll
response window; both threat suites require the same serialized bytes.

## Source-foundation delivery

| Concept | Go | TypeScript |
| --- | --- | --- |
| Frozen provisional corpus (v1 manifest, synthesized legacy descriptor) | `data.LoadRegression` | `loadRegression` |
| Physical control-card state | `domain.ControlCardState` | `GameState.controlCards` |
| Pawn/control-card ownership | `SetPawnControl` | `setPawnControl` |
| Acting Icebreaker modifier | `Pawn.IcebreakerModifier` | `Pawn.icebreakerModifier` |
| Arrow exception / step modifier | `IgnoresDirectionArrows` / `MovementStepModifier` | `ignoresDirectionArrows` / `movementStepModifier` |
| Action option query | `AvailableActions` / `AvailableAction` | `availableActions` / `AvailableAction` |

Both source-foundation suites verify canonical Central Core, four printed starters, colors/control-card assignment, extra Icebreaker faces, retained Reboot authority, Octagon arrows/Search removal, Simstim movement cancellation, accelerator costs/step modifiers/refunds, E-Synapse use/reset, and query isolation including RNG. They share `golden/source-foundation.snap`. Existing golden and live-match suites explicitly load the frozen provisional corpus.

No temporary language gap is introduced. Full content, broader lifecycle exceptions, broader phase choices and later modes remain shared gaps. Simstim's bonus lifetime follows ADR-0036: `ReconcileControlledBonus` / `reconcileControlledBonus` (`controlled_bonus.go` / `controlled-bonus.ts`) run after every accepted action, choice and phase and keep `controlledBonusGrants` in the snapshot; `simstim_test.go` and `simstim.test.ts` mirror each other. Action templates cover the current source-foundation actions and public combat; broader special effects/reaction queries must grow with their resolvers.

The sandbox preserves the historical quick-match data checksum using the frozen corpus. Canonical source-foundation traces use a separate checksum including control-card data, and cannot be imported under the regression checksum.

## Initial phase-choice delivery

| Concept | Go | TypeScript |
| --- | --- | --- |
| Typed attachment obligation | `domain.PhaseEffect` | `PhaseEffect` |
| Pending phase obligation/decision | `domain.PendingEffect` / `domain.PendingChoice` | `PendingEffect` / `PendingChoice` |
| Begin obligation processing | `StartPhaseEffects` | `startPhaseEffects` |
| Resolve discard/sacrifice choice | `ResolvePhaseChoice` / `ActResolveChoice` | `resolvePhaseChoice` / `resolve-choice` |

Mirrored tests cover Toxin authority, exact physical-card discard, sacrifice/refund, stale/repeated response rejection, phase blocking, RNG/state rollback, queue clone isolation, Rootkit's action-end discard, and Selective Disclosure's self-discard. `golden/phase-choice.snap` and `golden/phase-choice.events.json` are shared across both suites. `golden/source-options.json` also asserts action-template parity.

PHASE-EFFECT-ORDER remains a shared accepted gap under T-RULES-005: multiple same-timing obligations reject atomically rather than adopting an unsupported ordering policy. Toxin, Rootkit and Selective Disclosure remain provisional and partial. The local Beginning-turn choices scenario supports and replays the single Toxin decision. There is no temporary mirror divergence.

Both constructors reject unsupported mode setup steps and win/loss conditions instead of applying the Speedrunners bootstrap to catalog-only expansion modes. Canonical official play also refuses provisional content. T-RULES-006 revokes the three page-one block pilots' incorrect effects/verification in shared data; it creates no language gap. Frozen typed-effect scenarios remain regression evidence only.

Official constructors refuse provisional records unless the selected mode is explicitly provisional or the caller opts into `Config.AllowProvisional` / `Config.allowProvisional` for a source-review fixture. Unsupported setup and win/loss ids are rejected even with that opt-in. Regression loaders mark their returned mode as experimental in memory; frozen source bytes are unchanged. Historical threat sidecars also support explicit regression loading, and frozen files bypass Git newline conversion to preserve their recorded hashes.


## Beginning-card decision extension

| Concept | Go | TypeScript |
| --- | --- | --- |
| Positive draw/discard count | `PhaseEffect.Amount` / `PendingChoice.Amount` | `PhaseEffect.amount` / `PendingChoice.amount` |
| Relocation threat policy | `PhaseEffect.ThreatMode` | `PhaseEffect.threatMode` |
| Engine destination query | `PhaseChoiceTargets` | `phaseChoiceTargets` (via `availableActions`) |
| Resume interrupted bookkeeping | `ResumePhaseEffects` | `resumePhaseEffects` |
| Relocation response | `Action.Coord` / `SpaceID` / `OptionID: relocate` | `Action.coord` / `spaceId` / `optionId: relocate` |
| Printed card type / own classes | `ActionCard.Type` / `Class` | `ActionCard.type` / `class` |

Both `phase_card_effects_test.go` and `phase-card-effects.test.ts` cover Electric Sheep sacrifice-before-draw, refund, retained starter control card, depleted deck/discard, seeded recycling and card conservation; Insider Trading exact duplicate discards, hand-size benefit and atomic shortfall rejection; Jetpack destination capacity, occupied/unknown/mixed responses, query/RNG isolation, refund and unresolved threat destinations. The shared `phase-relocation.snap` and `phase-relocation.events.json` assert the pending window and ordered semantic events. Canonical foundation/choice goldens are refreshed for the added provisional definitions; all frozen historical fixtures remain byte-identical.

Synthetic explicit normal-movement effects test beginning-phase threat response, paid public roll, post-roll assignment, surviving-threat retaliation, elimination and deferred marker/threat reset. Canonical Jetpack does not inherit that synthetic policy. Shared gaps remain PHASE-EFFECT-ORDER, FORCED-DISCARD-SHORTFALL (T-RULES-007), JETPACK-THREAT-ACTIVATION (T-RULES-008), broader reaction timing and remaining content. All six phase cards remain provisional; no language gap is introduced.


Phase-event journals preserve elimination → discard → draw → phase advancement, including cards immediately recycled into hand. Both suites also assert `golden/phase-sacrifice.events.json`, `golden/phase-combat.snap` and `golden/phase-combat.events.json`; the latter covers choice, relocation, public roll, assignment and retaliation before phase resumption. `ValidatePhaseEffect` / `validatePhaseEffect` rejects unsupported triggers/kinds/counts/policies during construction. Queries expose accepting retaliation, and tests cover explicit placement without activation as well as normal movement with/without a Delete response. The sandbox formats choice/discard/relocation events directly. Trace commands retain their existing formats; source-bound checksums reject older canonical corpora and historical frozen traces retain their checksum.


## Source lifecycle and Dummy replacement wave

| Concept | Go | TypeScript |
| --- | --- | --- |
| Explicit historical corpus | `GameData.RegressionFixture` | `GameData.regressionFixture` |
| Source state / physical pawn pools | `RulesVersion` / `Reserve` / `OutOfGame` | `rulesVersion` / `reserve` / `outOfGame` |
| Control-card zone | `ControlCardState.Zone` | `controlCards[].zone` |
| Replacement attempt / final cleanup | `attemptEliminatePawn` / `finalizePawnElimination` | `eliminatePawn` / `finalizePawnElimination` |
| Pending replacement | `PendingEliminations` / `DecisionSerial` | `pendingEliminations` / `decisionSerial` |
| Defender response query | `PreventionResponses` / `AvailableAction.Responses` (offered by the `prevent-by-discarding-self` op choice, T-DATA-021) | `preventionResponses` / `AvailableAction.responses` |
| Replacement response | `ResolveEliminationChoice` (the elimination-prevention shell; the op answers, T-DATA-021) | `resolveEliminationChoice` |

Both prevention suites verify a defender response during another player's turn, exact attachment consumption/refund, retention of other benefits, ordinary-action rejection, stale/mixed/unauthorized responses, query/RNG isolation, queue/pool clone isolation, a second attack after protection is spent, Reboot retention versus reserve/common cleanup, typed placement and whole-piece conservation. They share `golden/prevention.snap` and `golden/prevention.events.json`. Tests also cover failed Black ICE, area attacks, fixed retaliation during a beginning movement, deferred phase reset, unsupported handler rejection, and atomic rejection of sacrifice or simultaneous protected casualties. Both compatibility reducers now roll back rejected resolutions; TypeScript also removes optional fields created after its backup.

Direct bilingual p.5 review corrected unused starters: source-mode pieces/cards go out of game. Source-foundation tests cover two/three/four-player exclusion. Canonical source goldens now include version, reserve/excluded pools and card zones; frozen snapshots and corpus bytes are unchanged. Go block-effect APIs now return errors alongside results so replacement failures propagate through Search and Icebreaker. TypeScript mirrors the same failure behavior by throwing to the atomic reducer.

Dummy remains provisional under PREVENTION-SACRIFICE and PREVENTION-SIMULTANEOUS (T-RULES-010). Full source control-card content, attachment class/slot cascades and later modes remain shared gaps. No temporary language gap is introduced. The sandbox has an explicit Dummy fixture and public piece/card-zone projection; it replays/undoes defender-owned pending decisions with canonical checksums.


The same re-audit adds SR-CARD-008 own-class grants and corrects printed Accelerator/E-Synapse names and classifications in shared data. Both `source_attachment_classes_test.go` and `source-attachment-classes.test.ts` verify grant/native-definition isolation, paid takeover cleanup and `golden/attachment-classes.json` query parity across seven records. The inspector shows these engine-computed classes.

SR-CARD-009 revokes the old Cracker-card pilot: the canonical alias now names Gentleman Loser, a Block attachment with `on-attach` placement intent. Playing its Icebreaker strip no longer places Cracker. Both mirrors reject its unsupported attachment resolution atomically and refuse to treat it as official content even if provisional flags are cleared. Generic pool-placement tests now use an explicitly synthetic card. Frozen typed-effect fixtures retain their old data/behavior and are labeled historical. Block-extension placement and target decisions remain T-RULES-013; target-class/slot lifecycle remains T-RULES-012. No mirror gap is introduced.

Source-version states also route `Apply` / `applyAction` through live authority and phase checks. Only explicitly tagged historical fixtures retain phase-free compatibility dispatch. Primitive resolution helpers remain separate from the command API. Mirrored tests reject phase and foreign-player bypass through the compatibility entry as well as through the eventful entry.

## Malware attachment eligibility delivery

`Attach.ForbiddenClasses` / `Attach.forbiddenClasses` load the same schema field. Source attach reducers require an existing effective-class match when `class` is present and reject any `forbiddenClasses` match before payment. Own-class aggregation no longer treats target restrictions as grants; only explicit frozen-regression data retains that behavior. The three provisional synthetic class placeholders were migrated in the live JSON; historical corpus bytes and golden traces remain untouched.

Both `attachment_restrictions_test.go` and `attachment-restrictions.test.ts` verify native and gained Operative exclusions, required-class matching and exclusion precedence, inability to qualify a card using its own class, query/rejection RNG isolation, Worm recycle capacity, cancelled Delete/movement, separate action-strip use and takeover cleanup. All three share attached/cleanup snapshots and ordered events in `golden/attachment-restrictions.json`. Canonical fixture snapshots were refreshed for the expanded source deck; frozen regression goldens retain their original checksums. The sandbox's Malware target restrictions fixture, editor exclusion field and browser/replay tests exercise these contracts. No language gap is introduced; provider-dependent slot cleanup remains T-RULES-012.

## Physical attachment slots delivery

| Concept | Go | TypeScript |
|---|---|---|
| Chosen physical location | `Attachment.SlotRef`, `Action.SlotRef` | `Attachment.slotRef`, `Action.slotRef` |
| Rooted location queries | `PawnAttachmentSlots`, `AvailableAttachmentSlots` | `pawnAttachmentSlots`, `availableAttachmentSlots` |
| Single-card and descendant removal | `DiscardPawnAttachment` | `discardPawnAttachment` |

Both `attachment_slots_test.go` and `attachment-slots.test.ts` verify repeated copies in distinct locations, native/granted slots of the same type, explicit ambiguous choices, occupied/unreachable refs, grounded grants, read-only fixture inference, query/RNG and rejected-command isolation, clone independence, phase and prevention cleanup, unrelated benefits, and physical card/counter conservation. They assert shared attached/cleaned snapshots and ordered events in `golden/attachment-slots.json`. Source state/snapshot protocol advances to `source-v2`; source goldens are refreshed while historical fixtures remain byte-frozen.

The sandbox renders engine-enumerated source attachment choices, sends the chosen reference and shows slot occupancy. Host tests execute nested cleanup across ordinary phase progression and verify replay/undo; browser acceptance covers selection and resumed reference preservation. The canonical checksum adds the rules stamp and explicitly rejects old source traces. This generic prerequisite does not complete the remaining Gunhed/weapon/module content or cumulative Delete activations. T-RULES-012 continues with those component corrections; no temporary language gap is introduced.

## Printed Delete delivery

| Concept | Go | TypeScript |
|---|---|---|
| Printed contribution | `Attach.Delete`, `DeleteAttribute` | `Attach.delete` |
| Strength/badge query | `PawnDeleteProfile` | `deleteProfile` |
| Supported activation routes | `DeleteActivationOptions` | `deleteActivationOptions` |

`delete_attributes_test.go` and `delete-attributes.test.ts` cover Gunhed/AK-12kM/Servocanon copy counts, strips, costs, slots and attributes; independent card/free routes; native and attached strength; cancelled activations; insufficient cost; free-use exhaustion/reset; invalid repeated rolls/assignments; pending public-roll snapshots; physical card conservation; takeover refunds; direct/split/area payment semantics; source joint initiator/contributor separation; and malformed/unsupported definitions. Shared `golden/delete-attributes.json` asserts installed and public free/paid windows, next-turn reset, query options and ordered accepted events. Source evidence was regenerated against the corrected deck; frozen corpus evidence remains untouched.

T-RULES-014 records the EN/ES p.26 conflict. Multiple free activators are rejected atomically in both mirrors, while a separate paid route remains legal. Movement p.25 wording agrees and is not revoked. Gunhed and AK-12kM are promoted; Servocanon remains provisional. The sandbox consumes the engine's independent roll choices, shows printed skulls/activators and replays the new Test Lab fixture with a clearly synthetic adapter/defense profile. Editor controls retain printed Delete strength separately from activation. The existing CI suite discovers all new tests; no mirror gap is introduced.

## Virus and Lima Flag delivery

Both mirrors load the same `gain-target-control` effect and `Attach.ForbiddenDestinations` / `Attach.forbiddenDestinations`. The first executes only after legal zero-cost Enemy attachment; it journals all discards, refunds and physical card transfer. It now resolves through the `gain-target-control` op on the `card-attach` surface (T-DATA-023). Neutral targets now reject in source mode, while frozen regression semantics remain unchanged. The second governs entry into a Central Core category across space/card/rolled/hex movement. Post-discard relocation previews distinguish settled movement/placement and isolate unresolved source wording.

`malware_control_movement_test.go` and `malware-control-movement.test.ts` assert `golden/malware-control-movement.json`: before/after states, Virus slot options, Lima movement targets and ordered semantic events. Mirrored tests cover gained Cleaner classes, consumed source card, paid-counter refunds to the former owner, physical-card conservation, class/own/neutral/range/slot rejections, whole-path/hex entry, internal/exit movement, action-strip separation, explicit versus unresolved relocation policy, discard-before-movement and rejected state/RNG. The raw Go target JSON now uses TS-compatible `coord`/`spaceId` keys; this was exposed by comparing the shared targets directly rather than normalizing them away.

Both sandbox fixtures exercise the real engine handlers using explicitly synthetic target class/topology where required. Host tests cover control-card transfer, options, invalid movement, replay and undo; browser tests verify takeover logs/refunds, movement choices and editor field retention. All source goldens were refreshed for the two added live cards; frozen fixture bytes were not changed. Spammer persistence remains T-RULES-015; Trojan hand reveal is delivered in the following section, while broader official setup/content/mode gates stay open. No temporary language gap is introduced.

## Trojan and player-view delivery

`Attach.ControllerHand` / `Attach.controllerHand` loads the shared `face-up` policy; both source constructors reject unsupported values and block attachments. Trojan has bilingual verified identity, symbols, no cost, one copy and strip. `ControllerHandRevealed` / `controllerHandRevealed`, `PlayerView` / `playerView`, and `EventsForPlayer` / `eventsForPlayer` mirror the ADR-0009 projection contract. They detach nested values and preserve state/RNG. Public view format is `zaibatsu-player-view/v1`; canonical trusted snapshot shape stays unchanged.

`player_view_test.go` and `player-view.test.ts` cover owner/opponent/spectator privacy, pile counts, authorized/off-turn choices, current draws versus historical journal privacy, unknown viewers, option isolation, clone equivalence, costs/conservation, attachment versus strip use, takeover, elimination and provider/duplicate reveal cleanup. Both assert shared `golden/player-view.json` intermediate views and ordered semantic events. Sandbox host/browser tests cover reveal perspectives, replay, undo and editor retention. Source goldens were refreshed for the new physical card; frozen corpus bytes remain unchanged. No language gap is introduced. Search reveal/placement choices are delivered in the following section; authenticated network transport remains a separate requirement; local operator access is explicitly trusted.

## Source Search decisions and protocol v3

`PendingChoice.BlockID` / `blockId` and `Reference` / `reference` hold the drawn physical block. `BeginSearch` / `beginSearch`, `SearchDeclarationError` / `searchDeclarationError`, `SearchPlacementResponses` / `searchPlacementResponses` and `ResolveSearchPlacement` / `resolveSearchPlacement` mirror the commit → draw/reveal → authorized placement sequence. Source queries are independent of hidden tile order. Typed `block-drawn` and `block-placed` events bracket the pending window. `SupportsSearchBlockEffect` / `supportsSearchBlockEffect` gates the registered placement subset; unsupported official content fails construction.

`search_choice_test.go` and `search-choice.test.ts` share `golden/search-choice.json`: pre-declaration, committed draw with byte-identical pending snapshot, response options, observer reveal, placed state and ordered events. Tests cover free-use timing/reset, repeated duplicate physical costs, exhausted piles, public geometry, illegal/stale/unauthorized/interleaved responses, clone/query/RNG isolation, bonus/threat timing, physical block/card conservation and explicit unsupported definitions. The source sandbox consumes engine declarations and responses, previews only revealed tiles and exercises replay/undo on both sides of the choice. Browser tests cover controls, disabled phase skips and restored pending decisions.

Source constructors now emit `source-v3`; source checksums include `source-v3/search-choice`. Previous source slot checksums are rejected clearly. Envelope v1/v2 and frozen corpus behavior/checksums stay compatible. Source goldens were regenerated; no frozen evidence was changed. This completes T-RULES-017's generic sequence, while full printed block/effect coverage and remaining modes stay open; roll-before-choice movement is delivered in the following section. No temporary mirror gap is introduced.

Source Search placement journals `block-placed`, newly formed `bonus-icon-created` events, then any supported area-effect `roll` in printed order. Tests force a later threat-data failure after that roll and prove rollback restores the pending tile, board, pile and RNG without refunding the prior accepted activation.

## Rolled movement decisions and source protocol v4

| Concept | Go | TypeScript |
|---|---|---|
| Committed movement descriptor | `domain.PendingMovement` | `PendingChoice.movement` |
| Roll eligibility | `RolledMovementError` | `rolledMovementError` |
| Commit and roll | `BeginRolledMovement` | `beginRolledMovement` |
| Pure path prefix projection | `MovementChoicePreview` | `movementChoicePreview` |
| Authorized finish/stop | `ResolveMovementChoice` | `resolveMovementChoice` |

Both mirrors accept `roll-movement` before a `move-path` choice, preserve its paid card/use and public dice through rejected responses, and use the committed budget exactly once. Observers see public movement data; only the responder gets options. Native cannot-move and attached cancellation now reject every source movement route, including within-block entry and explicit normal relocation. Explicit placement remains separate. Independent card movement options are exposed alongside and after a free movement ability. Legacy dice-use-count metadata is rejected by source constructors; frozen runtime retains it explicitly.

`movement_choice_test.go` and `movement-choice.test.ts` assert `golden/movement-choice.json`: committed byte-identical snapshots, options, observer view, occupied prefix, completion events and zero-budget option JSON. Tests cover costs/copies, native/granted dice, one/two dice, zero stop, marker commit/reset, stale/unauthorized/over-budget/interleaved rejection, pure views/clones/RNG, occupancy, Core entry, cancellation, threat stops, stealth and placement-versus-movement. Sandbox host/browser tests cover roll-first controls, exact-budget previews, occupied pass-through, replay and undo.

Current source state is `source-v9`, checksum stamp `source-v9/internal-arrows-block-discards`; prior v2/v3/v4/v5/v6/v7/v8 source checksums reject clearly. Trace envelopes and frozen corpus/snapshots/checksums remain unchanged. Source goldens were refreshed. Go source occupancy diagnostics now match TS and the shared preview exactly, retaining historical frozen message formatting.

Physical marker continuity now executes in both mirrors under SR-MOVE-005/ADR-0012. `use_markers.go` maps to `use-markers.ts`; both store native references by control-card subject and active uses inside stable attachment instances. `use_markers_test.go` and `use-markers.test.ts` assert `golden/use-markers.json` for spent/captured/reset snapshots, observer allocations and ordered events. Equivalent tests cover duplicate independence, provider cleanup, unrelated reindexing, retained/common/reserve cards, native ability families, clone/query isolation, rejected reuse/RNG and strict official construction. Sandbox host/browser evidence covers capture, inspector state, beginning reset, replay and undo.

T-RULES-021 is closed by ADR-0038 in both mirrors: a discarded card takes its use marker out of play, a redrawn copy attaches fresh, neither mirror writes `unresolvedUseCards` any more, and both drop the reattachment rejection and the strict official limited-use gate. SR-MOVE-005/T-RULES-019 is implemented. Frozen keys/goldens/checksums are unchanged. There is no temporary Go/TS implementation gap.


SR-MOVE-006/T-RULES-020 now accepts zero-step fixed/card movement in both mirrors. `zero_movement_test.go` and `zero-movement.test.ts` assert `golden/zero-movement.json` for isolated action options/responses, native spent state, two duplicate physical card payments, final state and ordered events. Equivalent tests cover clamped zero allowance, free/paid limited grants, costs, ownership/cancellation, pending work, phase/winner rejection, unchanged full state/RNG, no threat awakening, beginning reset and frozen rejection. Sandbox controls consume engine fixed/card templates, support current-space finish, and replay/undo both costs. Source goldens refreshed to v6; frozen fixtures/checksums remain unchanged. No temporary mirror gap or full mover/mode completion claim.


SR-BOARD-006/007 and SR-DEFENSE-001 execute in both mirrors. `PlaceNeutralPawn` maps to `placeNeutralPawn`; `DefenseProfile` maps to `defenseProfile`; `ValidateSpaceModifier` / `ValidateBlockDefenseSpaces` map to the same camelCase helpers. Shared JSON includes exact space defense dice, non-playable zones and a distinct neutral placement effect. Both loaders retain those fields. Source v7 stamps reject previous source semantics, and all source goldens are refreshed; frozen fixture bytes and checksum remain unchanged.

`toyeku_test.go` / `toyeku.test.ts` assert `golden/toyeku.json` for the verified tile, initial/pending/placed snapshots, 36 public placement responses, observer state and ordered neutral events. Equivalent tests cover exact topology/capacity/ICE/corners, matching space/card zones, physical-piece conservation, real movement, no phantom center shortcut, repeated block control without pawn capture, invalid reserve/card states, clone isolation and unchanged RNG. The retained id `idoru` is a block alias, not proof that the provisional Idoru pawn is complete.

`defense_spaces_test.go` / `defense-spaces.test.ts` assert `golden/defense-spaces.json` against p.21's exact profiles and armor/space composition. Both mirrors cover every pawn attack route, fixed threat retaliation, moving away, detached queries/data, numeric/malformed rejection and preservation of a committed public roll. Strict official construction rejects unsupported numeric defense modifiers. Sandbox host/browser checks cover real Toyeku placement, neutral inspector/events, current defense, replay/undo and persisted editor dice/title-zone controls. There is no temporary mirror gap. Idoru is settled by ADR-0037, Hacktivism by ADR-0039 and Sprawl by ADR-0041.

## Control-card markers and Idoru source correction

`control_markers.go` / `control-markers.ts` mirror actual pawn acquisition, counted card allocations, available-marker costs, return-before-new-allocation takeover, immediate victory and detached physical-location queries. Both domain/loaders retain `ControlMarkerEffect` and `ControlCardMarker`; classless Idoru has exact ICE1/6, all six defense faces, card movement, no native ability and two slots. ADR-0037 settles the lifecycle: a card that still bears the new controller's marker keeps it and gets no second one in both mirrors (`TestIdoruCommonCardRetentionAndSameOwnerReacquisition` / `Idoru: literal card-marker retention on reserve release; same-owner reacquisition keeps the marker`). The pawn and card are no longer provisional.

`control_markers_test.go` / `control-markers.test.ts` assert `golden/idoru-control-markers.json` for attributes, initial/gained/transferred states, public observer projection and ordered semantic events. Tests cover preview RNG, allocation/view/clone isolation, repeat zone synchronization, malformed/missing/exhausted marker rejection, victory, literal reserve/common retention and explicit rejection of unresolved same-owner reacquisition. The source event journal omits absent previous owners in both mirrors. Effect errors now propagate in both pipelines, including typed placement. The marker placement now resolves through the `place-on-control-card` op on the `control-marker` surface (T-DATA-022). There is no temporary mirror gap beyond a message-only guard-order difference for multiply invalid states, recorded under T-DATA-016.

Source protocol is now `source-v9`, checksum stamp `source-v9/internal-arrows-block-discards`; changed rules/data cannot replay as older source semantics. Historical regression data and trace/checksum remain unchanged. The sandbox's Idoru marker fixture exercises engine-owned Icebreaker selection, marker inspection, victory, replay/undo and source attributes. This is partial rule coverage, not official-match acceptance.

## Internal arrows and Sprawl block decisions

`space_arrows.go` / `space-arrows.ts` validate and filter directed internal links; `block_discards.go` / `block-discards.ts` mirror controlled/retained pawn counting, private per-player physical-hand commitments, deferred public discards and viewer-owned options. Both models/loaders/snapshots/clones include SpaceArrow and PendingBlockDiscards. Go's action defaults and TS's optional zero-valued unused fields are handled equivalently. Hacktivism runs its marker sacrifice batch (ADR-0039).

`sprawl_test.go` / `sprawl.test.ts` assert golden/sprawl.json for both corrected tiles, initial/revealed/placement/first-commit/final snapshots, each owner's options, masked projections and ordered semantic events. Equivalent tests cover forward/reverse/alternate links, a rotated cross-edge exit, Octagon attachment/removal, malformed arrow schemas, retained ownership, duplicate cards, reverse response order, stale/wrong/extra choices, phase/action interleaving, shortfalls and unchanged state/RNG. Host/browser tests exercise placement, partial commitments, replay/undo and actual arrow-filtered movement; model/browser tests retain authored links through save/load/export. There is no mirror gap.

Source protocol is source-v9, checksum stamp source-v9/internal-arrows-block-discards. Source goldens refresh under these semantics; old source-v8 traces reject clearly and frozen fixture bytes/checksums/behavior stay intact. SR-MOVE-007 is implemented. Hacktivism is implemented under ADR-0039 and Sprawl under ADR-0041.

### Antro optional stops and Phase-Loop (source-v10)

Both mirrors now share `SpaceEffect`, space-discard decisions, `Action.attachmentId`, `SpaceEffectResponses` / `spaceEffectResponses`, stop validation, atomic response/cleanup and phase resumption. Engine-owned options are pure and owner-scoped. Source fixed/card/hex/rolled movement shares the stop hook; normal relocation pauses beginning completion while the optional choice is pending. Rejected responses preserve committed movement rolls/use markers and full state/RNG. Shared `golden/antro.json` records Search, the optional window, physical responses, provider removal/refunds and ordered events. Mirrored tests cover Gadget removal, opponent Add-ons, illegal responses, pass-through/zero/return stops, malformed identity rollback, relocation policy, strict official acceptance and the space choice preceding threat combat (ADR-0043).

`EffectiveIcebreakerModifier` / `effectiveIcebreakerModifier` merges acting pawn/attachment attributes; Phase-Loop is source-verified in shared data with extra die1, immunity, hand−2, cost1 and its separate strip. Tests cover both target routes, failed Black ICE before/after removal and absent target ICE. Sandbox physical response buttons, modifier inspector, trace/undo/recovery and editor retained fields cover this slice. Current source protocol/checksum advances to source-v10 / source-v10/optional-space-discard, rejecting v9 traces; frozen22 files and historical replay remain unchanged. This does not accept a full official mode.

### Electromagnetic Pulse and public sacrifice commitments (source-v11)

Both mirrors share typed threshold/amount data, `PendingBlockSacrifices`, per-owner choices, pure executable/unresolved target queries, public selected-pawn events, whole-batch revalidation and normal sacrifice cleanup. Either owner can commit first; eliminated pieces/refunds wait for the full batch, then use stable seat order. Shared `golden/emp.json` covers Search reveal, pending choices, options, public committed views and final states/events. Tests cover source geometry/defense/ICE/bonus/arrow, retained control counts, Reboot retention versus reserve/common release, provider attachments/refunds, card/piece conservation, authority/interleaving, invalid/stale choices, final revalidation, cloning/RNG, unsupported prevention and strict official gates.

TS `block-sacrifices.ts` maps to Go `block_sacrifices.go`; query/choice/validator names have their usual casing. Source snapshots/checksums advance to source-v11 / source-v11/global-pawn-sacrifice, rejecting prior v10 traces. Source goldens refresh; frozen22 bytes and historical semantics stay unchanged. Sandbox Test Lab, player/spectator views, replay/recovery/undo and editor threshold save/load/export cover the delivery. SR-BOARD-011 is implemented under ADR-0040: one public batch, retained-only controllers skipped, strict official construction accepted.

### Copyleft and physical bonus reserve (source-v12)

Both mirrors now load source supply24 from mode data, copy it into state and derive public reserve/free/invested/onBoard quantities. `bonus-pool.ts` maps to `bonus_pool.go`; grant, reserve guards and descriptor checks are shared concepts. Bonus icons allocate real counters before block effects, then transfer them exactly once on collection. All positive card/threat/block awards share the guard; existing pay/refund/provider cleanup preserves allocation totals. Go detection/collection helpers return errors, with all callers updated; TS throws. High-level state/action/phase entry points remain compatible. Frozen files and historical payouts are unchanged.

Shared `golden/copyleft.json` asserts byte-identical initial, revealed, on-board and collected snapshots plus public views/options/pool summaries and ordered allocation/award/collection events. Mirrored tests cover exact geometry/arrow/defense/normal artwork spaces, four-player awards without board-pawn requirements, exhausted-reserve collection, paid attachments/refunds, card/threat reserve guards, malformed allocations/descriptors, pure funded-orientation previews, invalid choices/RNG and official gates. Public queries and snapshots/clones detach new fields. The spec validator cross-checks supply against sourced inventory. Source state/checksums advance to source-v12 / source-v12/physical-bonus-reserve and reject v11 source traces.

Sandbox Copyleft staging, pool summaries, semantic history, replay/recovery/undo and editor save/load/export cover the delivery. The previous Eiko pawn-prerequisite plan was revoked by source inventory/control-sheet review; no such pawn was invented. ADR-0042 settles the shortage reading, so SR-BOARD-012/SR-BONUS-001 are implemented.

The card/token award cases in the physical-pool tests are explicitly synthetic probes of existing handlers. They do not verify or promote new Shadowraiders rewards, missions, medals or component records.

## Clandestine Broadcast Core permission

SR-BOARD-013/T-RULES-032 adds the bilingual verified p3 tile1: three spaces, one large unlimited defense4/3 circle, white ICE2/6, six entrances and no bonus/arrows. Shared typed `controller-core` under-control data names the landing space. Go `reboot_destinations.go` / TS `reboot-destinations.ts` validate descriptors and expose pure detached `RebootDestinations` / `rebootDestinations`. They derive current permission from block control rather than storing another mutable grant. The physical setup Core stays `isCentralCore`.

All three Reboot action routes support an explicit coordinate/space destination, retaining activation, physical costs, multiplicity, retained ownership and phase gates. Go's low-level entry points accept an optional variadic SpaceRef; TS uses an optional SpaceRef. Omitted destinations preserve the original Core behavior. Both action queries enumerate actual legal destinations and free activation; clone/player views preserve them through existing ownership fields.

Seven tests per mirror cover source attributes, shared byte snapshots/options/views/events in `golden/broadcast.json`, pure queries/RNG, control loss, duplicate costs/conservation, all routes, malformed/unauthorized/stale phase decisions, special defense/normal capacity, Search/control and last-marker takeover victory. Isolated strict constructor acceptance proves only this handler, not complete official content. Sandbox destination controls, replay/recovery/undo and editor save/load/export cover the rule. Source protocol remains v12 because existing commands retain their meaning; changed shared content updates the checksum, so incompatible older content traces reject. All source goldens were refreshed; frozen fixture bytes remain unchanged.

## Pink District and native Gynoid phase choices

SR-BOARD-014/SR-PAWN-005 add verified Pink District topology and corrected Gynoid attributes/shared native theft data. Go `controlled_placement.go` / TS `controlled-placement.ts` validate physical pawn/card/home placement, repeat relocation, ownership-sensitive attachment cleanup/refunds and immediate source victory stops. Optional event sinks on block effects/Icebreaker keep old entry points compatible while recording the new ordered operation.

Go `pawn_phase_effects.go` / TS `pawn-phase-effects.ts` validate native descriptors and join the existing queue. A single beginning obligation opens owner-authorized target/skip responses without RNG; acceptance selects exactly one physical hand index, including duplicate/friendly cases. Native source/control/timing and stale/invalid commands reject atomically. Queue snapshots/clones include source/scope/target/optional fields in canonical order; completion performs normal marker cleanup. Inferred hand deltas recognize a transfer receipt without emitting a duplicate draw.

`card-stolen` identities are visible to both transfer parties; unrelated histories mask them unless event-time source hand reveal sets `cardRevealed`. A Trojan removal test proves historical public visibility does not depend on current attachments. `golden/gynoid.json` asserts byte-identical setup, tile/control, pending native and finished snapshots plus options, observer projection and ordered/private histories. Eleven tests per mirror cover geometry/attributes, physical conservation, costs/refunds, query/RNG purity, decline, authority, phase/cleanup, repeat control and victory, malformed data and independent official gates. Ordinary turn handoffs after a pawn takeover prove the next native decision belongs to the new controller rather than its former owner. Gynoid remains provisional under T-RULES-005; no simultaneous order is invented.

Sandbox Pink control and Gynoid theft scenarios consume engine choices, expose native meaning in the inspector and support trace/recovery/replay/undo/reset. Editor matching-pawn effects retain/validate under-control timing through save/load/export. Source protocol/checksum advances to source-v13 / source-v13/native-phase-theft; earlier v12 source traces reject explicitly. All source goldens refresh and the frozen22 files remain unchanged. Loader/foundation assertions now account for the added physical Gynoid card.

T-RULES-036 also moves36 English control-card crop ids into the repeatable core artifact manifest, reconciling their former supplemental entries. Gynoid's shared asset reference now resolves; all201 core assets and228 unique review assets verify independently. Python detector/core-source tests run in CI. This is physical source integration, not promotion of the remaining pawn mechanics.

## Yakuza optional adjacent attack

SR-BOARD-015/T-RULES-037 adds exact EN/ES p4 tile1 data and shared `attack-pawn` under-control scope/optionality/skulls. Go `block_attacks.go` / TS `block-attacks.ts` validate descriptors, source control, target-before-roll timing and authorized choice responses. Both pure action queries expose decline plus literal live adjacent pawns, independent of movement edges/arrows/rotation. No pawn activation/cost or attack modifier is synthesized. Effective defense, ownership/attachment cleanup, single-defender prevention and immediate victory reuse shared operations.

Ten equivalent tests per mirror and `golden/yakuza.json` assert byte snapshots, both decision windows, pure options/views, ordered events, rollback/RNG, friendly/neutral targets, depleted targets, takeover, cleanup/refunds, arrows and malformed/strict loading. Sandbox Search/capture/attack/defender controls consume engine responses and support replay/recovery/undo/reset; editor scope/optional/skull controls retain save/load/export. Source protocol/checksum advances to source-v14 / source-v14/adjacent-block-attack; v13 source traces reject clearly and source goldens refresh. The22 frozen files remain unchanged. This accepts Yakuza's component behavior only; full setup, deck, content and modes remain open.

## Corporate Scandal whole-hand thresholds and card timing

SR-BOARD-016/T-RULES-038 adds verified EN/ES p4 tile2 geometry, own ICE5/6, shielded3, four fragments and shared `discard-hands-above-markers` / `markerThreshold:5`. Go `block_hand_discards.go` / TS `block-hand-discards.ts` validate descriptors and derive physical Cybernet marker allocations, including Idoru's counted card. Successful capture and old-marker return precede the exclusive threshold. Every qualifying remaining hand discards without a choice/RNG; duplicate copies have separate public receipts, including a zero-card qualifying event.

Source card-paid block Icebreaker validates before moving its payment to played cards, before rolling/control effects. Both low-level APIs retain existing signatures/call compatibility; frozen payment behavior remains unchanged. This prevents whole-hand effects from swallowing the activating card. Typed source capture receipts now record control before dependent block effects. Eleven equivalent tests per mirror and golden/corporate-scandal.json cover byte snapshots, pure options/views/RNG, five/six and Idoru counts, takeover, duplicates, empty/multiple players, failed/illegal captures, exact ring/defense and immediate victory. Sandbox/editor replay/recovery/undo/reset/save/load/export expose the effect and threshold.

Source protocol/checksum advances to v15/marker-hand-discard; prior v14 source traces reject clearly, all source goldens refresh and22 frozen files remain unchanged. Component behavior is accepted; complete official corpus, deck/setup and modes remain unaccepted. Continue p4 tile3 Black Clinic after primary-source verification.

## Black Clinic and current hand-space profiles

SR-BOARD-017/T-RULES-039 adds exact Black Clinic geometry, unlimited lower special space, vulnerable1/2, signed hand-minus1, own ICE3/6, four fragments and helmet-to-hand arrow. Shared mandatory `discard-pawn-attachments` / Cybernet scope maps to Go `block_detach.go` and TS `block-detach.ts`. Source-controller choices retain block identity and offer all live Cybernet pawns without invented enemy/range/attachment/decline restrictions. Ordered events, cleanup/refunds and continuous reveal/slot removal preserve control and physical inventories. Spent-card markers leave play with the discard (ADR-0038).

SR-TURN-008/T-RULES-040 implements Go `HandSizeProfileFor` / TS `handSizeProfile`: mode/player base plus current attachment and stopped controlled-pawn space contributions, nonnegative physical maximum, used at recycling. The source occupancy interpretation is documented in the rule module. Public projections and sandbox show detached profiles without exposing hidden hands. Frozen attachment-only semantics/views remain unchanged.

Twelve equivalent tests per mirror and golden/black-clinic.json assert byte snapshots, pending choices, options/views/profiles, ordered receipts and refill. Cases cover authority/stale/illegal commands and RNG, nested cleanup/refunds, neutral/distant/empty/retained targets, Dummy/Trojan, spent metadata/reuse guard, geometry/capacity/defense/arrows/Octagon, hand aggregation/control/leaving/clamp, takeover and immediate victory. Sandbox/editor target/cleanup/hand-limit controls support replay/recovery/undo/reset/save/load/export. Source protocol/checksum is v16/global-pawn-detachment; prior v15 traces reject, all24 source evidence files refresh and22 frozen files remain unchanged. This does not accept any complete official mode.

## Engineering War and native Drone MK-2

SR-BOARD-018/T-RULES-041 and SR-PAWN-006/T-RULES-042 add verified bilingual shared content using existing schema/loaders/domain/handlers in both mirrors. Engineering War has three spaces, only two side entrances, exact excluded title/effect zones, ICE3/6, vulnerable defense1 and five fragments. Its teal inner-circle glyph is artwork under the recorded source reading. Controlled placement deploys the one MK-2 pawn/card into its matching unlimited home, repeats relocation/acquisition, applies ownership-sensitive module cleanup/refunds and stops on immediate victory.

Drone MK-2 has native free5 movement, additional paid movement, one-skull card Delete, Module-only eligibility, exact defense1–3 shielded and ICE2/6. Physical native markers survive takeover/common release and clear at the current controller beginning. Twelve equivalent tests per mirror and golden/engineering-war.json cover byte snapshots/options/views/events, two-entrance rotations, real Search/capture, five-step/occupied/zero/cost limits, public roll then assignment, Module/Servocanon single-free interaction, full turn/controller timing, elimination/reentry, matching pools, rollback/RNG and immediate victory. Single-free tests do not resolve T-RULES-014/021.

Sandbox source controls expose placement rotations, capture, native movement and paid public combat through engine options with replay/recovery/undo/reset; editor save/load/export retains matching target and geometry. Loader/foundation assertions account for the new seventh control card. Source protocol/checksum advances to v17/engineering-mk2; v16 source traces reject clearly, all25 source evidence files refresh, and22 frozen files remain unchanged. Full official content/setup/deck and all mode acceptance stay open.

## Combat Prototypes and native Drone Probe

SR-BOARD-019/T-RULES-043 and SR-PAWN-007/T-RULES-044 add bilingual shared content without new schema fields or engine branches. The block has five spaces, four entrances, exact excluded art zones, ICE4/6 and five fragments; capture uses existing matching controlled placement with ownership-sensitive cleanup, physical card/pawn guards, retained uses and immediate-victory stop. Probe has Drone, Module-only slot, shielded1–2, ICE1/3/6, independent free Search and five-step movement; its decorative skull grants no native Delete.

Thirteen equivalent tests per mirror and golden/drone-probe.json compare snapshots/options/views and ordered events through capture, free reveal, authorized placement and independent movement. They cover hidden-safe pure eligibility, empty hands/piles/sealed edges, invalid costs/responders/interleaving and RNG rollback, separate native/card sources, takeover/reset, one Module free Delete without a paid badge, common/reserve elimination and victory. Experimental Sprawl shortfall and EMP sacrifice handoffs retain committed Search without promoting T-RULES-007/025/029. T-RULES-014/021 remain separate.

The sandbox/editor expose the existing engine-owned options, four entrance rotations, cost-free Search and independent movement with replay/recovery/undo/reset and source-target save/load. Source protocol/checksum advances to v18/probe-free-search; prior v17 checksums reject clearly. All26 current source evidence files refresh;22 frozen fixture files remain unchanged. Full official deck/content/setup and every complete mode remain open.

## Military Development / Turret and controller-owned off-turn abilities

SR-BOARD-020/T-RULES-045, SR-PAWN-008/T-RULES-046 and SR-TURN-009/ADR-0025 execute in both mirrors. Shared schema pawn abilityTurn maps to Pawn.AbilityTurn; permittedAbilityTurn/PermittedAbilityTurn implements typed ability timing without active-turn mutation. Controller-aware rollDelete/RollDelete retains default callers; assignDelete/AssignDelete uses pending attack ownership. availableActions/AvailableActions and playerView/PlayerView include permitted private controller options and authorized assignments. Present invalid permissions/played owners reject.

playedCardOwners/PlayedCardOwners parallels physical playedCards by index; consumeCard allocates source payers in all permitted phases, recycle removes only that controller's physical entries, and clone/snapshot/player views preserve detached metadata. Other turn, control change or pawn elimination does not transfer/discard the paid card. Search/four-card Reboot remain immediate discard. Existing programmatic unallocated fixtures use the active-player fallback; frozen behavior is unchanged. Thirteen equivalent tests per mirror and golden/drone-turret.json cover byte snapshots/options/views/ordered events, native paid Delete/Module free use, all idle phases, hidden hands, real Search/capture, duplicate costs/own recycling, invalid authority/RNG, pending windows, Dummy, takeover/elimination, no movement and final victory. Separate Shadowraiders joint-threat and T-RULES-014/021 gaps remain live.

Military Development has five spaces, four entrances (E1/E2/E3/E5) and excluded h2/h6 (layout corrected by T-RULES-072), exact ICE5/6 at V5, five corners and hand+1. Turret corrects the provisional free-Delete/ICE/defense pilot to exact bilingual data. Sandbox private handoff, controller-owned public assignment and face-up owner labels integrate existing options with replay/recovery/Undo/reset; editor target persistence and geometry checks pass. Trace import disables stale decision controls until its new view loads. Repeated-payment Search fixtures now explicitly order a known harmless second tile instead of depending on a changing shuffled corpus.

Source protocol/checksum advances to v19/any-turn-abilities; v18 source checksums reject clearly, all27 current source evidence files refresh and22 frozen files are unchanged. Current loaders account for nine control-card definitions. Complete official setup/deck/content and every mode remain unaccepted.

## Arms Industry funded physical block-counter slice

SR-BOARD-021/SR-BONUS-002/T-RULES-047 add the same shared effect identifiers and public PlacedBlock bonusCounter/BonusCounter model in both mirrors. validateBlockBonus/ValidateBlockBonus requires the exact placement1/control-collection pair; placeBlockBonus/PlaceBlockBonus allocates one reserve piece when the reserve holds one (ADR-0042), collectBlockBonus/CollectBlockBonus transfers the held piece once without requiring reserve, and a first-recipient receipt prevents repeated capture awards.

Search funding sums new icon and block allocations before any commit. BonusCounterPool onBoard counts both physical board locations. Clone/snapshot/player views preserve detached counter state. Successful source Icebreaker now records control and eligible icon collection explicitly before under-control effects, rather than reporting an earlier icon transfer after a later block transfer through delta synthesis. Frozen semantics stay unchanged.

Eleven equivalent tests per mirror and golden/arms-industry.json compare snapshots/options/views and ordered events through actual Search/placement/movement/capture at empty reserve. They cover exact geometry/capacity/Black ICE/hand space, no allocation on reveal, combined shortage and pending-window rollback, pure/detached previews, duplicate placement/takeover, failed Black ICE, Dummy, missing/corrupt allocations, physical card conservation and final-marker victory. Sandbox counter badge/inspector, board-wide supply label, replay/recovery/Undo/reset and editor paired effects execute. The data remains provisional: funded implementation is not full component/mode acceptance.

Source protocol/checksum advances to v20/block-bonus-counters, older source traces reject clearly and28 source evidence generators refresh;22 frozen fixture files remain unchanged. No temporary mirror gap is introduced. Full official corpus/setup, unresolved interpretations and every ordinary full mode remain open.

## Cleaner B controlled placement

SR-BOARD-022/SR-PAWN-009/T-RULES-048 add the bilingual Cleaner (B) block, pawn and control card on the existing place-controlled-pawn, defense, hand-size and space-arrow contracts. No engine branch or schema symbol is added. Both mirrors load the same non-provisional records: five spaces, all-open edges, high ICE 6, one V3 fragment, hand−1, unshielded defense faces 1 and 2, one hand-to-circuit arrow, and one classless pawn with card-activated movement, one-skull card Delete and Add-on/Weapon/Armor slots.

Eight equivalent tests per mirror and golden/cleaner-b.json compare snapshots, options, views and ordered events through Search, placement, capture, hand limit, defense override, arrow rejection, attachment refund and same-controller retention, missing-piece rollback and last-marker victory. Sandbox replay, Undo and reset, and editor save/load of the target and arrow, use the same options. Source protocol/checksum advances to v21/cleaner-b-placement. Older source traces reject. Current source evidence refreshes because the added block changes the pile shuffle. The 22 frozen fixture files stay unchanged. The next printed tile is Cleaner A. No official mode is accepted.

## Effect-op registry, block surface (T-DATA-004)

ADR-0027 replaces the typed block-effect switch in both mirrors with an op registry. The 14 bound block kinds each moved verbatim into one op file per mirror (`op_<snake_id>.go` / `op-<id>.ts`), and the dispatcher now resolves `boundOp("block", kind)`. Reserved kinds (`all-players`, `custom`, `gain-control-card`, `modify-ice`) and string-form ids stay inert. The internal dispatcher gains the triggering slot; `ApplyBlockEffect`, `ApplyBlockEffectForTrigger` and their TS twins keep their signatures. TS `placePawnEffect` becomes exported for `op-place-pawn.ts`. The skull helper (`skullsFromBlockEffect` / `skullsFromEffect`) moves into the area-attack op file in each mirror. Card effects still use the legacy switch until T-DATA-005.

`spec/engine/ops.json` catalogs the block surface, 14 ops and 18 bindings, checked by `tools/ops-lib.ts` from validate-spec. New tests per mirror: registry/catalog parity (including a directory listing that rejects stray or unregistered `op_*.go` / `op-*.ts` files), index rejection, and a shared 79-row dispatch characterization table (block kinds on both slots and direct calls, string form, card kinds with and without a coordinate and an empty player) plus reserved-kind inertness. Go adds four tests and TS five (TS also checks frozen definitions). `tools/ops-lib.test.ts` adds six. The characterization tables passed on the pre-move switch and are unchanged by the move.

All feature goldens are byte-identical. The 22 frozen fixture files, the validation manifest and `rulesVersion` `source-v21` are unchanged, because no trace changes. Temporary mirror gaps, copied verbatim and recorded in the catalog:
- T-DATA-008: constructor validator order differs between mirrors (pre-existing). Closed by the T-DATA-008 wave below.
- T-DATA-015 and T-DATA-016 are closed by the mirror-alignment wave below.

## Effect-op registry, card surface (T-DATA-005)

The card-effect switch (`applyCardEffect`) moved onto the op registry in both mirrors; it now resolves `boundOp("card", kind)` and passes the card id and trigger into the op context. Card `place-pawn` is a second binding of the existing `place-pawn` op, whose resolver already returned nothing without a coordinate or a known actor. Card `gain-bonus` moved verbatim into a new op file per mirror (`op_gain_bonus.go` / `op-gain-bonus.ts`), together with its amount helper `amountFromCardEffect`. Virus `gain-target-control` stays resolved by the attachment path (`attach.go` / `attach.ts`) as a `delegated` binding, listed in Go `delegatedOpKinds` and TS `DELEGATED_OP_KINDS` and checked against the catalog. The seven reserved card kinds (`all-players`, `area-attack`, `custom`, `draw-cards`, `gain-control-card`, `modify-ice`, `sacrifice-pawn`) stay inert until T-DATA-009. `ApplyCardEffectsForTrigger` / `applyCardEffectsForTrigger` keep their signatures.

`spec/engine/ops.json` gains the card surface, op `gain-bonus` and 10 card bindings (15 ops, 28 bindings). `tools/ops-lib.ts` now also checks the surface default trigger and every `spec/data` card effect: it must sit on a bound trigger (absent means `on-play`) and either be delegated or match its op's `params` and `data` list. Card binding kinds already had to equal the `genericCardEffect` enum plus the `cardEffect` `gain-target-control` const. The registry parity tests in both mirrors now cover the card surface and the delegated kinds, and they reject a delegated kind that is also bound to an op. `tools/ops-lib.test.ts` adds two tests. The shared 79-row characterization table, including its card rows with and without a coordinate and with an empty player, is unchanged and passes in both mirrors.

All feature goldens are byte-identical, including `golden/prevention.snap` and `prevention.events.json` (card `place-pawn` on Icebreak) and `malware-control-movement.json` (delegated Virus). The 22 frozen fixture files, the validation manifest and `rulesVersion` `source-v21` are unchanged. The temporary gaps T-DATA-008, T-DATA-015 and T-DATA-016 are unchanged.

## Effect-op registry, search eligibility and bonus demand (T-DATA-006)

The Search placement whitelist (`SupportsSearchBlockEffect` / `supportsSearchBlockEffect`) no longer names kinds. It resolves the placement effect's bound block op and asks its `Eligible` / `eligible` hook. No effect is still eligible; string-form ids, reserved kinds and ops without a hook are not. The old expression was an OR of side-effect-free clauses, one per kind, so each clause moved verbatim into its op file per mirror: `place-block-bonus`, `gain-bonus-all-players`, `sacrifice-per-player`, `discard-per-controlled-pawn`, `area-attack` and `place-neutral-pawn` (whose clause counts the block's matching pawn spaces). Each mirror keeps its own absent-versus-zero predicates (T-DATA-016). The NewGame guard message ("unsupported block placement effects in official content") and `ResolveSearchPlacement`'s "unsupported drawn block placement effect" are unchanged.

`BonusPlacementError` / `bonusPlacementError` keep both validator calls in the same order. Only the placement's own award moved: it is now the bound op's `Demand` / `demand` hook (`place-block-bonus` 1, `gain-bonus-all-players` players × amount), which is the same sum as before. The `roll` and `bonus-awarded` events stay at the Search trigger site as catalog `callerEvents`.

`spec/engine/ops.json` declares these hooks (`eligibility.search` text and `demand: true`); the parity tests already compare hook presence with the catalog. Nine ops now carry 25 shared vectors: 25 search and 6 demand expectations. `TestOpCatalogVectors` and "op catalog vectors hold in TS" decode each vector as content loads (binding kind added, effect in its slot, optional pawn spaces) and run it through the real whitelist and the bound op's demand. `tools/ops-lib.ts` lints vectors:
- no `0`, `false` or `""` in a vector effect, because Go reads them as absent;
- effect fields must be block effect fields, and no `kind`;
- spaces must use valid block-space fields;
- search and demand expectations use the block `inCybernet` slot only;
- a search-eligible vector must match the op `params`, and a non-zero demand needs a demand hook;
- a demand needs a player count, and names are unique per op.

Go and TS each add one test; `tools/ops-lib.test.ts` adds one. All feature goldens are byte-identical, including search-choice, copyleft, emp, sprawl, toyeku and arms-industry. The 22 frozen fixture files, the validation manifest and `rulesVersion` `source-v21` are unchanged. The temporary gaps T-DATA-008, T-DATA-015 and T-DATA-016 are unchanged.

## Effect-op registry, constructor validators (T-DATA-007)

`NewGame` / `newGame` no longer call the twelve whole-block content validators one by one. Each mirror lists them in an ordered table (`blockContentValidators` in `block_validation.go`, `BLOCK_CONTENT_VALIDATORS` in `block-validation.ts`), and `validateBlockContent(block, gd, strict)` runs every entry for every block, whatever kinds it uses, returning (Go) or throwing (TS) the first error. Each list keeps its mirror's current order, so this is a pure move: the Go order starts with controlled placement and the TS order with defense spaces, as before (T-DATA-008 aligns them). `strict` is still official construction (neither `AllowProvisional` nor a provisional mode), and the frozen fixture still skips the loop. Cross-kind field policing and the place/collect pair rule are untouched, because no validator is selected by kind. An entry names the catalog ops whose `validator` it is; the four space-level validators (hand size, space effects, space arrows, defense spaces) own none.

New tests per mirror: `TestBlockContentValidatorsCoverCatalog` / "block content validators cover the catalog" require every catalog op with a `validator` to be owned by exactly one list entry with that mirror's name, and every owned op to name that entry. The shared vector tests now also run `validate` (non-strict) and `validateStrict` expectations through `validateBlockContent` against the canonical `speedrunners` data. Each expectation is `"ok"` or a substring of the first error. The runner also requires a rejected vector to fail exactly one validator, so the expectation is independent of either mirror's order. The catalog now has 39 vectors on 14 ops: 25 search, 6 demand, 27 validate and 10 validateStrict expectations, covering every validator-owning op plus cross-kind policing (an `area-attack` with `optional`). `tools/ops-lib.ts` now rejects a vector with no expectation, a validate expectation on a non-block vector, and an op `validator` missing from either mirror's list file.

Go and TS each add one test; `tools/ops-lib.test.ts` adds one. Every constructor-rejection test in both suites passes unchanged. All feature goldens are byte-identical. The 22 frozen fixture files, the validation manifest and `rulesVersion` `source-v21` are unchanged. The temporary gaps T-DATA-008, T-DATA-015 and T-DATA-016 are unchanged.

## Effect-op registry, constructor precedence (T-DATA-008)

The mirrors now reject content that breaks several constructor checks with the same first error. Before this wave, three orders differed, and only TS changes:
- **Block validators.** `BLOCK_CONTENT_VALIDATORS` now runs in the Go order, which `spec/engine/ops.json` records as `blockValidatorOrder` (twelve `{go, ts}` name pairs): controlled placement, marker hand discard, block detach, hand-size spaces, block attack, controller core, block bonus, global bonus, block sacrifices, space effects, space arrows, defense spaces. TS used to start with defense spaces and space arrows.
- **Card loop.** TS now checks an unsupported elimination-prevention handler before the card's phase effects, as Go does.
- **Mode checks.** TS now checks provisional content in official construction after the player-count checks (range, then allowed counts), as Go does.

Before reordering, both suites were run with temporary instrumentation that logged every constructor call reaching a check while more than one check in that group failed. Both suites showed the same four existing cases, all bare "rejects" assertions:
- Arms Industry: block attack plus block bonus.
- Corporate Scandal: marker hand discard plus controller core.
- Black Clinic `optional`: block detach plus block attack.
- Black Clinic `hand-dice`: hand-size spaces plus defense spaces.

The first two keep their first error in both orders. In the two Black Clinic mutations of `TestBlackClinicMalformedDescriptorsHandSpacesAndIsolatedStrictAcceptance` and its TS twin, the TS first error now matches Go's. Both mirrors' tests assert only that construction fails, so no test expectation changed. No existing test reached a double card or mode/provisional violation.

New tests:
- `TestBlockContentValidatorsFollowCatalogOrder` / "block content validators follow the catalog order" require each list to equal `blockValidatorOrder`.
- `TestConstructorPrecedenceMultiViolation` / "constructor precedence: multi-violation content reports the same first error" (`constructor_precedence_test.go` / `constructor-precedence.test.ts`) build three doubly invalid fixtures and first prove that each violation fires on its own (the card and mode fixtures restore or relax the other violation for each solo case). The block fixture is a shared JSON literal that breaks controlled placement and defense spaces. The card fixture is Dummy with an unknown prevention handler and an unsupported phase trigger. The third is official content with a provisional record and one player. Each expects the exact Go-order message.

`tools/ops-lib.ts` now requires `blockValidatorOrder`. It checks that the entries are unique, that each Go name is paired with the same TS name starting lower-case (so the two columns cannot drift apart), that each one is listed in both mirrors' list files, and that every op `validator` is one of its entries; it no longer checks op validators against the files directly. Go adds two tests and TS two. `tools/ops-lib.test.ts` adds one.

All feature goldens are byte-identical. The 22 frozen fixture files, the validation manifest and `rulesVersion` `source-v21` are unchanged: only the first error for multiply invalid content changes, and no accepted trace changes. Temporary gap T-DATA-008 is closed; T-DATA-015 and T-DATA-016 are unchanged. The audit also found T-DATA-025, a message-only gap: when a player count is in range but missing from `allowedPlayerCounts`, Go reports `mode %q does not support player count %d` and TS reports `mode "<id>" supports player counts <list>, got <n>`. Both mirrors reject at the same point.

## Effect-op registry, fail closed (T-DATA-009)

Both mirrors now reject effect kinds they cannot execute instead of skipping them:
- **Construction.** `validateDeclaredOps(gd)` runs in `NewGame` / `newGame` right after the pawn validators, outside the frozen `provisional-v1` fixture and in every mode, including `AllowProvisional` / `allowProvisional`. A block slot is rejected with `legacy block effect id "<id>" on <block> is supported only by the provisional-v1 fixture` when it holds a string-form id, and with `unsupported block effect "<kind>" on <slot>` when its kind has no bound op (reserved or unknown) or its binding does not list that slot. A card effect is rejected with `unsupported card effect "<kind>"` unless its kind is bound or delegated, so Virus `gain-target-control` is still accepted. Card triggers are not checked here; Gentleman Loser's on-attach placement stays governed by `SupportsAttachmentTiming` / `supportsAttachmentTiming`.
- **Dispatch.** `applyTypedBlockEffect` returns (Go) or throws (TS) `unsupported block effect "<kind>"` for a kind with no bound op. `applyCardEffect` skips a delegated kind and returns or throws `unsupported card effect "<kind>"` for any other unbound kind. A string-form id (Go `Kind == ""`, TS a string or a kind-less object) stays a silent no-op at dispatch, because the frozen corpus needs it.

This closes the silent `underControl` no-op of the reserved block kinds (`all-players`, `custom`, `gain-control-card`, `modify-ice`) and the inert reserved card kinds. The schema enums are not shrunk: reserved kinds stay authorable in the editor, but the `/play/` sandbox `newGame` now rejects them and string-form ids. Blocked ops (`return-control-marker`) stay constructible and still fail at resolution. Every bound kind used by canonical content already sits on a slot its constructor validator accepts, so construction rejects nothing new for bound kinds; the Search `custom` tests still pass because the official-mode whitelist error comes first. `spec/engine/ops.json` reserved-binding notes now say the kind is rejected, and `tools/ops-lib.ts` also rejects a string-form block effect in `spec/data`.

Tests: the shared characterization table flips its 26 reserved rows (12 block, 14 card) from inert to the dispatch error; the delegated and string-form rows stay inert. `TestReservedOpKindsStayInert` / "reserved effect kinds stay inert" became `TestReservedOpKindsFailClosed` / "reserved effect kinds fail closed": for every reserved catalog binding and trigger, dispatch fails without changing the snapshot and `NewGame` with `AllowProvisional` rejects content declaring the kind. New `TestValidateDeclaredOps` / "validateDeclaredOps fails closed" cover canonical content, string-form ids, unknown kinds, a bound kind outside and inside its binding triggers, the delegated card kind, and the fixture skip. Go and TS each add one test; `tools/ops-lib.test.ts` adds one assertion. The `/play/` browser suite (`bun run test:play`) passes.

No `rulesVersion` bump: `source-v21` stays, because no accepted trace changes. Only content that the engine previously skipped silently is now rejected, and no canonical record, golden or frozen fixture uses such content. All feature goldens are byte-identical. The 22 frozen fixture files and the validation manifest are unchanged. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, agent tooling and Phase-5 inventory (T-DATA-010)

No engine behaviour changed. This slice adds the inventory and tooling that later ports use:
- **Catalog.** `spec/engine/ops.json` gains the seven Phase-5 surfaces with `dispatch: "legacy"` and a `legacyOwner` dispatcher per mirror: `card-attach`, `attach-phase`, `pawn-phase`, `space-effect`, `space-modifier`, `elimination-prevention` and `control-marker`. Their 15 kinds are `legacy` bindings. Each names its planned port op: `discard-phase-source`, `discard-hand`, `discard-or-sacrifice`, `sacrifice-and-draw`, `discard-cards`, `discard-and-relocate`, `steal-random-card`, `space-discard-attachment`, `space-defense`, `space-hand-size`, `space-attack-bonus`, `space-ice-bonus`, `prevent-by-discarding-self`, `place-on-control-card` and `gain-target-control`. Each planned op records its `port` (surface, kinds, legacy files, order), the rule it implements, the `spec/data` records that use it, and the existing tests and goldens that pin the legacy behaviour. Card `gain-target-control` stays `delegated` on the card surface until T-DATA-023.
- **Catalog lint (`tools/ops-lib.ts`).** A reserved or legacy binding may name only a planned op; a delegated binding names none. A legacy surface needs a `legacyOwner`, and nothing on it may dispatch to an op (`surface-hook:<surface>`). A planned op names no handlers, and its `port` must cover exactly the bindings that name it, with existing legacy files and a unique order. Every `spec/data` effect on a Phase-5 surface must be bound (on its authored trigger) and match its planned op's `params` and `data` list. A registered op whose handler or test evidence contains `TODO(scaffold)` is rejected, and so is an implemented op with no golden and no test evidence in one of the mirrors.
- **Queue and scaffold.** The `implement-op` producer (`tools/task-lib.ts`) emits one item per planned op, blocked by planned `dependsOn` ops, by `surface-hook:<surface>` while its surface is legacy, and by cited gates. All 15 items are currently blocked by their surface hook. `bun tools/scaffold.ts op <id>` writes a stub handler and test per mirror. It inserts the sorted `ops-index.ts` lines and flips the catalog entry to `implemented`, with its bindings set to `op`. `DOCS/work-queue.md#implement-op` describes the workflow.
- **Mirrors.** Both mirrors gain the one-op vector runner the scaffolded tests call (Go `runOpVectors(t, id)` over `runCatalogOpVectors`; TS `runOpVectors(id)` over `opVectorProblems`), pinned by `TestRunOpVectorsRunsOneOp` and "runOpVectors runs one op's vectors". Both also gain `TestOpRegistrySurfacesMatchCatalogDispatch` and "registry surfaces match the catalog dispatch", which require the test registry-surface set to equal the catalog surfaces with `dispatch: "registry"`, so a surface hook must flip both together. Go and TS each add two tests.
- **Editor.** The block and action-card editors read their effect-kind lists (block, card, attach-phase and space-modifier kinds) from the catalog bindings: `EFFECT_KINDS` in `tools/block-editor/model.ts`, served at `GET /api/effect-kinds`. They no longer keep hand-written copies; the `*Kind` type unions stay. `tools/validate-blocks.ts` has no whole-kind list, so it is unchanged.

All feature goldens, the 22 frozen fixture files and the validation manifest are byte-identical; `rulesVersion` stays `source-v21`. `tasks/queue.json` is regenerated with the 15 new items. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, vocabulary node and `sequence` (T-DATA-011)

A block slot or a card effect may now be written as an effect vocabulary node, `{op, trigger?, when?, target?, params?, text?}`, instead of a legacy `{kind, ...}` descriptor (ADR-0027 addendum):
- **Schema.** `spec/schema/effect.schema.json` holds the canonical `vocab-*` definitions (`vocab-node` is a `vocab-op` or a `vocab-use`). `block.schema.json` and `action-card.schema.json` copy them byte-identically and add `{"$ref": "#/$defs/vocab-node"}` to their effect `oneOf`. The `oneOf` stays exclusive: the legacy branch requires `kind`, `vocab-op` requires `op` and forbids `kind`, and `vocab-use` requires `use` and forbids `op`. The catalog schema gains the `sequence` resolution value. The validation manifest is regenerated for the two embedding schemas' new hashes.
- **Decode.** Go `BlockEffect` / `CardEffect` `UnmarshalJSON` strictly decode an object with an `op` key into `EffectNode` (unknown keys, nulls and wrong types are errors with fixed messages), and fail on a `use` key with `unexpanded behaviour reference` (behaviours are expanded by the loaders from T-DATA-012). `MarshalJSON` writes a node back unchanged. The TS loader keeps raw JSON; `loadGameData` runs `checkEffectEntry` over every block slot and card effect, which applies the same rules and messages.
- **Ops.** `OpDef` gains `Class` / `class`, `Suspends` / `suspends` and `NodeParams` / `nodeParams`, set in every op file and compared with the catalog in both directions. The op index accepts a composer with node params and no binding, and rejects an unknown class or suspension, a bound composer and a primitive with node params. The new composer `sequence` (`op_sequence.go` / `op-sequence.ts`, `nodeParams: ["steps"]`) resolves its steps in order on the same context, stops at the first error (the action rollback restores state) and returns `{kind: "sequence", steps}` listing the non-nil step resolutions.
- **Dispatch.** `applyTypedBlockEffect` and `applyCardEffect` route a node through `resolveEffectNode`. `nodeEffect` turns a primitive node into the legacy descriptor of its op's binding on that surface, copying only the params present, so no op resolver changed; a composer receives the node. Params must be descriptor fields of the right type and never 0, false or "" (T-DATA-016). `ResolveSearchPlacement` emits its caller events (`roll`, `bonus-awarded`) per `effectLeaves(result)`; a single resolution is its own leaf, so existing events are unchanged. Nodes have no bound kind, so they are not Search-eligible and add no placement bonus demand.
- **Construction.** `validateDeclaredOps` checks node slots and card nodes with `validateEffectNode`: the op must be registered; `when` (no predicate yet) and node `target` selectors are rejected; a block slot node and a composer step carry no trigger; composer steps must have `suspends: "never"` (no continuation stack yet, T-DATA-024); a primitive must be bound on the surface and, on a block slot, on that slot; and a primitive owned by a whole-block constructor validator is rejected, because those validators read the legacy slot descriptor (so they cannot police a node, including the official-content policies they enforce) and the ops they own re-read that descriptor when they resolve. Phase-4 node leaves are therefore `area-attack`, `place-pawn`, `place-neutral-pawn`, `gain-bonus` (card) and the blocked `return-control-marker` (constructible, fails at resolution), plus `discard-per-controlled-pawn` outside composers.
- **Catalog lint.** `tools/ops-lib.ts` checks the `vocab-*` copies and references (`vocabularyErrors`), keeps `effect.schema.json` in the schema-lib subset, requires a composer to declare array `nodeParams` and no binding, and checks every `spec/data` node with the rules above plus catalog-only facts: the op is implemented or blocked, its `params` schema, its `data` list, descriptor-field params and catalogued predicates (`nodeErrors`).

Tests: new `TestOpSequence*` / "op sequence: ..." in both mirrors (catalog vectors, shared golden, step order, an all-nil sequence, construction rejections, direct dispatch), `TestEffectLeavesFlattensSequences` / "effect leaves flatten nested sequences", Go `TestDecodeEffectNodeRejectsMalformedNodes` and `TestEffectNodeSlotsRoundTripAndRejectBehaviourReferences` with TS twins in `test/effect-node.test.ts`, and `TestTypedDecodeDropsNothing` / "typed decode drops nothing" over every canonical block and card plus node-bearing records. The op parity and index tests cover class, suspension and node params. `tools/ops-lib.test.ts` adds three tests and `tools/scaffold.test.ts` checks that the op stubs register their class and suspension. The new synthetic golden `golden/op-sequence.json` (written by TS, compared by Go) places a node block next to the Central Core and resolves a block and a card `sequence`.

Review hardening, same in both mirrors:
- **Per-op params.** `OpDef.Params` / `params` lists the catalog params property names other than `trigger`, and `nodeEffect` rejects any other node param (`effect node op "<op>" takes no param "<name>"`). A node can no longer carry a descriptor field its op does not take (for example `scope`, `optional`, `markerThreshold` or `minimumControlledPawns` on `area-attack`), which a legacy slot's whole-block validators would reject. A mirrored test ties `nodeParamFields` / `NODE_PARAM_FIELDS` to the legacy descriptor schemas and to each registered primitive's catalog param types. The op scaffold emits `Params` from the catalog.
- **Integers.** An integer node param is any integral JSON number, so Go accepts `1.0` and `1e0` as TS and the schema do. The message reads "must be an integer".
- **Decoders.** Both node decoders report the first defect in one fixed order: unknown top-level keys, unknown `when` keys, wrong or null top-level fields, wrong or null `when` fields (each sorted), then an empty op, trigger, target or `when.test`. An empty `trigger` or `target` is rejected, because Go cannot tell `""` from absent (T-DATA-016). The TS engine also treats an empty node trigger or target built in code as absent, and its card-trigger filter defaults an empty trigger to `on-play`, as Go does.
- **Catalog lint.** `nodeErrors` shape-checks every node, composer steps included, against `vocab-op` in `effect.schema.json` before the semantic checks. Content with a malformed step no longer passes validate-spec and then fails in both engines.
- **Area attack targets.** Go `DeleteAreaResult.Targets` now starts as an empty slice, so an area attack with no pawn on the block marshals `"targets":[]` as TS does (it was `null`). No existing golden had an empty-target attack.

No canonical record authors a node, so every existing feature golden and the 22 frozen fixture files are byte-identical; `rulesVersion` stays `source-v21`. `tasks/queue.json` is regenerated (catalog hash). The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, behaviours library (T-DATA-012)

Content may now reference a named reusable effect, `{"use": id, "with": {...}, "trigger"?, "text"?}`, in a block slot or a card effect. Both loaders expand it before typed decode, so the engines never see one:
- **Library.** `spec/data/shared/behaviours.json` (schema `spec/schema/behaviour.schema.json`, bound by validate-spec with `collectionSchema("behaviours", ...)`) holds `sacrifice-per-player` (provisional, like Electromagnetic Pulse) and `controlled-pawn-arrives`. Each behaviour has an id, a summary, its `surfaces` (`block`, `card`), a `with` schema, the `effect` template (a legacy descriptor or a vocabulary node) with `{"$with": name}` placeholders, documented `examples` and optional `rules`. Both files are in both manifest entries; the manifest is regenerated.
- **Expansion.** `loadBehaviours` reads `<specDataDir>/shared/behaviours.json` strictly (missing file: empty library). `expandBehaviourRefs` walks `blocks[i].effects.inCybernet`, `blocks[i].effects.underControl` and `cards[i].effects[j]` in that order. For each reference the checks run in one fixed order, with the same messages in both mirrors (keys and ids are interpolated verbatim, Go `"%s"` rather than `%q`; keys sort by Unicode code point, Go's byte order, which TS reproduces with a code-point comparator instead of the UTF-16 default): only `use`/`with`/`trigger`/`text` keys (`behaviour reference at <path> has unknown key "<key>"`, sorted); `use` names an id; the id is known (`unknown behaviour "<id>" at <path>`); the behaviour applies to the site's surface; `with` is an object; every `with.required` key is present; no undeclared `with` key (sorted); `trigger` only on card sites and non-empty; `text` a string. Substitution is whole-value only and visits keys sorted; an absent optional value drops its property and is an error inside an array. A `use` anywhere in the expanded body fails as `nested behaviour reference in behaviour "<id>" at <path>`. The reference's `trigger` and `text` then override the body's. Load errors read `expand <file>: <message>`. Go keeps a fast path: a file holding neither the text `"use"` nor a `\u` escape (which could spell the key) decodes directly as before; otherwise it decodes into a `UseNumber` tree, expands, re-marshals and decodes the typed struct, so numbers keep their authored form. Both Go paths and the strict library decoder reject trailing data after the top-level value, as `JSON.parse` does.
- **Engine checks.** The loaders check only `with.required` and the declared property names; `with` value types are the spec gate's job. The surface check is a loader rule as well (an addition to the plan's minimum, so a block-only behaviour cannot reach a card even outside the spec gate). A reference that still reaches typed decoding (for example inside a composer step, which the loaders do not walk) keeps failing as `unexpanded behaviour reference`.
- **Spec gate (`tools/ops-lib.ts`).** `behaviourErrors` parses the library as the loaders do, keeps each `with` schema in the schema-lib subset as an object schema with `additionalProperties: false` whose required keys are declared, checks that every `{"$with"}` is alone in its object and names a declared property, checks rule ids, and requires every example's `with` to match the schema and to expand, on each declared surface, to its `expands`, which must be a valid effect for that surface. `checkOpsCatalog` expands every `spec/data` use site with the TS expander, checks its `with` against the behaviour's schema, and then checks the expansion exactly like an authored effect (binding, slot, op params, data list, node rules). validate-spec's id loop also covers the library, and it runs the `tools/validate-blocks.ts` source rules on blocks expanded by `expandedSourceBlocks` (the TS expander per slot), so a reference to an invalid placement fails exactly like the equivalent descriptor.
- **T-DATA-026 landed.** The `/play/` trace checksum covers `spec/data/shared/behaviours.json` and every file the mode's packs declare (`source-v26`).

Tests: `TestBehaviourExpansionSharedGolden`, `TestBehaviourExpansionRejectsUnknownNestedAndMissing`, `TestLoadWithoutBehaviourLibraryKeepsFixtureLoading`, `TestLoadExpandsBehaviourReferences` and `TestReadExpandedJSONEscapedKeyAndTrailingData` (`internal/data/behaviours_test.go`) with their twins "behaviour expansion: ..." in `src/data/behaviours.test.ts`. The new golden `golden/behaviours-expansion.json` (written by TS with `UPDATE_GOLDEN=1`, compared by Go) records every canonical example expansion and 21 shared cases (4 expansions, 17 rejections, three of them pinning verbatim quoting of a quote and a control character and code-point key order across the BMP boundary) over a synthetic library stored in the golden, so Go expands exactly the inputs TS expanded. The load test rewrites Electromagnetic Pulse and Cleaner B as references in a temporary validated bundle and requires the loaded blocks to equal the canonical ones. The escaped-key test builds a real backslash-u spelling of the key from bytes (so the file holds no literal `"use"`), and both mirrors also load it, and trailing data, through a temporary validated bundle; removing Go's escape guard fails it. `TestTypedDecodeDropsNothing` and "typed decode drops nothing" now compare against the behaviour-expanded files and also cover every example expansion. `tools/ops-lib.test.ts` adds two tests and updates the composer-step `use` message; `tools/validate-blocks.test.ts` adds the expanded-source test. The `/play/` browser suite (`bun run test:play`) passes.

No canonical record uses a reference, so every existing feature golden and the 22 frozen fixture files are byte-identical; `rulesVersion` stays `source-v21`. Adopting a reference in an existing record is Phase-5 work, accepted only when that record's feature golden stays byte-identical. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, `for-each` and `when` predicates (T-DATA-013)

Effect nodes may now carry a `target` selector and a `when` condition where the engines can execute them (ADR-0027 addendum):
- **Ops.** `OpDef` gains `ActorScoped` / `actorScoped` (true for `place-pawn` and `gain-bonus`, which read the actor only from the context) and `Selectors` / `selectors` (composers only), both compared with the catalog. `Demand` / `demand` now takes an `OpEffect`; card `gain-bonus` declares one (its `amount`, default 1), so its catalog `demand` is now true. The block placement preview still reads demand only for a bound block kind, so no placement changes.
- **`for-each`.** The new composer (`op_for_each.go` / `op-for-each.ts`, `nodeParams: ["steps"]`, selectors `each-controlled-pawn`, `each-player`) resolves its steps once per selected actor in `s.Players` order (`each-controlled-pawn`: once per pawn each player controls, by `ControlledPawnCount` / `controlledPawnCount`), rebinding only the context actor. Each step must be actor-scoped and never suspend (`composerStepError`; this also keeps composers out of a `for-each`). Resolution is atomic: the actors, every step's guard and the summed `Demand` of the steps that will run are read first, `RequireBonusReserve` / `requireBonusReserve` checks the sum, and only then do the steps resolve. The resolution is `{kind: "for-each", steps}`; `effectLeaves` flattens it like a `sequence`.
- **Selectors.** `nodeEffect` accepts a node `target` only when the op declares selectors and then requires one of them (`effect node op "<op>" takes no target selector`, `needs a target selector (<list>)`, `target "<t>" is not one of its selectors (<list>)`).
- **Predicates.** A `when` names a registered predicate: Go `registerPredicate` from `init()` in `predicate_<snake_id>.go`, TS `definePredicate` exported as `predicate` from `predicate-<id>.ts` and listed in `ops-index.ts` `builtinPredicates()`. `checkCondition` rejects an unknown predicate, a param it does not take (sorted) and an invalid value; `resolveEffectNode` (and `for-each` for its steps) skips a node whose guard fails, resolving it to nothing. The first predicate, `actor-controls-pawns` `{minimum}`, holds when the context actor controls at least `minimum` pawns; an empty actor controls none (Go checks the actor explicitly, because neutral pawns have owner `""`).
- **Catalog.** `spec/engine/ops.json` gains the `for-each` op (status implemented, golden `golden/op-for-each.json`), the `actor-controls-pawns` predicate with test evidence in both mirrors, and `selectors` on composers; the catalog schema gains the optional `selectors` property and the `for-each` resolution value. `tools/ops-lib.ts` checks predicates (sorted unique ids, subset params schemas, both registering files, test evidence in both mirrors), rejects selectors on a primitive or unsorted, and checks every `spec/data` node's `target` against its op's selectors, its `when` params against the predicate schema (no 0/false/""), and actor scope under a composer with selectors. The op scaffold emits `ActorScoped` / `actorScoped` when the catalog entry sets it, gofmt-aligned.

Tests: new `TestOpForEach*` / "op for-each: ..." (catalog vectors, shared golden, iteration order, short reserve paid in order (ADR-0042), guards read before resolving, construction rejections, direct dispatch) and `TestPredicateActorControlsPawns` / "predicate actor-controls-pawns: ..." in both mirrors, plus `TestPredicateRegistryMatchesCatalog` / "predicate registry matches spec/engine/ops.json in both directions" and `TestPredicateIndexRejectsIncompleteAndDuplicate` / "predicate index rejects incomplete and duplicate predicates"; Go and TS each add ten tests. The op parity and index tests cover actor scope and selectors; the `sequence` construction cases now read the new target and predicate messages. `tools/ops-lib.test.ts` adds one test; `tools/scaffold.test.ts` checks the `ActorScoped` stubs. The new synthetic golden `golden/op-for-each.json` (written by TS, compared by Go) resolves a block `each-controlled-pawn` `for-each`, a card `each-player` `for-each` with a guarded step plus a guarded top-level node, and a reserve one counter short of the `for-each` demand, which pays the iterations in order (2, 1, 1) and empties the reserve (ADR-0042).

No canonical record authors a node, so every existing feature golden, the 22 frozen fixture files and the validation manifest are byte-identical; `rulesVersion` stays `source-v21`. `tasks/queue.json` is regenerated (catalog hash). The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, `choice` and `optional` (T-DATA-014)

Effect nodes may now ask a player to choose (ADR-0027 addendum):
- **Composers.** `choice` and `optional` (`op_choice.go` / `op-choice.ts`, `op_optional.go` / `op-optional.ts`, `nodeParams: ["options"]`, `suspends: "pending-choice"`, shared logic in `effect_choice.go` / `effect-choice.ts`) open a PendingChoice of the new kind `effect-choice` for the context actor (a block's controller, a card's playing player) and resolve to `{kind: "pending-effect-choice"}`. The options offered are those whose `when` holds and that resolve without error in a dry run on a cloned state with the choice closed (`optionResolves`, events discarded, RNG untouched), so every listed response is a legal move and a `choice`, which has no `skip`, cannot strand its chooser on a response the reducer rejects; with none, the node resolves to nothing. Responses are `option:<index>` and, for `optional` only, `skip` (first); `AvailableActions` / `availableActions` list them, and `applyPendingChoice` / `applyActionWithEvents` route the kind to `ResolveEffectChoice` / `resolveEffectChoice`, then resume phase effects as the block-attack choice does. A chosen option resolves through `resolveEffectNode` in the rebuilt context on the state the opening left; `skip` closes the choice with no effect. Opening fails while another decision is pending (`finish pending resolution before opening an effect choice`).
- **Node address.** The PendingChoice `effectId` is the composer node's address `"<surface>:<recordId>:<trigger>#<json-pointer>"`, the pointer relative to the authored record (`/effects/underControl`, `/effects/<index>`, children `/params/<name>/<index>`). `OpContext.Address` / `address` carries it: the block and card dispatchers set it (card effects are now dispatched with their index) and `sequence`, `for-each` and a chosen option pass each child its own. The response re-resolves the node from GameData (`effectNodeAt`; any malformed or stale address: `effect node address "<a>" does not name an effect node`), so no state field is added: the PendingChoice keeps `blockId` (block) or `cardId` (card) and `reference` (the caller coordinate), and a block source must still be the chooser's block at that coordinate.
- **Construction.** Options must never suspend (`composerStepError`), so neither composer nests in another composer; on a block an effect choice belongs only in the `underControl` slot (`composer "<op>" asks the source block's controller, so it belongs in the underControl slot`, also checked at resolution); a suspending card node must be its trigger's last effect (`effect op "<op>" suspends (pending-choice), so it must be the last effect for trigger "<t>" (no continuation stack yet, T-DATA-024)`, also checked by `ApplyCardEffectsForTrigger` / `applyCardEffectsForTrigger`); and a block whose `underControl` node suspends cannot coexist with any card `on-icebreak` effect (`effectChoiceIcebreakError`: `block <id> underControl: effect op "<op>" suspends (pending-choice), so no card may have an on-icebreak effect (...)`), because a successful Icebreak resolves the block's `underControl` effect before the card's `on-icebreak` effects (`PlayIcebreakBlock` / `playIcebreakBlock`), which would then resolve before the answer or, when themselves an effect choice, reject the Icebreak; T-DATA-024 lifts it. At resolution an effect choice also needs a choosing player and a node address.
- **Catalog.** `spec/engine/ops.json` gains `choice` and `optional` (status implemented, `choice: "effect-choice"`, golden `golden/op-choice.json`); the catalog schema gains the `pending-effect-choice` resolution value. `tools/ops-lib.ts` rejects a composer suspending in batch or a suspending composer without `choice: "effect-choice"` / `resolution: "pending-effect-choice"`, an effect choice node on a block slot other than `underControl`, a suspending card node followed by another effect for its trigger, and a suspending block `underControl` node alongside any card `on-icebreak` effect (across both expansions).

Tests: new `TestOpChoice*` / "op choice: ..." (catalog vectors, shared golden, responses and resolution by node address, only resolvable options offered, construction rejections, direct dispatch), `TestOpOptional*` / "op optional: ..." (catalog vectors, skip or resolve one option) and `TestEffectNodeAddressResolvesFromGameData` / "effect node address: resolves from game data"; Go and TS each add nine tests. `tools/ops-lib.test.ts` adds one test. The new synthetic golden `golden/op-choice.json` (written by TS, compared by Go) opens a block `underControl` `choice` with a guarded option, rejects a decline and the guarded option through the reducer, resolves the first option, then opens a card `optional` twice, declining it once and resolving its `sequence` option once.

No canonical record authors a node, so every existing feature golden, the 22 frozen fixture files and the validation manifest are byte-identical; no snapshot field is added; `rulesVersion` stays `source-v21`. `tasks/queue.json` is regenerated (catalog hash). The `/play/` UI has no effect-choice renderer yet (no content opens one): open follow-up T-DATA-027, a prerequisite of the first record that adopts `choice` or `optional`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged; T-DATA-024 (continuation stack) still bounds composers (since lifted; see the T-DATA-024 section).

## Effect-op registry, attach-phase surface hook (T-DATA-017)

The first Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:attach-phase`, then its six ports in one slice):
- **Hook.** Go `OpSurfaceAttachPhase` / TS `"attach-phase"` joins the op surfaces, and `OpEffect` gains `Phase` / `phase`, the pending effect (descriptor, pawn, card, effect id). `drainPhaseEffects` / `drain` resolves each attached pending effect through `boundOp(attach-phase, kind)` on `phaseOpContext` (source: the attached card; actor: the effect's player; no coordinate). An op whose catalog `suspends` is `pending-choice` leaves the effect pending; any other op retires it. Pawn-sourced effects (`steal-card`) stay on their legacy branch until T-DATA-018.
- **Choices.** `OpDef` gains `Choices` / `choices`, keyed by PendingChoice kind: `OpChoice{Targets, Resolve}` / `{targets?, resolve}`. The op index rejects a second op answering the same kind (`op "<id>" reopens choice "<kind>"`) and a choice without a resolver (`op "<id>" choice "<kind>" needs a kind and a resolver`). `ResolvePhaseChoice` / `resolvePhaseChoice` keeps its staleness check and message, then calls `choiceOp(kind)`. The resolver returns an `OpChoiceOutcome` / outcome (`StoppedPawn` / `stoppedPawn` when a normal-movement relocation ends on a new space). The shell then closes the choice, retires the effect, offers that stop its space effect and resumes. The generic pending-choice branch of `AvailableActions` / `availableActions` reads an op choice's `Targets` / `targets`. The registry routes only `relocate-pawn` today, via `PhaseChoiceTargets` / `phaseChoiceTargets`.
- **Ports.** All six attach-phase kinds are ops, each moved verbatim from its legacy hunk. They landed in the hook slice, so they were moved by hand rather than with `bun tools/scaffold.ts op <id>`: they keep their existing feature tests and goldens as evidence and add no per-op `TestOp<Id>` test or `golden/op-<id>.json` (the same-slice port exception in `MEMORIES/effect-op-registry.md` and `DOCS/work-queue.md#implement-op`):
  - `discard-self` → `discard-phase-source`;
  - `discard-hand`;
  - `sacrifice-and-draw`;
  - `discard-or-sacrifice`, which opens and answers choice `discard-or-sacrifice`;
  - `discard-cards`, which opens and answers choice `discard-cards`;
  - `discard-and-relocate`, which opens and answers `relocate-pawn`.

  The legacy if-chain in the drain and the `switch` in `ResolvePhaseChoice` are deleted with the last port. In their place: an unbound kind fails `unsupported phase effect "<kind>"`, and an open choice no op answers fails `unsupported pending phase choice`. The messages are unchanged. Shared helpers (attachment discard, sacrifice, chosen discard, threat test, relocation targets) stay in `phase_effects.go` / `phase-effects.ts`.
- **Construction.** `ValidatePhaseEffect` / `validatePhaseEffect` keeps every message and its check order. It takes the kind list from the registry (`boundOp`) and decides "takes an amount" and "takes a threat mode" from the bound op's params (the catalog params). This accepts and rejects exactly what the hand-written lists did. The `discard-cards` hand-shortfall precheck in `StartPhaseEffects` / `startPhaseEffects` is unchanged.
- **Catalog.** In `spec/engine/ops.json`:
  - `attach-phase` flips to `dispatch: "registry"` and drops its `legacyOwner`;
  - its six bindings become `op`;
  - the six ops become `implemented`, with handlers, and lose their T-DATA-017 gap note while keeping `port` as provenance;
  - `sacrifice-and-draw` now records `rng: true`, because `draw` reshuffles the discard with the seeded RNG when the deck runs out.

  Vectors stay empty: the catalog vector surfaces are `block` and `card`. `tools/ops-lib.ts` now rejects a registry surface that names a `legacyOwner` or keeps a `legacy` binding. The node-param-field tests in both mirrors now skip surfaces without a node-param table: no vocabulary node is authored on `attach-phase`, and `nodeEffect` rejects an attach-phase op on `block`/`card`. `tasks/queue.json` is regenerated: the six `implement-op` items are gone and nine remain, all blocked by their surface hook.
- **Not routed.** `applyPendingChoice` / `applyActionWithEvents` gains no registry branch ahead of its legacy chain. The attach-phase choice kinds already reach `ResolvePhaseChoice` / `resolvePhaseChoice` as the chain's last branch, and that function now routes through the registry. The first port whose choice kind sits earlier in the chain (pawn-phase `steal-card`, T-DATA-018) adds the registry branch with the surface shell it needs.

Tests:
- New in Go: `TestOpChoicesMatchCatalog` and `TestPhaseEffectsDispatchThroughAttachPhaseOps`.
- New in TS, under the same intent: "op choices match the catalog choice" and "phase effects: attach-phase effects and choices dispatch through the op registry".
- The op-index tests in both mirrors gain the choice-kind rejections.
- `tools/ops-lib.test.ts` adds one test.
- The pinned evidence passes unchanged: `TestPhaseSelectiveDisclosureCleanup`, `TestPhaseRootkitDiscardTiming`, `phase_card_effects_test.go`, the malware relocation tests and their TS twins.

Every golden is byte-identical, including `phase-choice.snap`/`.events.json`, `phase-sacrifice.events.json`, `phase-relocation.snap`/`.events.json`, `phase-combat.snap`/`.events.json`, `movement-choice.json` and `malware-control-movement.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, pawn-phase surface hook (T-DATA-018)

The second Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:pawn-phase` and its one port, in one slice):
- **Hook.** Go `OpSurfacePawnPhase` / TS `"pawn-phase"` joins the op surfaces. `drainPhaseEffects` / `drain` picks the surface from the pending effect (`phaseOpSurface`: `source: "pawn"` is pawn-phase, anything else attach-phase) and resolves it through `boundOp(surface, kind)`. On pawn-phase, `phaseOpContext` uses the source pawn as the source id; the actor is still the effect's player and there is no coordinate. `OpEffect.Phase` / `phase` carries the pending native effect. The hand-written `steal-card` branch in the drain is deleted. The availability check (`PawnPhaseSourceAvailable` / `pawnPhaseSourceAvailable`) still runs first and is unchanged.
- **Choice routing.** `applyPendingChoice` / `applyActionWithEvents` now asks the registry first. When `choiceOp(kind)` answers the open choice, `resolveOpChoice` sends it to the shell of the op's surface, ahead of the legacy chain:
  - a pawn-phase op goes to `ResolvePawnTheft` / `resolvePawnTheft`, then the phase resumes, as the deleted `steal-card` branch did;
  - an attach-phase op goes to `ResolvePhaseChoice` / `resolvePhaseChoice`, as before.

  The attach-phase kinds reached that function as the chain's last branch before; the registry branch only moves that test earlier, so no kind changes route. `ResolvePhaseChoice` / `resolvePhaseChoice` now rejects a choice answered by an op on another surface with its existing `unsupported pending phase choice` message, so a direct call can no longer run the pawn-phase op.
- **Responses.** `OpChoice` gains `Responses` / `responses?`: the legal responses to the open choice. When an op choice declares them, `AvailableActions` / `availableActions` offers the choice with exactly those responses; this replaces the hand-written `steal-card` branch at the same point. The TS op wraps `pawnTheftResponses` in an arrow, so the op module reads no imported value at its top level (lazy registration).
- **Port.** `steal-random-card` is an op (`op_steal_random_card.go` / `op-steal-random-card.ts`), moved verbatim. Its `Resolve` opens choice `steal-card` through the shared `openPhaseChoice`, which builds the same PendingChoice the drain built. Its `steal-card` choice holds the old `ResolvePawnTheft` body: the response field guard, the current-response check and the seeded-random transfer with its `card-stolen` event. `ResolvePawnTheft` / `resolvePawnTheft` stays as the pawn-phase shell. It keeps its staleness message and now requires the op bound to the effect's kind to be the op answering the choice; it then runs the op choice and retires the effect. `PawnTheftResponses` / `pawnTheftResponses` stays in place as the op's response list and is still exported. The hook and its only port landed together, so the port was moved by hand, not scaffolded: it keeps the Gynoid feature tests and `golden/gynoid.json` as evidence and adds no `TestOpStealRandomCard…` test or `golden/op-steal-random-card.json` (the same-slice port exception, as for T-DATA-017).
- **Construction.** `ValidatePawnPhaseEffects` / `validatePawnPhaseEffects` takes the kind from the registry (`boundOp(pawn-phase, kind)`). The other fields must still equal the `steal-random-card` catalog consts. The message and every other check are unchanged.
- **Catalog.** In `spec/engine/ops.json`:
  - `pawn-phase` flips to `dispatch: "registry"` and drops its `legacyOwner`;
  - its binding becomes `op`;
  - `steal-random-card` becomes `implemented`, with handlers, and loses its T-DATA-018 gap note while keeping `port` as provenance. Its `port.legacy` now names every file whose legacy `steal-card` hunk this slice moved or deleted: `pawn_phase_effects.go`, `phase_effects.go` and `options.go` in Go, and `pawn-phase-effects.ts`, `phase-effects.ts`, `index.ts` and `options.ts` in TS. Its `events` (`card-stolen`), `rng: true` and `choice` (`steal-card`) already matched the moved hunk.

  `tools/ops-lib.test.ts` now uses `space-effect` (still legacy) as its legacy-surface and planned-op example, and checks the registry-surface rules on `pawn-phase` too. `tasks/queue.json` is regenerated: the `implement-op:steal-random-card` item is gone and eight remain, all blocked by their surface hook.

Tests:
- New in Go: `TestPawnPhaseEffectsDispatchThroughStealRandomCardOp` (`gynoid_test.go`).
- New in TS, under the same intent: "Gynoid: pawn-phase effect and choice dispatch through the op registry" (`gynoid.test.ts`).
- `TestOpChoicesMatchCatalog` and its TS twin now cover pawn-phase ops; both registry-surface sets add `pawn-phase`.
- `tools/ops-lib.test.ts` retargets two tests and adds pawn-phase assertions to the registry-surface test.
- The pinned evidence passes unchanged: every `TestGynoid*` test and its TS twin.

Every golden is byte-identical, including `gynoid.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, space-effect surface hook (T-DATA-019)

The third Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:space-effect` and its one port, in one slice). `OfferSpaceEffect` / `offerSpaceEffect` keeps its signature and every caller (movement, movement choice, the attach-phase relocation outcome) is unchanged:
- **Hook.** Go `OpSurfaceSpaceEffect` / TS `"space-effect"` joins the op surfaces. `OfferSpaceEffect` / `offerSpaceEffect` runs its unchanged eligibility and pending-work checks, then resolves the stop effect through `boundOp(space-effect, kind)` instead of building the choice inline. `spaceOpContext` gives the op the block holding the space as its source id, the stopping pawn's controller as actor, a copy of the block coordinate and trigger `on-stop`; `OpEffect.Space` / `space` (`OpSpaceStop`) carries the authored stop effect, the stopping pawn and the space id. The offer has no event sink, so the op gets a throwaway one; opening the choice emits nothing, as before.
- **Choice routing.** The `space-discard` branch of `applyPendingChoice` / `applyActionWithEvents` is deleted. `choiceOp("space-discard")` now answers it, so `resolveOpChoice` sends it to the space-effect shell `ResolveSpaceEffect` / `resolveSpaceEffect` and then resumes the phase, as the deleted branch did. The shell keeps its `choose only the current optional space response` message for a missing or stale choice and for a choice no space-effect op answers, rebuilds the op effect from the choice (block, space, pawn), runs the op choice and closes the choice. `ResolvePhaseChoice` / `resolvePhaseChoice` does not answer `space-discard` (its staleness check rejects it first, as before).
- **Responses.** The hand-written `space-discard` branch of `AvailableActions` / `availableActions` is deleted; the op choice's `Responses` / `responses` replaces it at the earlier registry point. Because `SpaceEffectResponses` can fail on malformed physical identities, Go `OpChoice.Responses` now returns `([]Action, error)` and `AvailableActions` offers nothing when it errors, exactly as the deleted branch did (`steal-random-card` wraps the infallible `PawnTheftResponses` in `stealCardResponses`). TS `responses` keeps throwing; `availableActions` now catches that and offers nothing too, closing the earlier divergence in which the deleted TS branch let the error escape the query. Both Antro tests corrupt the open choice's space and assert no option. The TS op wraps `spaceEffectResponses` in an arrow (lazy registration).
- **Port.** `space-discard-attachment` is an op (`op_space_discard_attachment.go` / `op-space-discard-attachment.ts`), moved verbatim. Its `Resolve` opens choice `space-discard` with the same serial, id, fields (TS keeps `cardId: ""`) and the same immediate response listing that rejects invalid physical identities inside the command boundary. Its `space-discard` choice holds the old `ResolveSpaceEffect` body: the response field guard, the current-response match and the attachment discard with its `card-discarded` events. `SpaceEffectResponses` / `spaceEffectResponses` stays in place as the op's response list and is still exported. The hook and its only port landed together, so the port was moved by hand, not scaffolded: it keeps the Antro feature tests and `golden/antro.json` as evidence and adds no `TestOpSpaceDiscardAttachment…` test or `golden/op-space-discard-attachment.json` (the same-slice port exception, as for T-DATA-017 and T-DATA-018).
- **Construction.** `ValidateSpaceEffects` / `validateSpaceEffects` takes the kind from the registry (`boundOp(space-effect, kind)`). The other fields must still match the `space-discard-attachment` catalog params. The message and every other check are unchanged; `SpaceStopError` / `spaceStopError` reaches it unchanged, so a stop on an unbound kind rejects the move atomically.
- **Catalog.** In `spec/engine/ops.json`:
  - `space-effect` flips to `dispatch: "registry"` and drops its `legacyOwner`;
  - its binding becomes `op`;
  - `space-discard-attachment` becomes `implemented`, with handlers, and loses its T-DATA-019 gap note while keeping `port` as provenance. Its `port.legacy` now names every file whose legacy `space-discard` hunk this slice moved or deleted: `space_effects.go`, `phase_effects.go` and `options.go` in Go, and `space-effects.ts`, `index.ts` and `options.ts` in TS. Its `events` are re-derived from the moved hunk as `card-discarded` (the planned entry listed none); `rng: false` and `choice` (`space-discard`) already matched.

  `tools/ops-lib.test.ts` now uses `elimination-prevention` (still legacy) as its legacy-surface and planned-op example, and checks the registry-surface rules on `space-effect` too. `tasks/queue.json` is regenerated: the `implement-op:space-discard-attachment` item is gone and seven remain, all blocked by their surface hook.

Tests:
- New in Go: `TestSpaceEffectsDispatchThroughSpaceDiscardAttachmentOp` (`antro_test.go`).
- New in TS, under the same intent: "Antro: space-effect stop and choice dispatch through the op registry" (`antro.test.ts`).
- `TestOpChoicesMatchCatalog` and its TS twin now cover space-effect ops; both registry-surface sets add `space-effect`.
- `tools/ops-lib.test.ts` retargets two tests and adds space-effect assertions to the registry-surface test.
- The pinned evidence passes unchanged: every `TestAntro*` and `TestPhaseLoop*` test and its TS twin.

Every golden is byte-identical, including `antro.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, space-modifier surface hook (T-DATA-020)

The fourth Phase-5 surface leaves its legacy dispatchers (surface hook `surface-hook:space-modifier` and its four ports, in one slice). A space modifier is a continuous query, not an effect, so the hook adds a query hook to the op definition instead of a dispatcher. The four query sites keep their signatures and callers:
- **Query hook.** `OpDef` gains `Query` / `query?`: `OpQuery{Name, Modifier, Dice}` / `{name, modifier, dice?}` in, `OpQueryResult{Answered, Amount, Dice}` / `{answered, amount, dice?}` out. The query names are `defense-profile`, `hand-size`, `attack-skulls` and `ice-dice` (Go `OpQueryName` constants, TS `OpQueryName` union). An op that does not answer the query asked returns the unanswered result (Go zero value, TS `UNANSWERED`), and the caller then adds nothing. `Resolve` stays required, so each query op's `Resolve` is `resolveQueryOp` (`a query op resolves no effect`); nothing dispatches the space-modifier surface. The op index accepts `Query` only on a primitive that never suspends and opens no choice (`op "<id>" answers queries: ...`), and requires it on exactly the ops bound on `space-modifier` (`op "<id>" binds <surface>/<kind>: space-modifier kinds bind only query ops, and query ops bind only space-modifier kinds`).
- **Hook.** Go `OpSurfaceSpaceModifier` / TS `"space-modifier"` joins the op surfaces. `querySpaceModifier(name, modifier, dice)` asks the op bound to the modifier's kind; a missing modifier or an unbound kind is unanswered. The four sites replace their hand-written kind checks with it: `DefenseProfile` / `defenseProfile` (after its unchanged strict `ValidateSpaceModifier`), `HandSizeProfileFor` / `handSizeProfile` (an answered amount is added after `ValidateHandSizeSpaces` / `validateHandSizeSpaces`, as before), `EffectiveAttackSkulls` / `effectiveAttackSkulls` and `spaceIceModifierAmount`. TS `spaceIceModifierAmount` is now exported from `icebreaker.ts` for the feature test, so `index.ts` re-exports it; Go's stays internal.
- **Ports.** `space-defense`, `space-hand-size`, `space-attack-bonus` and `space-ice-bonus` are ops (`op_space_*.go` / `op-space-*.ts`), moved verbatim from the sites: the defense face merge and sort (Go updates and appends to the caller's working dice, TS updates its die objects and pushes copies, as before), and the signed amounts (TS keeps `amount!` for hand size and `amount ?? 0` for attack and ICE). The hook and its ports landed together, so the ports were moved by hand, not scaffolded: they keep their existing feature tests and goldens as evidence and add no per-op scaffold test or golden (the same-slice port exception, as for T-DATA-017 to T-DATA-019).
- **Construction.** `ValidateSpaceModifier` / `validateSpaceModifier` (still run by `ValidateBlockDefenseSpaces` in the block validator list, and strictly by the defense profile) now also rejects a modifier whose kind has no bound op, with `unsupported space modifier "<kind>"`. The check runs after every existing one, so content rejected before keeps its message; only an unknown kind, which the schema enum already excludes and the sites silently ignored, is newly rejected. `ValidateHandSizeSpaces` and the validator order are unchanged.
- **Catalog.** In `spec/engine/ops.json`, `space-modifier` flips to `dispatch: "registry"` and drops its `legacyOwner`; its four bindings become `op` (and drop their per-binding legacy `owner`); the four ops become `implemented`, with handlers, and lose their T-DATA-020 gap notes while keeping `port` as provenance. `events` (none), `rng: false`, `suspends: never` and the params already matched the moved code. `tools/ops-lib.test.ts` now uses `prevent-by-discarding-self` and `place-on-control-card` (still planned) for the port-lint test and checks the registry-surface rules on `space-modifier` too. `tasks/queue.json` is regenerated: the four `implement-op:space-*` items are gone and three remain, all blocked by their surface hook.

Tests:
- New in Go: `TestSpaceModifierQueryOpsAnswerOneQuery` (`ops_catalog_test.go`) and `TestSpaceModifiersAnswerThroughSpaceModifierOps` (`defense_spaces_test.go`); `TestOpIndexRejectsIncompleteDuplicateAndRebinding` gains the query-op cases.
- New in TS, under the same intents: "space-modifier query ops answer one query each" (`ops-catalog.test.ts`) and "Defense spaces: space modifiers answer through the space-modifier query ops" (`defense-spaces.test.ts`); "op index rejects incomplete, duplicate and rebinding ops" gains the same cases.
- Both registry-surface sets add `space-modifier`.
- `tools/ops-lib.test.ts` retargets one test and adds space-modifier assertions to the registry-surface test.
- The pinned evidence passes unchanged: every defense-space, Black Clinic, Cleaner B, Drone Turret, Arms Industry, Antro and Delete-attribute test, `TestJointAttackModifiers`, `TestSpaceIceModifierChangesIceCount` and their TS twins.

Every golden is byte-identical, including `defense-spaces.json`, `black-clinic.json`, `cleaner-b.json`, `drone-turret.json`, `arms-industry.json`, `antro.json` and `delete-attributes.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, elimination-prevention surface hook (T-DATA-021)

The fifth Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:elimination-prevention` and its one port, in one slice). The prevention entry points keep their signatures and callers:
- **Hook.** Go `OpSurfaceEliminationPrevention` / TS `"elimination-prevention"` joins the op surfaces, and `OpEffect` gains `Prevention` / `prevention`: `OpPrevention{Effect, PawnID, Cause, CardIDs}` / `{effect?, pawnId, cause, cardIds}`, the authored prevention of the first prevention card, the threatened pawn, the elimination cause and every prevention card. `PreventionCards` / `preventionCards` now list the attached cards whose prevention kind has a bound op (instead of the literal `discard-self`). `offerEliminationPrevention` keeps its sacrifice, simultaneous-window and controlling-player checks, then resolves the first card's prevention through the bound op with `preventionOpContext` (source: that card; actor: the pawn's controller; trigger `on-elimination`; no coordinate; no event sink, as the op emits nothing when it opens its choice).
- **Choice.** `ResolveEliminationChoice` / `resolveEliminationChoice` becomes the elimination-prevention shell: the same staleness check and message (`unknown or stale elimination choice`, now also for a choice no elimination-prevention op answers), then the answering op's `OpChoice`, then it closes the choice and the pending elimination. `resolveOpChoice` reaches it through the registry and then resumes the phase, so the `prevent-elimination` branch of `applyPendingChoice` / `applyActionWithEvents` is deleted, and the op choice's `Responses` (`PreventionResponses` / `preventionResponses`, still exported) replaces the hand-written `prevent-elimination` branch of `AvailableActions` / `availableActions`. The offered option has the same shape, so every response test is unchanged.
- **Port.** `prevent-by-discarding-self` is an op (`op_prevent_by_discarding_self.go` / `op-prevent-by-discarding-self.ts`), moved verbatim: `openPreventElimination` is the tail of `offerEliminationPrevention` (decision serial, pending elimination, `prevent-elimination` choice; the TS choice copies the card list) and `resolvePreventElimination` is the body of `ResolveEliminationChoice` after its staleness check (mixed-field, pawn, prevent and allow checks with the same messages). The hook and its port landed together, so the port was moved by hand, not scaffolded: it keeps its existing feature tests and goldens as evidence and adds no per-op scaffold test or golden (the same-slice port exception, as for T-DATA-017 to T-DATA-020).
- **Construction.** The card-loop guard in `NewGame` / `newGame` now asks the registry: a prevention whose kind has no op bound on elimination-prevention is rejected with the unchanged message `unsupported elimination prevention handler`, at the same point (before the card's phase effects in both mirrors, T-DATA-008).
- **Catalog.** In `spec/engine/ops.json`, `elimination-prevention` flips to `dispatch: "registry"` and drops its `legacyOwner`; its binding becomes `op`; the op becomes `implemented`, with handlers, and loses its T-DATA-021 gap note while keeping `port` as provenance (`port.legacy` now lists every file the move touched). `events` is re-derived from the moved hunk as `card-discarded` (the discarded prevention card) and `elimination-prevented`; the allow branch's lifecycle events come from the shared elimination finalizer and are not listed, as for the attach-phase sacrifice ports. `rng: false`, `suspends: pending-choice`, `choice: prevent-elimination` and the empty params already matched. `tools/ops-lib.test.ts` now uses `control-marker` (still legacy) as its legacy-surface and planned-op example, uses `place-on-control-card` and `gain-target-control` (still planned) for the port-lint test, and checks the registry-surface rules on `elimination-prevention` too. `tasks/queue.json` is regenerated: the `implement-op:prevent-by-discarding-self` item is gone and two remain, both blocked by their surface hook.

Tests:
- New in Go: `TestEliminationPreventionDispatchesThroughPreventByDiscardingSelfOp` (`prevention_test.go`).
- New in TS, under the same intent: "prevention: elimination prevention and its choice dispatch through the op registry" (`prevention.test.ts`).
- Both registry-surface sets add `elimination-prevention`, and `TestOpChoicesMatchCatalog` and its TS twin require its op to answer its catalog choice.
- `tools/ops-lib.test.ts` retargets three tests and adds elimination-prevention assertions to the registry-surface test.
- The pinned evidence passes unchanged: every `TestPrevention*` test (including `TestPreventionUnsupportedHandlerRejected`), the Yakuza and Black Clinic tests and their TS twins.

Every golden is byte-identical, including `prevention.snap`, `prevention.events.json`, `yakuza.json` and `black-clinic.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, control-marker surface hook (T-DATA-022)

The sixth Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:control-marker` and its one port, in one slice). `GainPawnControl` / `gainPawnControl` keeps its signature and every caller (Icebreak pawn takeover, Virus attachment, controlled placement, card `place-pawn`):
- **Hook.** Go `OpSurfaceControlMarker` / TS `"control-marker"` joins the op surfaces, and `OpEffect` gains `ControlMarker` / `controlMarker`: `OpControlMarker{Effect, CardID}` / `{effect, cardId}`, the pawn's authored control-marker effect and its one physical control card. `GainPawnControl` / `gainPawnControl` becomes the control-marker shell. Its guards stay where they were, in the same order per mirror, and only the literal `place-on-control-card` kind check becomes a lookup of the op bound on `control-marker` (the amount must still be 1; message `unsupported control-marker effect`). The previous allocation's return (`control-marker-returned`) and the control change also stay in the shell. Then the shell resolves the bound op with the pawn as source, the player gaining control as actor, trigger `on-control` and no coordinate. A Go caller without an event sink (Icebreak, card `place-pawn`) gets a discard sink and still reads the placement from the state delta, as before.
- **Port.** `place-on-control-card` is an op (`op_place_on_control_card.go` / `op-place-on-control-card.ts`), moved verbatim from the shell's tail: allocate the actor's marker on the control card, count it, emit `control-marker-placed` and check victory. The hook and its port landed together, so the port was moved by hand, not scaffolded: it keeps its existing feature tests and golden as evidence and adds no per-op scaffold test or golden (the same-slice port exception, as for T-DATA-017 to T-DATA-021).
- **Construction.** The pawn loop in `NewGame` / `newGame` now asks the registry: a control-marker effect whose kind has no op bound on `control-marker`, or whose amount is not 1, is rejected with the unchanged message `unsupported control-marker effect`, at the same point.
- **Catalog.** In `spec/engine/ops.json`, `control-marker` flips to `dispatch: "registry"` and drops its `legacyOwner`; its binding becomes `op`; the op becomes `implemented`, with handlers, and loses its T-DATA-022 gap note while keeping `port` as provenance. `events` is re-derived from the moved hunk as `control-marker-placed` alone: `control-marker-returned` belongs to the shell, which returns any previous allocation whether or not the pawn has an effect. `rng: false`, `suspends: never`, `choice: null` and the `amount` param already matched. The op gains a `knownDivergence`: the shell's guards were copied verbatim, so Go rejects an unsupported effect before a duplicate control-card allocation and TS the duplicate first. This is a message-only difference for multiply invalid states, recorded under T-DATA-016. `tools/ops-lib.test.ts` now uses `card-attach` / `gain-target-control` (still legacy and planned) as its legacy-surface, planned-op and port-lint example, and checks the registry-surface rules on `control-marker` too. `tasks/queue.json` is regenerated: the `implement-op:place-on-control-card` item is gone and one remains, blocked by its surface hook.

Tests:
- New in Go: `TestControlMarkerEffectDispatchesThroughPlaceOnControlCardOp` (`control_markers_test.go`).
- New in TS, under the same intent: "Idoru: the control-marker effect dispatches through the op registry" (`control-markers.test.ts`).
- Both registry-surface sets add `control-marker`.
- `tools/ops-lib.test.ts` retargets three tests and adds control-marker assertions to the registry-surface test.
- The pinned evidence passes unchanged: every `TestIdoru*` test (including the shared-evidence test, the unsupported-handler rejection and the Virus marker journal) and their TS twins.

Every golden is byte-identical, including `idoru-control-markers.json` and `malware-control-movement.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015 and T-DATA-025 are unchanged; T-DATA-016 gains the control-marker guard-order note above.

## Effect-op registry, card-attach surface hook (T-DATA-023)

The seventh and last Phase-5 surface leaves its legacy dispatcher (surface hook `surface-hook:card-attach` and its one port, in one slice). Every catalogued surface now dispatches through the registry. The public attach API keeps its signatures and callers (`AttachToPawn` / `attachToPawn`, `AttachToEnemy` / `attachToEnemy` and the attach-enemy command):
- **Hook.** Go `OpSurfaceCardAttach` / TS `"card-attach"` joins the op surfaces, and `OpEffect` gains `CardAttach` / `cardAttach`: `OpCardAttach{Effect, PawnID}` / `{effect, pawnId}`, the attached card's authored on-attach effect and the target pawn. The shared pawn-attachment step (Go `attachToPawnElementWithEvents`, TS `attachToPawnElement`) keeps every check, the attachment-timing gate, the payment and the attachment itself in place. Its literal `gain-target-control` branch becomes a lookup of the op bound on `card-attach` for each on-attach effect, resolved with the card as source, the attaching player as actor, trigger `on-attach` and no coordinate. As before, Go loops over the card's effects and TS resolves the first matching one; attachment timing admits exactly one on-attach effect, so both run the op once. A Go caller without an event sink (`AttachToEnemy`, `AttachToPawn`) gets a discard sink and still reads the takeover from the state delta, as before.
- **Port.** `gain-target-control` is an op (`op_gain_target_control.go` / `op-gain-target-control.ts`), moved verbatim from the branch: journal `card-discarded` for every attachment of the pawn (the card just attached included), discard them (refunding paid counters to the previous controller), then `GainPawnControl` / `gainPawnControl` for the actor, whose error the op returns (Go) or throws (TS). The hook and its port landed together, so the port was moved by hand, not scaffolded: it keeps its existing feature tests and golden as evidence and adds no per-op scaffold test or golden (the same-slice port exception, as for T-DATA-017 to T-DATA-022).
- **Delegated binding retired.** The card binding `card/gain-target-control` moves from `delegated` to `op`, naming the same op, so `delegatedOpKinds` / `DELEGATED_OP_KINDS` is empty (the mechanism and its parity check stay). On the card surface the op resolves nothing and changes nothing, exactly as the delegated skip did: Virus takes effect only when attached. The shared characterization rows for `card/gain-target-control` (no resolution, no error, no mutation) are unchanged. Construction (`validateDeclaredOps`) accepts the legacy kind form because it is bound, with the same result as before. A card effect *node* naming the op is different: before this slice it failed as an unregistered op, and binding the op on `card` would let it construct and then do nothing (on `on-attach` the attach path reads only the legacy kind). `validateEffectNode` therefore rejects, in both mirrors, any primitive bound on `card-attach` with `op "<op>" resolves only when its card is attached and cannot be authored as an effect node`, on any trigger and as a composer step.
- **Catalog.** In `spec/engine/ops.json`, `card-attach` flips to `dispatch: "registry"` and drops its `legacyOwner`; its binding becomes `op`; the card binding becomes `op` with a note and no `owner`; the op becomes `implemented`, with handlers, and loses its T-DATA-023 gap note while keeping `port` as provenance. `events` is re-derived from the moved hunk as `card-discarded` and `control-changed` (the latter from `GainPawnControl`, which the op always reaches with a new controller, as `place-controlled-pawn` lists it); the control-marker events stay with the control-marker surface. `rng: false`, `suspends: never`, `choice: null` and the `text` param already matched. No `knownDivergence` is needed. `tasks/queue.json` is regenerated: the last `implement-op` item is gone.
- **Lint.** With no legacy surface, planned op or delegated binding left in the catalog, `tools/ops-lib.test.ts` exercises those rules on a reconstruction of the pre-hook catalog (`preCardAttachHook`, which must lint clean), checks the registry-surface rules on `card-attach` too, and uses `gain-target-control` as an example of an op not bound on the block surface.

Tests:
- New in Go: `TestVirusAttachDispatchesThroughGainTargetControlOp` (`malware_control_movement_test.go`).
- New in TS, under the same intent: "Malware control: the Virus attachment dispatches through the gain-target-control op" (`malware-control-movement.test.ts`).
- Both registry-surface sets add `card-attach`. The `validateDeclaredOps` case "delegated card kind" is renamed "attachment-time card kind" in both mirrors, with the same expectation. Three new twin cases ("card node gain-target-control on-play", "... on-attach" and "... as a composer step") expect the attachment-only construction error in `TestValidateDeclaredOps` and "validateDeclaredOps fails closed".
- `tools/ops-lib.test.ts` moves four tests (wholly or in part) onto the reconstructed catalog and adds card-attach assertions to the registry-surface test.
- The pinned evidence passes unchanged: every `TestMalwareVirus*` test (including the shared-evidence test) and their TS twins, the Idoru Virus marker journal and the characterization tables.

Every golden is byte-identical, including `malware-control-movement.json` and `idoru-control-markers.json`. The 22 frozen fixture files and the validation manifest are also unchanged, and `rulesVersion` stays `source-v21`. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Effect-op registry, continuation stack (T-DATA-024)

Composer children may now suspend on an effect choice and resume in order (ADR-0027 addendum):
- **State.** `GameState.EffectContinuations` / `effectContinuations` (Go `domain.EffectContinuation` / TS `EffectContinuation`, with `EffectIteration`) is the continuation stack, innermost frame last: `{kind, address, actor, coord?, next, iterations?}` with kind `sequence`, `for-each` or `card-effects`. Go omits it when empty (`omitempty`, set to nil once drained); TS deletes it. `Snapshot` / `snapshot` emit `effectContinuations` right after `pendingChoice`, only when non-empty, with the key order `kind, address, actor, coord, next, iterations` (`coord` and `iterations` only when present); `CloneState` (JSON round trip) and `cloneGameState` (`structuredClone`) copy it, so the reducer's rollback restores it.
- **Shared logic.** `effect_continuation.go` / `effect-continuation.ts`: `effectSuspended` (a `pending-effect-choice` resolution or a composed one whose last step suspended), `effectResolutionPending` (any open decision or batch; `beginEffectChoice` now uses it), `resolveSequenceFrom` / `resolveForEachFrom` (the composer loops, from a step or planned-iteration index, shared by `sequence` / `for-each` and resumption), `applyCardEffectsFrom` (a card trigger's effects from a position; `ApplyCardEffectsForTrigger` / `applyCardEffectsForTrigger` is its position-0 call and no longer rejects a suspending non-last effect), `ResumeEffectContinuations` / `resumeEffectContinuations` (exported) and `deferIcebreakCardEffects`. Each resolver records the stack depth at entry and, when a child suspends with work left, inserts its frame at that depth (`slices.Insert` / `splice`), so frames pushed by children stay above it. `for-each` plans `[]EffectIteration` / `EffectIteration[]` (actor, step index) instead of resolved ops, with the same atomic guard and demand checks; resumption re-derives each step from the node address and does not re-plan.
- **Resumption.** `applyPendingChoice` / `applyActionWithEvents` route `effect-choice` to `ResolveEffectChoice` / `resolveEffectChoice`, then `ResumeEffectContinuations` / `resumeEffectContinuations`, then phase effects. Frames pop innermost first while no decision is open and nobody has won; a win drops the stack. A `card-effects` frame resolves through `applyCardEffect` like the immediate path (op events discarded); composer frames rebuild the context from `effectNodeAt` with the reducer's event sink, as a chosen option does. A frame whose address no longer names a matching node fails with `effect continuation "<kind>" at "<address>" cannot resume`, rejecting the answer.
- **Icebreak.** `PlayIcebreakBlock` / `playIcebreakBlock` records the depth before the Icebreak; on success, if the block's `underControl` effect left an `effect-choice` open, `deferIcebreakCardEffects` inserts a `card-effects` frame for the card's `on-icebreak` effects at that depth (below the `underControl` remainder) instead of resolving them. Other pending kinds keep the old order.
- **Construction.** `composerStepError` lets a step suspend only when it is an effect-choice composer (`composer "<p>" step op "<s>" suspends (<class>); a composer step may suspend only through an effect choice`); `choice` and `optional` are `ActorScoped` / `actorScoped` (catalog `actorScoped: true`), so they may be `for-each` steps; `validateEffectNode` rejects an effect choice under a `for-each` on a block (`composer "<op>" under "<p>" would ask each selected actor, but a block effect choice asks the source block's controller`). Removed: `suspendingCardEffectError`, `effectChoiceIcebreakError`, `laterCardEffectForTrigger` and the matching `validateDeclaredOps` checks.
- **Catalog and tools.** `spec/engine/ops.json`: `choice` / `optional` `actorScoped: true`; summaries of `choice`, `optional`, `sequence` and `for-each` describe suspension. `tools/ops-lib.ts` mirrors the step and block-`for-each` rules, and drops the last-effect and per-play-set `on-icebreak` checks (its `materializeAllModes` import goes with them).

Tests: `TestEffectContinuation*` / "effect continuation: ..." (shared golden, nested suspension resumes in order, serializable state, nested effect choices, deferred Icebreak card effects, block effect choice under `for-each` rejected); Go and TS each add six tests. The construction tests of `choice`, `sequence` and `for-each` read the new messages and assert the former rejections now construct; the direct-dispatch test of `choice` drops its unordered-effects case. `tools/ops-lib.test.ts` asserts the relaxed rules. The new synthetic golden `golden/effect-continuation.json` (written by TS, compared by Go) plays a card whose `sequence` → `for-each` → `choice` asks both players in turn, with a later legacy effect of the same trigger, then opens a block `underControl` `sequence` with deferred `on-icebreak` card effects and answers both choices.

No canonical record authors a node, so every existing feature golden, the 22 frozen fixture files and the validation manifest are byte-identical; the snapshot field is absent unless a stack is live, so no existing snapshot changes; `rulesVersion` stays `source-v21`. `tasks/queue.json` is regenerated (catalog hash). The neon-heist card `neon-heist-payday` keeps its `on-play` trigger: `on-icebreak` is now allowed beside a suspending `underControl` node, but moving the demo card is a content change left to its pack. The temporary gaps T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Content packs, descriptors and structural checks (T-DATA-031)

The first content-pack slice (ADR-0028) adds pack descriptors and their pure core; no loader reads them yet:
- **Descriptors.** `spec/schema/pack.schema.json` and `spec/data/{shared,speedrunners,shadowraiders}/pack.json`: `shared` is a library (behaviours only), `speedrunners` a base depending on `shared`, `shadowraiders` an expansion depending on `speedrunners`. Each declared file pins its schema by const.
- **Decode.** Go `DecodePack` and TS `decodePack` decode strictly with identical messages. The raw tree is walked against an exact-key shape (top level, `files`, each file entry, `rules`, each patch): keys in code-point order, each key's children before the next key, null as absent. This rejects unknown keys (including Go's case-insensitive matches, which a plain `DisallowUnknownFields` decode would accept) and wrongly typed values (`field "<path>" has the wrong type`). Then: id equals the directory, `packVersion` is 1, the kind is known, each file path is a lowercase `*.json` name other than `pack.json` (canonical collection order), each patch op is `extend` (declared order). Invalid JSON keeps the prefix `pack <dir>: invalid JSON:` (the native parser text after it differs per mirror).
- **Load order.** `PackLoadOrder` / `packLoadOrder`: depth-first post-order over `dependsOn` in declared order with an explicit visiting stack; `pack <parent> depends on unknown pack <id>`, `pack dependency cycle: a -> b -> a` (from the first repeated pack in stack order), `unknown pack <root>`.
- **Tools.** `tools/pack-lib.ts` reads every `spec/data/<dir>/` (each needs a pack.json; only `block-layouts.json` and the editor-only `block-layout-overrides.json` may sit at the top level), decodes with the TS core, checks pack.schema.json, and runs the structure phase: dependencies, kind rules, own `defaultMode`, declared files exist and every JSON file is declared, unique rule prefixes with landing and transcripts, the `game:<id>` taxonomy tag, catalog and recipe identity, and provenance `files`/`records` against the declaration. validate-spec runs it after the recipe check. task-lib `dataFiles` skips pack.json, so the descriptors are not queue inputs yet (T-DATA-037).

Tests: `TestPackCompositionVectors` (load-order cases), `TestDecodePackRejectsUnknownFields` (20 shared cases plus invalid JSON), `TestDecodePackReadsEveryField`, `TestPackCollectionsMatchPackSchema` and `TestCanonicalPackClosures` (`internal/data/packs_test.go`), with the TS twins "pack composition vectors", "decodePack rejects unknown fields and bad values", "decodePack reads every field", "pack collections match the pack schema" and "canonical pack closures" (`src/data/packs.test.ts`). `tools/pack-lib.test.ts` covers every structure rule on fixture repositories, the canonical registry, and that the collection schema paths equal the pack schema consts and ops-lib's `BEHAVIOUR_SCHEMA_PATH`.

Every golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are byte-identical, the validation manifest is unchanged, and `rulesVersion` stays `source-v21`. Generated diffs: knowledge gains only the `doc/docs/content-packs.md` catalog entry (`spec/knowledge/relations.json` is unchanged); `tasks/queue.json` changes only the `DOCS/registry.json` input hash. No temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Open game enums (T-DATA-032)

The second content-pack slice opens every closed game list to pack ids; it changes no loader, engine or data:
- **Schemas.** Block, pawn and control-card `expansion` and mode `expansions.items` become `{"type": "string", "pattern": <packId>}` (pack.schema.json's `^[a-z][a-z0-9]*(-[a-z0-9]+)*$`); component-review `game`, knowledge-catalog `expansion` and work-queue `game` take the same pattern. Rule-id patterns accept any `[A-Z]{2,4}` prefix: work-queue `refs.rule` (`\d+`), behaviour `rules` (`[0-9]{3}`) and ops-catalog `rules` (`\d{3}`). Only the `expansion` property changes in block.schema.json; its `vocab-*` defs stay byte-identical to effect.schema.json.
- **Types.** Go `domain.Expansion` stays a string newtype, now documented as an open pack id. TS `Expansion = PackId`, with `PackId` moved into `src/domain/types.ts` and re-exported by `src/data/packs.ts`. `tools/block-editor/model.ts` `Expansion = string`; build-knowledge's game unions widen to `string` (with a `provenanceOf` accessor that names a missing ledger).
- **Replacement checks (tools).** pack-lib gains the "records" phase, run by validate-spec: a record's `expansion` must name the pack whose pack.json declares it, and a mode's `expansions` must name the owning pack or non-library packs in its `dependsOn` closure. validate-spec checks knowledge `expansion` against the pack registry, and `bun tools/work-queue.ts --check` requires every item `game` to be a pack (`tools/task-fixture.ts` gains `shared` and `speedrunners` pack.json files).

Tests: `TestExpansionFieldsArePackIDs` (`internal/data/packs_test.go`) and `TestLoadKeepsOpenPackIDInExpansion` (`internal/data/content_test.go`), with the TS twins "expansion fields are open pack ids" (`src/data/packs.test.ts`) and "the loader keeps an open pack id in expansion" (`src/data/index.test.ts`): the schema sites carry the packId pattern and no enum, and a validated bundle whose first block, pawn and control card name `neon-heist` loads unchanged in both mirrors. `tools/pack-lib.test.ts` covers the record phase (canonical data, wrong owner, unknown pack, mode play sets) and `tools/work-queue.test.ts` the `--check` game rule and an open rule prefix.

Every golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are byte-identical; the frozen fixture schemas are untouched, and `rulesVersion` stays `source-v21`. Generated diffs: `spec/validation/manifest.json` changes only the sha256 of the block, pawn, control-card, mode and behaviour schemas (control-card, mode and behaviour in both entries). Knowledge and queue are byte-identical. No temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Pure pack composition core (T-DATA-033)

The third content-pack slice adds the composition step that the loaders will run (T-DATA-035); nothing calls it yet, so no loader, tool, engine or data behaviour changes:
- **`ComposePacks` / `composePacks(order, records, modeId)`.** Pure, no file access. Inputs: the load order (root last) and each pack's raw record trees by collection (`mode` holds the one mode-file tree). Steps, each failing with the first error in a fixed order: (1) index every file record of every closure pack, in load order, canonical collection order and file order, with ids unique per collection across the closure and mode files sharing the `modes` id space: `duplicate <collection> id "<id>" in packs <a> and <b>` (load order) or `… in pack <a>` for a duplicate within one pack, and `pack <p> <collection> record <i> has no id`; (2) build each pack's extend results in patch order: the collection must be extendable (`unsupported collection "<c>"`), the target a file record (not an extend result) of a pack in the patcher's own closure (`<collection> target "<t>" is not available`), `set` an object without `id` or `expansion`, then `mergePatch(deepClone(target), set)` with the patch `id` and, when the target has the key, `expansion` = the patching pack; results join the index under the same duplicate rule, played or not; (3) select the mode: the requested id, else the legacy root's mode file or the root's `defaultMode` (`pack <root> declares no default mode`, `unknown mode "<id>"`); (4) the play set: `[root]` for a legacy root, otherwise the mode's `expansions` (absent or null: the owning pack), each a non-library pack of the closure, deduplicated and in load order (`mode "<m>" plays pack <p> outside the loaded packs`, `… plays library pack <p>`, `… expansions must be a list of pack ids`); (5) emit, per play collection, each play pack's file records and then its extend results. `Modes` are the closure's `modes` records (mode files excluded) and `Behaviours` the closure's behaviour records, both in load order. File records are returned by reference; extend results are fresh trees; inputs are never modified.
- **`mergePatch`.** RFC 7396 on raw trees: a non-object patch replaces the target; otherwise objects merge, `null` deletes and arrays replace. Go decodes trees with `UseNumber`; the shared vectors use integers only.
- **Messages beyond the plan.** `pack <p> <collection> record <i> has no id`, `pack <P> patch <id>: unsupported collection "<c>"`, `… set must be an object`, `mode "<m>" expansions must be a list of pack ids` and `compose packs: empty load order` make the pure core fail closed on input that the schemas reject; both mirrors use the same text.

Tests: `TestPackCompositionVectors` (all 34 cases of `golden/pack-composition.json`: 5 load-order and 29 composition cases), `TestMergePatchFollowsRFC7396` (RFC 7396 Appendix A, inputs unmodified) and `TestComposePacksLeavesInputsUnchanged` (`internal/data/packs_test.go`), with the TS twins "pack composition vectors", "mergePatch follows RFC 7396" (plus a `"__proto__"` key staying data) and "composePacks leaves its inputs unchanged" (`src/data/packs.test.ts`).

Only `golden/pack-composition.json` grows; every other golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are byte-identical, and the validation manifest, knowledge and queue are unchanged. `rulesVersion` stays `source-v21`. No temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Pack-driven validation (T-DATA-034)

The fourth content-pack slice moves the spec gate onto the pack declarations; it changes no loader, engine, data or generated file:
- **validate-spec.** The hard-coded transcript list, the Speedrunners-only bonus loop, the id/layout/card loop over `spec/data/{speedrunners,shadowraiders}/*.json`, the behaviours id loop, the per-file schema bindings and the Speedrunners-only source checks are gone. In their place run pack-lib's "records" and "materialization" phases, the bonus check over every pack's `mode` and `modes` files, ops-lib and `behaviourErrors` over the registry, `manifestEntries(root, registry, 1)` for the manifest, and a recipe-target rule (pack-lib `recipeTargetErrors`): a target must equal the file its pack declares for that collection (an existing undeclared target asks to be declared in pack.json), each distinct target checked once.
- **pack-lib records.** Declared schema per file (`collectionSchema`, `allowComment` for `mode`); id and layout rules and the card attach rules moved from validate-spec with their messages, the card rules now on `{use}`-expanded effects; registry-wide unique official ids per collection (extend ids included) and mode ids across all packs; homebrew `<id>-` prefixes, `provisional: true` and behaviours without `rules`; mode `sourceId` in the inventory and every inventory mode claimed by exactly one pack mode; products in the inventory with their game equal to the pack, and every product game a pack.
- **pack-lib materialization.** `materialize`/`materializeAllModes` compose every mode of every non-library pack with its owner as root (a mode-less pack only for its patch errors) and report composition failures once. Every extend result is schema-checked, homebrew results must be provisional, a `set` that replaces an effect object must null the target keys it does not restate, and a `{use}` outside block slots and card effects is rejected. On each play set: `blockSourceErrors` (blocks expanded in the root's closure library) and `controlCardSourceErrors`, closed control-card subjects, space `threatId` and mission reward `pawnId`, and, for a mode without `setup` steps, blocks/pawns/cards in play, exactly one central core and a starter pawn. Messages are deduplicated.
- **ops-lib.** `checkOpsCatalog(read, registry?)`, `behaviourErrors(read, registry?)` and `opsCatalogErrors(root, registry?)` take the pack registry (default: the repository's); data files are still read through the reader, so test overlays keep working. The three data walks (block slots, card effects, Phase-5 surfaces) iterate the declared files and extend results (label `spec/data/<P>/pack.json patches[<k>]`). Op `data` lists apply to official packs' file records by id and to extends of official records by target id; homebrew file records and extends of them are exempt (ADR-0028 point 14). The suspending-underControl / on-icebreak constraint is evaluated per composed play set. `registeredRuleIds` accepts any `[A-Z]{2,4}` rule prefix.

Tests: `tools/pack-lib.test.ts` covers every new record and materialization rule on fixture repositories, the canonical registry (records and materialization clean, nine composed modes), `materialize`, `modeOwner`, composition-failure attribution, merged reference messages, `recipeTargetErrors`, and `manifestEntries` v1 (equal to the canonical manifest entries) and v2 (shared 4, speedrunners 18, shadowraiders 25 files; no effect schema, ops catalog or overrides file). `tools/ops-lib.test.ts` "spec/data is walked through the content packs" covers the homebrew data-list exemption, extends checked by target id (official targets) or exempt (homebrew targets), closure-scoped `{use}` resolution, per-pack behaviours files and the per-play-set icebreak constraint. `tools/validate-blocks.test.ts` is unchanged.

The validation manifest, knowledge and queue are byte-identical; every golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are unchanged, and `rulesVersion` stays `source-v21`. Tools only, so no mirror test changes and no temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## One pack loader pipeline (T-DATA-035)

The fifth content-pack slice wires the composition core into both loaders; canonical data still loads through the v1 legacy descriptor, so no `GameData`, golden or generated file changes:
- **Manifest gate and pack source.** `openPackSource` / `PackSource` read `spec/validation/manifest.json` (versions 1 and 2), verify the root's entry (`pack` for v2, `expansion` for v1; the missing, stale and unsupported messages are unchanged) and record its listed paths. Every later read goes through `read`, which fails closed: `pack <root>: <path> is not listed in its validation manifest entry; run …`. The v1 pack.json guard (`spec validation manifest v1 cannot validate spec/data/<root>/pack.json; …`) is implemented but off (`legacyPackGuard`) until T-DATA-036 writes v2; the loader vectors force it on.
- **Load order.** v2: each closure pack.json is read through the guard and decoded strictly (`DecodePack`/`decodePack`), the order is `PackLoadOrder`/`packLoadOrder` (a dependency without pack.json is an unknown pack), and a library root fails `pack <root> is a library and cannot be loaded as a game`. v1: a synthesized legacy descriptor (the root alone, `legacy`, declaring each legacy file of its directory that exists); `shared/behaviours.json`, when it exists, is read as the root's behaviours source but not declared, so every resolved descriptor's files are `spec/data/<pack>/<path>`.
- **Pipeline.** `Load(specDataDir, pack, modeID...)` / `loadGameData(specDataDir, pack, modeId?)`: guarded raw reads (Go `UseNumber`, trailing data rejected; `parse <file>: …`), each behaviours file parsed by `parseBehaviours`, `ComposePacks`/`composePacks` for the selected mode, the play-set diagnostic `mode "<m>" plays packs <p, …> but none declares <blocks|pawns|cards>`, behaviour expansion per record with the closure library at the record's origin site, typed decode per record (Go), block layouts (guarded; the v1 canonical fallback kept; v2 requires the file) and the unchanged `validate`. `Modes` are the closure's `modes` records or `[Mode]`. `LoadMode`/`loadMode` recompose the play set for the requested mode; `LoadRegression`/`loadRegression` keep their bodies over the legacy descriptor. `LoadThreats`/`loadThreats` (and the new `LoadThreatsFrom`/`loadThreatsFrom`) return the threats files of the whole closure with unique ids, or `pack <root> declares no threats in its packs`.
- **Load cost.** Go decodes every declared file as a `UseNumber` raw tree (composition needs trees) and re-marshals each composed record into its domain type; the typed fast path is gone, so a canonical `Load` costs about 2.6x the T-DATA-034 loader (about 2.5 ms against 1 ms; the engine suite runs in about 2.5 s instead of 1.1 s). This is accepted: behaviour is unchanged, and keeping raw bytes per record to skip the re-marshal can come later if simulation profiling asks for it.
- **Messages kept.** Behaviour-expansion errors keep `expand <file>: … at blocks[<i>].effects.<slot>` for file records (an extend result names its pack.json and `patches[<k>].set…`); an in-file behaviour duplicate keeps `duplicate behaviour "<id>"`, and composition adds only the cross-pack `duplicate behaviours id …`. `loadBehaviours`/`parseBehaviours` keep their contracts (ADR-0027 addendum points 1-3).

Tests: `TestPackLoaderCases` (23 cases of the new hand-authored `golden/pack-loader-cases.json`, including the validator-policed extend checked through `NewGame`), `TestPackLoadMatchesLegacyLoad` (a temporary v2 copy of canonical data deep-equals a v1 copy without pack.json), `TestLoadModeRecomposesPlaySet` (Outbreak plays the Speedrunners records and the Guard), `TestLoadShadowraidersReportsNoBlocksInPlay`, `TestLoadModeKeepsHomebrewOutOfOfficialModes`, `TestLoadRegressionUsesLegacyDescriptor`, `TestLoadThreatsRegressionUsesLegacyDescriptor`, `TestResolvedPackFilesLiveInTheirPackDirectory` (`internal/data/packs_test.go`), `TestTypedDecodeDropsNothing` generalized in place to every collection of every materialized mode, `TestReadExpandedJSONEscapedKeyAndTrailingData` on the raw decode, and `TestOutbreakModeLoadsButNewGameRejectsSetup` (`internal/engine/shadowraiders_mode_boundary_test.go`), with TS twins in `src/data/packs.test.ts`, `test/effect-node.test.ts` and `test/shadowraiders-mode-boundary.test.ts`. Temporary repositories come from `internal/datatest` / `test/pack-repo.ts`. The `/play/` browser suite (`bun run test:play`) passes.

Only `golden/pack-loader-cases.json` is new; every other golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are byte-identical, and the validation manifest, knowledge and queue are unchanged. `rulesVersion` stays `source-v21`. No temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Manifest v2 (T-DATA-036)

The sixth content-pack slice flips the validation manifest; it changes no data, domain type or engine behaviour:
- **Generator.** validate-spec writes `manifestVersion: 2` with `manifestEntries(root, registry, 2)`: one entry keyed `pack` per pack in id order, each the pack's whole closure. `shared` lists 4 files (its pack.json, behaviours.json, the behaviour and pack schemas), `speedrunners` 18 (the layout registry, the shared and speedrunners pack.json files, behaviours.json, the six speedrunners data files and the action-card, behaviour, block-layout, block, control-card, mode, pack and pawn schemas), `shadowraiders` 25 (the speedrunners closure plus its pack.json, its four data files and the mission-card and threat schemas). `effect.schema.json`, `spec/engine/ops.json` and `spec/data/block-layout-overrides.json` stay out.
- **Guard.** The v1 pack.json guard (`spec validation manifest v1 cannot validate spec/data/<root>/pack.json; run …`) is on in every loader entry point of both mirrors; the T-DATA-035 toggle (`legacyPackGuard`) is gone. v1 is the frozen `provisional-v1` corpus only (no pack.json), which still loads through the synthesized legacy descriptor.
- **Canonical loads.** Canonical data now loads through the pack path (the dependency closure and the selected mode's play set) with the same `GameData` as before (`golden/loader-characterization.json` unchanged, as `TestPackLoadMatchesLegacyLoad` proved on temporary copies in T-DATA-035).
- **Test helpers.** Go `copyValidatedSpecFixture` and TS `createTempRepo` and the behaviours `rewrittenBundle` select the manifest entry by the key the manifest version names (`pack` for v2, `expansion` for v1); Go `rewrittenBundleRaw` was already key-agnostic.

Tests: `TestCanonicalDataLoadsThroughThePackPath` (canonical `ResolvePacks` gives the non-legacy closures, `LoadMode("shadowraiders", "outbreak")` plays the Speedrunners records and the Guard, `LoadDefault("shadowraiders")` reports no blocks in play) and `TestV1ManifestBesideCanonicalPackDescriptorsIsRejected` (loader case 7 against a copy of the canonical data: `Load`, `LoadThreatsFrom` and `ResolvePacks` refuse a v1 manifest), with TS twins "canonical data loads through the pack path" and "a v1 manifest beside the canonical pack.json files is rejected"; the loader vectors no longer force the guard on. `TestOutbreakModeLoadsButNewGameRejectsSetup` and its TS twin now load the canonical data instead of a temporary v2 copy. The existing stale and missing manifest tests keep their assertions. `tools/pack-lib.test.ts` asserts that `manifestEntries` v2 reproduces the canonical manifest byte-for-byte and pins the exact speedrunners and shadowraiders entries. The `/play/` browser suite (`bun run test:play`) passes.

The only generated diff is `spec/validation/manifest.json` (v2, 3 entries). Every golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are byte-identical; knowledge and queue are unchanged (the manifest is not a queue input). `rulesVersion` stays `source-v21`. No temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Pack-driven knowledge, coverage, docs and queue tools (T-DATA-037)

The seventh content-pack slice moves the remaining tools onto the pack declarations; it is tools only and changes no loader, engine or data:
- **build-knowledge.** One `game/<pack>` entry per pack, titled with the pack `name`. Rule modules come from each pack's `DOCS/rules/<pack>/` prefix, transcript doc entries from `rules.transcripts` (titles built from the pack name, language and kind) plus the transcripts README, content docs from the pack's landing page, modules and transcripts (a pack without `rules` points at `DOCS/content-packs.md`), and a source's transcripts from its catalog game's transcripts of the matching kind. Provenance comes from pack-lib `packProvenancePath` and is optional for a homebrew pack: status from the record's `provisional` flag, no provenance file path and no `verified-by-provenance` relation. Source and asset games come from the source catalog (an artifact or game outside it fails). Records come from the declared files of non-library packs (never pack.json) and from extend results with data path `data/<pack>/pack.json`. Two temporary lists keep the output byte-identical until T-DATA-038: `LEGACY_MODE_GAMES` (the pre-pack inventory-mode game list, which still files Outbreak under Speedrunners) and `PRE_PACK_UNCATALOGUED` (`data/speedrunners/control-cards.json`). T-DATA-038 removed both (inventory modes now take their game from `modeOwner`, and the Speedrunners control cards are catalogued).
- **rules-coverage.** `buildRulesCoverage(root)` takes a rule's game from the pack whose `rules.prefix` starts its id (an undeclared prefix throws) and a mode's game from pack-lib `modeOwner`.
- **validate-docs.** Pack registry errors are failures. Every `DOCS/rules/<dir>/` except `transcripts` must be a pack with `rules` (`DOCS/rules/<dir>/ is not a pack with rules.prefix; …`); rule ids match `[A-Z]{2,4}-[A-Z]+-\d{3}`, an undeclared prefix is reported, and a declared prefix of another pack keeps the wrong-game-prefix message; every pack with `rules` needs its landing page linking its modules.
- **task-lib.** `ProducerContext.packs()` reads every pack.json through the input reader, so the descriptors are queue inputs. Data files are the declared files of every non-homebrew pack (library packs included, so `spec/data/shared/behaviours.json` stays an input); verify-record skips library packs and homebrew packs get no items. `recordFile` uses the declared file of the record's collection (a mode held by the pack's `mode` file resolves there; implement-mode now uses it too) and `RECORD_COLLECTIONS` is derived from pack-lib `COLLECTION_KIND`. Rule headings and gate markers accept any `[A-Z]{2,4}` prefix; a module's game is the pack owning its `DOCS/rules/<pack>/` directory, whose `rules.prefix` its rule ids must carry. `opGame` uses `packByRulePrefix`, and `buildQueue` throws when an item's game is not a pack. `ENGINE_TOUCHES` keeps the `spec/data/<game>` directory, which covers the pack's pack.json.
- **pack-lib.** `RULE_PREFIX` and `rulePrefixPattern(registry)` (the open prefix group and its membership check). The tools' rule-id regexes and the rule-id schema patterns keep literal `[A-Z]{2,4}` prefixes; a pack-lib test pins each one to `RULE_PREFIX` and to pack.schema.json `rules.prefix`.

Tests: `tools/validate-docs.test.ts` (fixture repositories with pack.json files; a three-letter `NEO` prefix pack; misfiled and undeclared prefixes; rules directories without a rules pack; missing landing pages; undecodable packs), `tools/rules-coverage.test.ts` (rule and mode games from the packs; a three-letter prefix fixture; an undeclared prefix throws), `tools/work-queue.test.ts` "content packs (T-DATA-037)" (pack.json inputs and staleness; declared files only, homebrew and library packs skipped; declared file names and a provisional mode file; mode-file touches; three-letter rule and op games; failure modes), `tools/pack-lib.test.ts` (`rulePrefixPattern`; every literal rule-id prefix in the tools and schemas matches `RULE_PREFIX` and `rules.prefix`). `tools/task-fixture.ts` gives the fixture Speedrunners pack `rules.prefix` SR.

Knowledge (catalog, relations, coverage) is byte-identical. The only generated diff is `tasks/queue.json`: inputs gain the three pack.json files, and `implement-mode:speedrunners` touches `spec/data/speedrunners/mode.json` instead of `modes.json` (the mode lives in mode.json). The validation manifest, every golden (including `golden/loader-characterization.json`) and the 22 frozen fixture files are unchanged, and `rulesVersion` stays `source-v21`. Tools only, so no mirror test changes and no temporary mirror gap; T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

## Content packs wave close-out (T-DATA-041)

The content-pack wave (data-driven plan Phase 3, ADR-0028; T-DATA-030…040) is closed with no temporary mirror gap. This section is the ledger summary; the per-slice sections above stay the detailed record.
- **Mirrored (Go / TS, same steps and messages).** `DecodePack`/`decodePack`, `PackLoadOrder`/`packLoadOrder`, `PackCollections`/`PACK_COLLECTIONS`, `ComposePacks`/`composePacks`, `mergePatch`, the manifest gate and pack source (`openPackSource`/`PackSource`, v1 pack.json guard on), `ResolvePacks`/`resolvePacks`, `LoadThreatsFrom`/`loadThreatsFrom`, `behaviourLibrary` and `expandRecordRefs` beside the kept `loadBehaviours`/`parseBehaviours`, and the public loaders `Load`/`loadGameData`, `LoadMode`/`loadMode`, `LoadThreats`/`loadThreats` and `LoadRegression`/`loadRegression` with unchanged signatures. `domain.Expansion` / `Expansion = PackId` is an open pack id.
- **Shared, hand-authored evidence.** `golden/loader-characterization.json` (T-DATA-030, byte-identical through the whole wave), `golden/pack-composition.json` (34 cases: 5 load-order cases in T-DATA-031, 29 composition cases appended in T-DATA-033) and `golden/pack-loader-cases.json` (23 cases, T-DATA-035), all hand-authored and frozen once their slice landed. Every other file under `golden/`, the 22 frozen `provisional-v1` files and `rulesVersion` `source-v21` are unchanged.
- **Shared, not mirrored (tools).** `tools/pack-lib.ts` (structure, records and materialization phases, `manifestEntries`), pack-driven validate-spec, ops-lib, build-knowledge, rules-coverage, validate-docs and task-lib, `tools/packs.ts`, `scaffold.ts pack`/`pack-file`, the `pack-file:` queue producer, fail-closed `promote.ts apply`, and the block editor's `/api/packs`. No mirror reads them at runtime.
- **Generated diffs over the wave.** `spec/validation/manifest.json` became v2 (T-DATA-036; schema hashes only in T-DATA-032); knowledge gained the content-packs doc (T-DATA-031) and the two justified corrections of T-DATA-038; `tasks/queue.json` changed the `DOCS/registry.json` input sha256 (T-DATA-031), gained pack.json inputs (T-DATA-037) and the two `pack-file:` items with their renamed blockers (T-DATA-039).
- **Open follow-ups, none a mirror gap.** T-DATA-042 (homebrew demo pack, both mirrors' homebrew-pack test; landed, section below), T-DATA-043 (`override`/`remove` patches), T-DATA-045 (pack-scoped layouts and the editor overrides file), T-DATA-046 (per-pack transcript profiles), T-DATA-047 (fold `mode.json` into `modes.json`) and T-DATA-049 (homebrew game entries in knowledge, found by T-DATA-042). T-DATA-015, T-DATA-016 and T-DATA-025 are unchanged.

Docs only: no code, data, schema, golden, manifest or knowledge change.

## Homebrew demo pack `neon-heist` (T-DATA-042)

The data-driven plan's Phase 6 proof: a homebrew pack built with the Phase 3 tools only (`bun tools/scaffold.ts pack neon-heist --kind homebrew --depends speedrunners`, then `pack-file neon-heist modes`, `behaviours` and `cards`), with **no engine, loader or tool diff**. `git diff --stat` over `impl` and `tools`, excluding `*_test.go`, `*.test.ts` and `impl/ts/test`, lists two files only: the test-only Playwright spec `tools/block-editor/e2e/block-editor.pw.ts`, which pins the `/api/packs` id list and the action-card editor's group and Expansion option labels (`.pw.ts` matches none of the gate's exclusions), and the editor's operator doc `tools/block-editor/README.md`. No engine, loader or tool source changed. The worked example is in [content packs](content-packs.md#worked-example-the-neon-heist-homebrew-pack).
- **Data (shared by both mirrors).** `spec/data/neon-heist/`: `pack.json` (homebrew, `dependsOn: [speedrunners]`, `defaultMode: neon-heist-run`, one `extend` of `data-haven` into `neon-heist-data-vault`), `modes.json` (`neon-heist-run`, plays `[speedrunners, neon-heist]`), `behaviours.json` (`neon-heist-payout`, card surface, the implemented `gain-bonus` op on its default `on-play` trigger, deliberately not `on-icebreak`, which would forbid a suspending `underControl` node on the Speedrunners blocks it plays beside until T-DATA-024), `action-cards.json` (`neon-heist-payday`, which uses it) and a README. Everything is provisional.
- **Mirrored tests.** `TestHomebrewPackLoadsWithoutEngineChanges` (`internal/engine/homebrew_pack_test.go`) and "homebrew pack loads without engine changes" (`impl/ts/test/homebrew-pack.test.ts`) both check the same things on the canonical data. `LoadMode("neon-heist", "neon-heist-run")` has 26 blocks, including `neon-heist-data-vault` with expansion `neon-heist`, and has Payday with its expanded effect `{gain-bonus, 2}` (default `on-play`). `LoadDefault("neon-heist")` selects the same mode. `NewGame` accepts it with `AllowProvisional` / `allowProvisional`; strict construction rejects it with "unsupported block placement effects in official content", as it rejects `speedrunners-quick-match`, so the mode being provisional is not enough on its own (both tests assert this). Payday's `on-play` effect resolves to one `gain-bonus` of 2. `LoadDefault("speedrunners")` and `LoadMode("neon-heist", "speedrunners-quick-match")` have no `neon-heist-*` record and 25 blocks. `TestCanonicalPackClosures` and its TS twin now list the fourth pack (closure [shared, speedrunners, neon-heist], kind homebrew).
- **Tool tests updated for the fourth pack (expectations only).** pack-lib (registry lookups, materialized modes, the v2 entries with neon-heist's 22 files), packs CLI (list, `4 packs, no pack errors`), the editor's `/api/packs` listing and its Playwright case (`e2e/block-editor.pw.ts`, where the action-card editor now shows an empty Neon Heist source group and offers it as an Expansion option, because the pack declares a cards file; the block editor does not list it), and the pack-smoke rehearsal, which now copies the tree without `spec/data/neon-heist/` and scaffolds it again. ops-lib needed no change, because no card in the new play set has an `on-icebreak` effect.
- **Generated diffs.** `spec/validation/manifest.json` gains the `neon-heist` entry. `spec/knowledge` gains `game/neon-heist`, `block/neon-heist-data-vault`, `mode/neon-heist-run` and `action-card/neon-heist-payday` with their relations, plus the `game:neon-heist` taxonomy tag. `tasks/queue.json` gains the input `spec/data/neon-heist/pack.json` only, with no new item. Every golden (including `golden/loader-characterization.json`), the 22 frozen fixture files and `spec/engine/ops.json` are unchanged, and `rulesVersion` stays `source-v21`. No temporary mirror gap. Follow-up T-DATA-049: `tools/build-knowledge.ts` labels `game/neon-heist` `cataloged` with `README.md` / `spec/inventory.json` refs, as for every pack.

## Cleaner A controlled placement

SR-BOARD-023/SR-PAWN-010/T-RULES-049 add the bilingual Cleaner (A) block, pawn and control card on the existing place-controlled-pawn, defense and space-arrow contracts. No engine branch or schema symbol is added. Both mirrors load the same non-provisional records: five spaces, all-open edges, high ICE 6 at V3, no bonus fragment, unshielded defense faces 1 and 2 on separate spaces, arrows from face 1 into the home and from face 2 into the upper-right space, and one classless pawn with card-activated movement, two-skull card Delete and Add-on/Weapon/Armor slots.

Eight equivalent tests per mirror and golden/cleaner-a.json compare snapshots, options, views and ordered events through Search, placement, capture, defense override, both arrow rejections, attachment refund and same-controller retention, missing-piece rollback and last-marker victory. Sandbox replay, Undo and reset, and editor save/load of the target, use the same options. Source protocol/checksum at that delivery was v22/cleaner-a-placement. The next printed tile after Cleaner A was Armament Research. No official mode is accepted.

## Armament Research and Drone Hulk

SR-BOARD-024/SR-PAWN-011/T-RULES-050 add the bilingual Armament Research block and the Drone Hulk pawn and control card on the existing place-controlled-pawn, hand-size, black-ICE and hex-movement contracts. No engine branch or schema symbol is added. Both mirrors load the same non-provisional records: two spaces, entrances only at E3 and E6, black ICE 6 at V2, no bonus fragment, hand-size −1 on the smaller circle, and one Drone with a Module slot, exact ICE 5, once-per-turn hex movement, four-skull card Delete and shielded defense 1–5 / unshielded 6. Paid card movement remains available after the native marker is spent.

Eight equivalent tests per mirror and golden/armament-research.json compare snapshots, options, views and ordered events through Search, the two legal rotations, capture, the hand-size space, hex movement, four-skull Delete, Module refund and same-controller retention, missing-piece rollback and last-marker victory. Sandbox replay, Undo and reset, and editor save/load of the target, use the same options. Source protocol/checksum at that delivery was v23/armament-research. The next printed tile after Armament Research was Cleaner C. No official mode is accepted.

## Cleaner C controlled placement

SR-BOARD-025/SR-PAWN-012/T-RULES-051 add the bilingual Cleaner (C) block, pawn and control card on the existing place-controlled-pawn, hand-size, defense and space-arrow contracts. No engine branch or schema symbol is added. Both mirrors load the same non-provisional records: five spaces, all-open edges, high ICE 6 at V6, one V1 bonus fragment, hand-size −1, unshielded defense face 2, arrows from face 2 into the upper-left space and from the hand into the right space, and one classless pawn with card-activated movement, two-skull card Delete and Add-on/Weapon/Armor slots. The in-space white die is defense.

Eight equivalent tests per mirror and golden/cleaner-c.json compare snapshots, options, views and ordered events through Search, placement, capture, the hand limit, the defense face, both arrow rejections, attachment refund and same-controller retention, missing-piece rollback and last-marker victory. The Test Lab path uses the same options. `python -m hexvision brief --tile <asset>` prints the review hint and overlay used before promotion. Source protocol/checksum at that delivery was v24/cleaner-c. The next printed tile after Cleaner C was Cleaner D. No official mode is accepted.

## Cleaner D controlled placement

SR-BOARD-026/SR-PAWN-013/T-RULES-052 add the bilingual Cleaner (D) block, pawn and control card on the existing place-controlled-pawn, defense, attack-space and space-arrow contracts. No engine branch or schema symbol is added. Both mirrors load the same non-provisional records: five spaces, all-open edges, high ICE 6 at V2, bonus fragments at V1/V3/V5/V6, unshielded defense face 1, attack +1 on the skull space, arrows from the skull into the upper-left space and from the home into the right space, and one classless pawn with card-activated movement, one-skull card Delete and Add-on/Weapon/Armor slots. The in-space white die is defense. The corner die is not a bonus fragment.

Eight equivalent tests per mirror and golden/cleaner-d.json compare snapshots, options, views and ordered events through Search, placement, capture, the defense face, the extra skull, both arrow rejections, attachment refund and same-controller retention, missing-piece rollback and last-marker victory. The Test Lab path uses the same options. `python -m hexvision brief --tile <asset>` is the review hint used before promotion. Source protocol/checksum advances to v25/cleaner-d. Older source traces reject. Current source evidence refreshes because the added block changes the pile shuffle. The 22 frozen fixture files stay unchanged. The next printed tile is Freeside. No official mode is accepted.

## Mirror divergence closure (T-DATA-015, T-DATA-016)

TS `firstOpenSpace` is now a single exported helper in `movement.ts` used by movement and `place-pawn`; the old `effects.ts` copy only added a `blockSpace` filter that could never fail. Both mirrors take the first space in printed block order that `CanEndOn`/`canEndOn` allows, and the moving pawn does not count against capacity (SR-PAWN-011). Controlled placement reports three shared guards in the same order: no block at the coordinate, then unknown rules/block/owner/pawn, then a missing or ambiguous matching space or control card. `GainPawnControl`/`gainPawnControl` rejects an unsupported control-marker effect before a duplicate allocation. TS op predicates and validators treat an empty `target` as absent, as Go does; numeric zero cannot be authored as content (node and catalog zero-value rejection). `golden/mirror-divergences.json` and `mirror-divergences.test.ts` / `mirror_divergences_test.go` pin each guard. No temporary mirror gap remains for these items; the three `knownDivergence` notes are removed from the ops catalog. Every other golden, the frozen fixtures and `rulesVersion` are unchanged.

## Player-count message and Search response honesty (T-DATA-025)

Go now reports an in-range player count missing from `allowedPlayerCounts` with the TS wording, `mode "<id>" supports player counts <list>, got <n>` (list joined with `, `). The odd-team cases in `threats_test.go` and `threats.test.ts` assert the full message, so the T-DATA-025 message gap is closed. Separately, `SearchPlacementResponses` / `searchPlacementResponses` offer no `place:*` response when the revealed tile's placement effect is not search-eligible (`SupportsSearchBlockEffect` / `supportsSearchBlockEffect`), because `ResolveSearchPlacement` / `resolveSearchPlacement` rejects every such response; the pending tile, the paid activation and the rejection message are unchanged (SR-BOARD-005). `TestSourceSearchUnsupportedDefinitionKeepsPendingTile` and its TS twin assert the empty list. No golden, frozen fixture, manifest or `rulesVersion` changes.

## Freeside additional control marker (T-RULES-053)

Both mirrors register op `place-additional-control-marker` (`op_place_additional_control_marker.go` / `op-place-additional-control-marker.ts`) on the block surface, `underControl` only, with validator `ValidateExtraControlMarker` / `validateExtraControlMarker` second in the shared constructor order. Resolution `extra-control-marker` adds `amount` (exactly 1) to `PlacedBlock.ExtraMarkers` / `extraMarkers` and the controller's placed markers, emits `control-marker-placed` with element `block`, and checks victory. Icebreak takeover returns `1 + extraMarkers` to the previous owner and clears the count; `ControlMarkerAllocations` / `controlMarkerAllocations` report `1 + extraMarkers`. Snapshots and player views carry `extraMarkers` only when non-zero, so no earlier snapshot shape changes. `freeside_test.go` and `freeside.test.ts` hold five twin tests against `golden/freeside.json`. Adding the tile changes every seeded block pile and later setup-dependent rolls; those goldens were refreshed and checked to differ only in piles, rolls drawn after setup and `loader-characterization.json` block lists. The op characterization harness reseeds its RNG (seed 3) after setup in both mirrors so its dice rows no longer depend on the data. No temporary mirror gap.

## Financial Sector block control card (T-RULES-054)

Both mirrors register op `gain-control-card` (`op_gain_control_card.go` / `op-gain-control-card.ts`) on the block surface, `underControl` only; the card-surface kind stays reserved. Validator `ValidateBlockControlCard` / `validateBlockControlCard` runs second in the shared constructor order and rejects other timing, any amount, target, scope, threshold or option, and content without exactly one control card whose subject is the block. Resolution `block-control-card` moves that card to the block controller's control zone and emits `control-changed` with element `control-card` (no `fromOwnerId` when it came from common); on error neither mirror returns a resolution. `ControlCard.HandSize` / `handSize` is summed over held cards by `ControlCardHandSize` / `controlCardHandSize` into `HandSizeProfile.ControlCards` / `controlCards` (omitted when zero in both). `financial_sector_test.go` and `financial-sector.test.ts` hold five twin tests against `golden/financial-sector.json`. No temporary mirror gap.

## Google ex Machina control-card phase surface (T-RULES-055)

Both mirrors add op surface `control-card-phase` (`OpSurfaceControlCardPhase` / `"control-card-phase"`, catalog surface with schema kind `control-card.schema.json#/properties/phaseEffects/items/properties/kind/const`). `ControlCard.PhaseEffects` / `phaseEffects` is validated at construction by `ValidateControlCardPhaseEffects` / `validateControlCardPhaseEffects` (one optional `begin-turn` effect on a block card with a bound op). `ControlCardPhaseEffects` / `controlCardPhaseEffects` queue `PendingEffect{source:"control-card", cardId, pawnId:""}` for the current player's held cards after native pawn effects; the drain checks `ControlCardPhaseSourceAvailable` / `controlCardPhaseSourceAvailable`, and `resolveOpChoice` routes the choice to the shell `ResolveControlCardPhase` / `resolveControlCardPhase`. Op `search-action-deck` (`op_search_action_deck.go` / `op-search-action-deck.ts`) opens choice `search-deck`; responses are `skip` then `search` with each distinct deck card id in sorted order. A search removes the first copy, appends it to the hand, shuffles the deck with the seeded RNG and emits `deck-searched` (with `cardRevealed` when the hand is face-up); both event redactors hide its card id from everyone but the holder, and the hand-delta reconciliation accepts it as the reported draw. `google_ex_machina_test.go` and `google-ex-machina.test.ts` hold six twin tests against `golden/google-ex-machina.json`. No temporary mirror gap.

## Bot and Cyberdeck Icebreaker gadgets (T-RULES-056)

Seven page-4 Gadgets are data on the existing `Attach.IcebreakerModifier` / `attach.icebreakerModifier` and hand modifier; no engine change. `icebreaker_gadgets_test.go` and `icebreaker-gadgets.test.ts` run the same three tests: printed records with hand penalty and paid counters, Bot faces that add a success face without Black ICE, and Cyberdeck plus dice whose black dice eliminate the attacker on a miss.

## Cyborg rolled-movement add-ons (T-RULES-057)

Bionic Implant and Cyber Brain are data on the shared granted-movement path (`EffectiveMovementOptions` / `effectiveMovementOptions`); no engine change. `cyborg_movement_test.go` and `cyborg-movement.test.ts` run the same two tests: printed records with the granted option, and the seeded once-per-turn roll without a card.

## Printed Armor defense rows (T-RULES-058)

Six page-6 Armor cards are data on the shared `EffectiveDefenseDice` / `effectiveDefenseDice` override, granted-movement options and ability removal; no engine change. `printed_armor_test.go` and `printed-armor.test.ts` run the same three tests: records and defense rows, Prosthesis/Walker once-per-turn movement, and Coffin cancelling Icebreaker and Delete.

## Hazard add-ons that clear hands and attachments (T-RULES-059)

Both mirrors register ops `discard-all-hands` (`op_discard_all_hands.go` / `op-discard-all-hands.ts`) and `discard-all-attachments` (`op_discard_all_attachments.go` / `op-discard-all-attachments.ts`) on the attach-phase surface, begin-turn only. Events are `card-discarded` with `playerId` for hands and `pawnId` for attachments. `op_discard_all_*_test.go` and `op-discard-all-*.test.ts` share catalog vectors, a behaviour test with the printed record, and `golden/op-discard-all-hands.json` / `golden/op-discard-all-attachments.json`.

## Tsar Bomba Cybernet-wide attack (T-RULES-060)

Both mirrors register op `attack-cybernet` (`op_attack_cybernet.go` / `op-attack-cybernet.ts`) on the attach-phase surface, begin-turn only. It discards the source, draws one `AttackRoll` / `attackRoll` of `amount` skulls, emits `roll` (player, card, roll), checks every known pawn with `DefenseProfile` / `defenseProfile` and `Defeats` / `defeats`, refuses when a defeated pawn has a prevention card, then eliminates the defeated pawns in board order. `op_attack_cybernet_test.go` and `op-attack-cybernet.test.ts` share vectors, the behaviour and refusal tests and `golden/op-attack-cybernet.json`.

## Rods from God chosen-block attack (T-RULES-061)

Both mirrors register op `attack-chosen-block` (`op_attack_chosen_block.go` / `op-attack-chosen-block.ts`) with choice `attack-block`: `attackBlockResponses` lists one `attack` per placed block in board order with its `coord`, and `resolveAttackBlock` rejects other options, a missing or empty coordinate, a space or cards, then discards the source and calls `phaseAreaAttack` (shared with `attack-cybernet`). `op_attack_chosen_block_test.go` and `op-attack-chosen-block.test.ts` share vectors, the offer/rejection/attack test and `golden/op-attack-chosen-block.json`.

## Cardboard Box Delete immunity (T-RULES-062)

Both mirrors carry `Attach.DeleteImmune` / `attach.deleteImmune` and check it with `DeleteImmune` / `deleteImmune` right after the co-location check in `Delete` / `deleteAbility` and for each target of `DeleteMulti` / `deleteMulti`, with the same error text. `cardboard_box_test.go` and `cardboard-box.test.ts` run the same two tests.

## Berserker free Delete and beginning sacrifice (T-RULES-063)

Both mirrors register op `sacrifice-attached-pawn` (`op_sacrifice_attached_pawn.go` / `op-sacrifice-attached-pawn.ts`) for the begin-turn kind `sacrifice-self`, delegating to the shared phase sacrifice (`sacrificePhasePawn` / `sacrifice`). `op_sacrifice_attached_pawn_test.go` and `op-sacrifice-attached-pawn.test.ts` share vectors, the record and free-Delete test, the sacrifice test and `golden/op-sacrifice-attached-pawn.json`. Test fixtures take a physical card with `hazardDeckTake` / `pullCard` (`impl/ts/test/physical-card.ts`).

## Ghost in the Machine free Icebreaker (T-RULES-064)

Both mirrors add `AttachedFreeIcebreaker` / `attachedFreeIcebreaker`. `checkIcebreaker` takes a `free` flag: the public `IcebreakBlock` / `IcebreakPawn` (`icebreakBlock` / `icebreakPawn` with `free` defaulting true) are the free path, and `PlayIcebreakBlock` / `PlayIcebreakPawn` pass false. Options append the free action after the Icebreaker cards, action validation accepts the attachment source, and `freeAbilityProvider` / `provider` now find once-per-turn `abilityUses` for Icebreaker as well as Delete. `ghost_in_the_machine_test.go` and `ghost-in-the-machine.test.ts` run the same two tests.

## Black Cube skips the beginning phase (T-RULES-065)

Both mirrors carry `Attach.SkipsBeginningPhase` / `attach.skipsBeginningPhase`. In `AdvancePhase` / `advancePhase`, the beginning branch checks `SkipsBeginningPhase` / `skipsBeginningPhase` (any attached card on a pawn the current player controls) and sets the action phase without calling `StartPhaseEffects` / `startPhaseEffects`. `black_cube_test.go` and `black-cube.test.ts` run the same two tests. The record is provisional pending the T-RULES-065 marker ruling.

## Navi adjacent-block Icebreaker (T-RULES-066)

Both mirrors carry `Attach.IcebreakAdjacent` / `attach.icebreakAdjacent`. `icebreakBlockWithPayment` / `icebreakBlock` accept a neighbouring target coordinate when `IcebreaksAdjacent` / `icebreaksAdjacent` holds, and then pass an empty space id to the space ICE modifier. Options list the pawn's own block, then the six neighbours in direction order. `navi_test.go` and `navi.test.ts` run the same two tests.

## Kamikaze sacrifice attack (T-RULES-067)

Both mirrors carry `Attach.SacrificeAttack` / `attach.sacrificeAttack` and the action `activate-attachment` (`ActActivateAttachment`). `sacrifice_attack.go` / `sacrifice-attack.ts` define `SacrificeAttackCard` / `sacrificeAttackCard` and `ActivateSacrificeAttack` / `activateSacrificeAttack`. These refuse a missing card, another player's pawn and a sacrificed pawn with prevention cards, then eliminate the pawn by sacrifice and call `phaseAreaAttack` on its block. Its refusal text now names any area attack. Options list each activatable attachment after the Delete options. `kamikaze_test.go` and `kamikaze.test.ts` pin the same seeded roll [4,3] and events. The record is provisional pending T-RULES-067.

## Player-ordered phase effects (T-RULES-068, ADR-0029)

Both mirrors drop phase effects whose source left play, then open `PhaseOrderChoiceKind` / `PHASE_ORDER_CHOICE_KIND` (`phase-order`) when two or more remain and the head is not `chosen`. The choice id is `<turn>:<phase>:order:<remaining>`, and its responses come from `PhaseOrderResponses` / `phaseOrderResponses` in queue order. `ResolvePhaseOrder` / `resolvePhaseOrder` move the answer to the front with `chosen` set and resume the drain. `TestPhaseOrderChoice` and "phase effects: the active player orders simultaneous effects" mirror each other, as do the updated Gynoid combined-effect assertions.

Both mirrors also drop the strict native-phase gate from `ValidatePawnPhaseEffects` / `validatePawnPhaseEffects`; the Gynoid strict-construction tests now expect success.

## Card gate readings (ADR-0030)

Both mirrors cap the `discard-cards` choice amount at the hand size when the choice opens (`op_discard_cards.go` / `op-discard-cards.ts`) and drop the start-time shortfall refusal. Canonical Jetpack data sets `threatMode: normal-movement`; the unset-mode tests now set the mode to empty explicitly. `TestPhaseInsiderTradingShortfallDiscardsWhatRemains` mirrors "phase cards: an underfilled mandatory discard pays with every card in hand". Black Cube and Kamikaze record tests no longer expect `provisional`.

## Cumulative free badges (ADR-0031)

`freeAbilityProviders` / `providers` list the native source first, then attached badge cards in order; `freeAbilityProvider` / `provider` return the first unspent one. `AbilityUseSpent` / `abilityUseSpent` are true only when every source is spent, and `SpendAbilityUse` / `spendAbilityUse` spend the first unspent source. `DeleteActivationOptions` / `deleteActivationOptions` offer the free route while `FreeActivators > 0`. `TestPrintedDeleteFreeBadgesAreCumulative` mirrors "printed Delete: native strength adds to printed attachments and free badges are cumulative".

## Deja Vu (T-RULES-070, SR-CARD-031)

Op `activate-block-effect` lives in `op_activate_block_effect.go` / `op-activate-block-effect.ts` and calls `ApplyBlockEffectForTrigger` / `applyBlockEffectForTrigger` with the in-Cybernet trigger after `discardPhaseSource` / `discardSource`. `phaseDecisionPending` / `decisionPending` pause the drain. `BeginBlockDiscards` / `beginBlockDiscards` and `BeginBlockSacrifices` / `beginBlockSacrifices` no longer refuse a pending phase, and their answers call `ResumePhaseEffects` / `resumePhaseEffects`. The Go and TS tests share golden/op-activate-block-effect.json.

## Spammer (T-RULES-015, ADR-0032)

Op `ban-target-add-ons` lives in `op_ban_target_add_ons.go` / `op-ban-target-add-ons.ts` (card and card-attach surfaces, `on-attach`). `PawnOnBoard.AddOnsBanned` / `addOnsBanned` is set by the op, serialized in snapshots and player views only when true, and checked in `attachToPawnElementWithEvents` / `attachToPawnElement` against cards of type `add-on`. `SupportsAttachmentTiming` / `supportsAttachmentTiming` accept it like `gain-target-control`. The Go and TS tests mirror each other by name.

## Starting-player roll (T-RULES-022, ADR-0033)

`RollStartingPlayer` / `rollStartingPlayer` and `StartingSeatOrder` / `startingSeatOrder` live in `starting_player.go` / `starting-player.ts`. `TestStartingPlayerHighestRollStarts` and `TestStartingPlayerTiedHighRerollsAmongTied` mirror the two tests in `starting-player.test.ts`, with identical rounds for seeds 42 and 1. `Config.RollStartingPlayer` / `rollStartingPlayer` runs the roll inside `NewGame` / `newGame` and stores `GameState.StartingRoll` / `startingRoll`, snapshotted after `eliminated`; `TestNewGameRollsTheStartingPlayerBeforeSetup` and `TestOfficialSetupAccountsForEveryComponent` mirror the `newGame rolls the starting player before setup` and `official setup accounts for every component` tests.

## Elimination prevention readings (T-RULES-010, ADR-0034)

`offerEliminationPrevention` returns false for a sacrifice in both mirrors; EMP sacrifice options, Kamikaze and sacrifice-and-draw no longer refuse a protected pawn. `phaseAreaAttack` lets one protected casualty open its decision and refuses two or more. `TestPreventionSacrificeIsNotPrevented`, `TestOpAttackCybernetProtectedCasualtyDecides` and `TestEMPRetainedOnlyControllerIsSkippedAndProtectedCandidates` mirror "a sacrifice is not offered prevention", "the protected casualty decides, pausing the phase until answered" and "protected pawns are ordinary sacrifice candidates". This supersedes the earlier note that Dummy remains provisional under PREVENTION-SACRIFICE and PREVENTION-SIMULTANEOUS.

## Block attachment geometry (T-RULES-013, ADR-0035)

`BlockAttachmentSides` / `blockAttachmentSides`, `BlockAttachmentSpaceID` / `blockAttachmentSpaceId` and `placedBlockDef` live in `block_attachment_space.go` / `block-attachment-space.ts`. `Attachment.Side` / `side` is snapshotted only when set. `Cybernet.Occupied` / `occupied` also counts covered cells. `SpaceCapacityAt`, `StepTargets` and `firstOpenSpace` read the extended block. `AttachToBlock` / `attachToBlock` take the side and resolve on-attach effects through the card surface; the place-pawn op uses the added space. `TestSourceBlockAttachmentNeedsAFreeSide` and `TestGentlemanLoserAttachesToASideAndPlacesCracker` mirror "a block attachment needs a free side with a space" and "Gentleman Loser attaches to a side and places Cracker".

## ChatsuBo and Automata (T-RULES-071)

ChatsuBo, the Automata pawn and `automata-control` are shared data; no engine code is new. `TestChatsuBoAndAutomataPrintedRecords` and `TestChatsuBoPlacesAutomataOnTheAddedSpace` mirror "ChatsuBo and Automata: printed records" and "ChatsuBo: places Automata on the added space under the player's control".

## Cracker (SR-PAWN-015)

`IcebreakerModifier.OpponentBlockRollDice` / `opponentBlockRollDice` is summed with the other modifiers and added to a block Icebreaker roll only when another player controls the block. `TestCrackerPrintedRecord` and `TestCrackerAddsADieOnlyAgainstAnotherPlayersBlock` mirror the two tests in `cracker.test.ts`.

## Hacktivism marker sacrifice (T-RULES-006, ADR-0039)

`marker_sacrifices.go` / `marker-sacrifices.ts` implement `return-control-marker` on the shared `pendingBlockSacrifices` batch with `kind: "marker"`, per-decision `candidateMarkerIds`/`markerId` and the `marker-sacrifice-selected` event; `placedMarkerIds` / `PlacedMarkerIDs` list block and control-card locations in allocation order. Both mirrors reject the `underControl` trigger, return the chosen marker after the whole batch revalidates, keep a block controlled while an extra marker remains and deploy threats afterwards. `hacktivism_test.go` / `hacktivism.test.ts` mirror each other. Strict official construction no longer meets an unsupported printed placement effect; the readiness tests keep that gate covered with a synthetic block. There is no temporary Go/TS gap.

## EMP sacrifice order and retained pawns (T-RULES-029, ADR-0040)

`BeginBlockSacrifices` / `beginBlockSacrifices` skip an affected player with no pawn in the Cybernet instead of rejecting the placement, and `ValidateBlockSacrifices` / `validateBlockSacrifices` no longer refuse strict official bundles. `TestEMPRetainedOnlyControllerIsSkippedAndProtectedCandidates` and `TestEMPMalformedDescriptorsAndOfficialConstruction` mirror their TS twins. Electromagnetic Pulse is no longer provisional. There is no temporary Go/TS gap.

## Sprawl short hands (T-RULES-026, ADR-0041)

`BeginBlockDiscards` / `beginBlockDiscards` cap each player's amount at their hand size and skip an empty hand instead of rejecting the placement. `TestSprawlShortHandsDiscardWhatTheyHave` and the Drone Probe empty-hand test mirror their TS twins. Sprawl is no longer provisional. There is no temporary Go/TS gap.

## Bonus reserve shortfall (T-RULES-030, T-RULES-031, T-RULES-047, ADR-0042)

`AvailableBonusCounters` / `availableBonusCounters` (bonus_pool.go / bonus-pool.ts) replace `RequireBonusReserve` / `requireBonusReserve` and cap every allocation at the reserve; `GrantBonusCounters` / `grantBonusCounters` return the amount given. `DetectBonusIconsAfterPlacement` / `detectBonusIconsAfterPlacement` fund new icons in creation order and drop the ones the reserve cannot fund; `PlaceBlockBonus` / `placeBlockBonus` places no counter at an empty reserve; `gain-bonus-all-players` grants from the active player in turn order; `for-each` no longer pre-sums demand. Both mirrors drop the strict official gates in `ValidateGlobalBonusEffect` / `validateGlobalBonusEffect` and `ValidateBlockBonus` / `validateBlockBonus`. Copyleft, Arms Industry, op-choice, op-optional and op-for-each tests mirror their TS twins, and `golden/op-for-each.json` records the partial payment. Copyleft and Arms Industry are no longer provisional. There is no temporary Go/TS gap.

## Antro scope, stop and threat order (T-RULES-027, ADR-0043)

`SpaceStopError` / `spaceStopError` (space_effects.go / space-effects.ts) no longer reject a stop on a block with a live threat; they still reject while a public attack roll is unassigned. The stop opens the space-discard choice first and the threat combat it awakened continues afterwards. `ValidateSpaceEffects` / `validateSpaceEffects` accept typed effect spaces in strict official content and reject only an untyped one. `TestAntroHexStoppingAndThreatAfterSpaceChoice` and `TestAntroMalformedIdentityRollbackAndStrictOfficialAcceptance` mirror their TS twins. Antro is no longer provisional. There is no temporary Go/TS gap.

## Official Speedrunners mode (ADR-0044, ADR-0045)

`OfficialBundle` (official_bundle.go) / `officialBundle` (official-bundle.ts) compose the official match: accepted records, without unsourced pilot records, refusing a printed record that is still provisional. `NewGame` / `newGame` apply it to a non-provisional mode. `TestOfficialBundleIsThePrintedInventory` / "official bundle: the official mode starts from exactly the printed inventory" and `TestOfficialBundleRefusesUnacceptedPrintedContent` / "official bundle: unaccepted printed content refuses the official mode" are twins. `BlockBonusPlaced` / `blockBonusPlaced` keep Deja Vu from re-placing Arms Industry's counter (`TestOpActivateBlockEffectDejaVuOnASpentBlockCounter` / "op activate-block-effect: Deja Vu on a spent block counter adds nothing"). The TS snapshot now writes a pending effect's `chosen` mark, as Go did (`TestPhaseOrderChosenEffectInSnapshot` / "phase effects: a chosen effect that suspends keeps its mark in the snapshot"). TS `discard-cards` leaves no amount for an empty hand, matching Go's `omitempty` ("phase cards: an underfilled mandatory discard pays with every card in hand"). There is no temporary Go/TS gap.

## Shadowraiders and its modes (ADR-0047, ADR-0048)

| Concept | Go (`internal/engine`) | TypeScript (`src/engine`) |
|---|---|---|
| Missions, objectives, tags | `missions.go` | `missions.ts` |
| Medals and reward pawns | `completed_missions.go` | `completed-missions.ts` |
| Mercenary hire | `mercenaries.go` | `mercenaries.ts` |
| Opening blocks, direction dice | `opening_blocks.go`, `cybernet_layouts.go` | `opening-blocks.ts`, `cybernet-layouts.ts` |
| Whole-board block effects | `board_effects.go`, one `op_<id>.go` each | `board-effects.ts`, one `op-<id>.ts` each |
| Automated rivals | `rival.go` | `rival.ts` |
| Team marker supply (`shareTeamMarkers`, `returnMarkers`) | `teams.go` | `teams.ts` |
| Win and loss conditions | `engine.go`, `rival.go` | `win.ts`, `rival.ts` |
| Rerolls (Arkadia) | `rerolls.go` | `rerolls.ts` |

Both mirrors run the same shared scenario files: `golden/shadowraiders-missions.json`
(missions, pawns, cards and opening blocks), `golden/board-effects.json` and
`golden/shadowraiders-modes.json` (layouts, Chaos, Outbreak and teams). The twins
are `TestShadowraidersMissions`, `TestShadowraidersPawnsAndCards`,
`TestShadowraidersOpeningBlocks`, `TestBoardEffectsSharedGolden`,
`TestStartingLayoutsAndTeams`, `TestChaos`, `TestOutbreak` and
`TestCyberRevolutionTeams` with the "shared golden" tests of
`shadowraiders-cards.test.ts`, `board-effects.test.ts` and
`shadowraiders-modes.test.ts`. The verify recipe also plays every mode to a
winner in both mirrors.

A completed mission stands in front of its player, outside the Cybernet, so
Hacktivism's sacrifice cannot take its markers (T-RULES-084;
`TestHacktivismLeavesCompletedMissions` / "Hacktivism: a completed mission
stands outside the Cybernet and keeps its markers"). There is no Go/TS gap.
