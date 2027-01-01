import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { BEHAVIOURS_PATH, behaviourErrors, BLOCK_VALIDATION_PATHS, checkOpsCatalog, EFFECT_SCHEMA_PATH, OPS_CATALOG_PATH, opsCatalogErrors, overlayReader, repoReader, subsetKeywordErrors, surfaceKinds, vocabularyErrors, zeroValuePaths } from "./ops-lib.ts";
import { COLLECTION_SCHEMA, readPackRegistry, type PackRegistry } from "./pack-lib.ts";
import type { Pack } from "../impl/ts/src/data/packs.ts";

const root = resolve(import.meta.dir, "..");
const base = repoReader(root);
const catalogText = base(OPS_CATALOG_PATH)!;
type Catalog = { ops: Array<Record<string, unknown> & { id: string }>; bindings: Array<Record<string, unknown> & { surface: string; kind: string }> };
const canonical = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Catalog problems after `edit` changes a fresh copy of the real catalog (and optional other files). */
function errorsAfter(edit: (catalog: Catalog) => void, files: Record<string, string | undefined> = {}): string[] {
  const catalog = JSON.parse(catalogText) as Catalog;
  edit(catalog);
  return checkOpsCatalog(overlayReader(base, { [OPS_CATALOG_PATH]: canonical(catalog), ...files }));
}
const op = (catalog: Catalog, id: string) => catalog.ops.find((entry) => entry.id === id)!;
const binding = (catalog: Catalog, kind: string) => catalog.bindings.find((entry) => entry.surface === "block" && entry.kind === kind)!;
const cardBinding = (catalog: Catalog, kind: string) => catalog.bindings.find((entry) => entry.surface === "card" && entry.kind === kind)!;

test("ops catalog: the repository catalog is consistent", () => {
  expect(opsCatalogErrors(root)).toEqual([]);
});

test("ops catalog: schema keywords outside the schema-lib subset are rejected", () => {
  expect(subsetKeywordErrors({ type: "object", additionalProperties: false, properties: { amount: { type: "integer", minimum: 1 } } })).toEqual([]);
  expect(subsetKeywordErrors({ type: "object", properties: { amount: { anyOf: [] } } })).toEqual(["$.properties.amount uses unsupported schema keyword anyOf"]);
  expect(subsetKeywordErrors({ type: "object", additionalProperties: { type: "string" } })).toEqual(["$ additionalProperties must be false when present"]);
  expect(subsetKeywordErrors({ oneOf: [{ type: "null" }, { exclusiveMinimum: 0 }] })).toEqual(["$.oneOf[1] uses unsupported schema keyword exclusiveMinimum"]);
});

test("ops catalog: formatting, order and shape are enforced", () => {
  expect(checkOpsCatalog(overlayReader(base, { [OPS_CATALOG_PATH]: JSON.stringify(JSON.parse(catalogText)) }))).toEqual([`${OPS_CATALOG_PATH}: is not canonically formatted (JSON.stringify(x, null, 2) plus newline)`]);
  expect(errorsAfter((catalog) => catalog.ops.reverse())).toContain(`${OPS_CATALOG_PATH}: ops must be sorted by id with unique ids`);
  expect(errorsAfter((catalog) => catalog.bindings.reverse())).toContain(`${OPS_CATALOG_PATH}: bindings must be sorted by surface then kind, one per (surface, kind)`);
  const attackPawnAt = (JSON.parse(catalogText) as Catalog).ops.findIndex((entry) => entry.id === "attack-pawn");
  expect(errorsAfter((catalog) => { op(catalog, "attack-pawn").status = "done"; })[0]).toContain(`$.ops[${attackPawnAt}].status must be one of`);
});

test("ops catalog: bindings must match the schema enum, surface triggers and catalogued ops", () => {
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.filter((entry) => !(entry.surface === "block" && entry.kind === "modify-ice")); })).toEqual([`${OPS_CATALOG_PATH}: surface block schema kind modify-ice has no binding`]);
  expect(errorsAfter((catalog) => { catalog.bindings.splice(catalog.bindings.findIndex((entry) => entry.surface === "card"), 0, { surface: "block", kind: "zz-invented", triggers: ["inCybernet"], disposition: "reserved" }); })).toEqual([`${OPS_CATALOG_PATH}: surface block binding zz-invented is not in its schema kinds`]);
  expect(errorsAfter((catalog) => { binding(catalog, "controller-core").triggers = ["on-play"]; })).toContain(`${OPS_CATALOG_PATH}: binding block/controller-core trigger on-play is not a block trigger`);
  expect(errorsAfter((catalog) => { binding(catalog, "area-attack").op = "missing-op"; })).toContain(`${OPS_CATALOG_PATH}: binding block/area-attack must name a catalogued op (got missing-op)`);
  expect(errorsAfter((catalog) => { binding(catalog, "custom").op = "area-attack"; })).toEqual([`${OPS_CATALOG_PATH}: binding block/custom is reserved and names op area-attack, which is implemented; a reserved binding may only name the planned op it will dispatch to`]);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").status = "planned"; })).toContain(`${OPS_CATALOG_PATH}: binding block/area-attack binds op area-attack, which is planned; only implemented or blocked ops can be bound`);
});

test("ops catalog: spec/data effects must sit on a bound slot and match their op params", () => {
  expect(errorsAfter((catalog) => { binding(catalog, "controller-core").triggers = ["inCybernet"]; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/blocks.json block clandestine-broadcast underControl effect kind controller-core is not bound on underControl`);
  const strict = errorsAfter((catalog) => { op(catalog, "attack-pawn").params = { type: "object", additionalProperties: false, properties: { amount: { type: "integer" } } }; });
  expect(strict).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/blocks.json block yakuza underControl does not match op attack-pawn params: $.scope is not allowed`);
  expect(errorsAfter((catalog) => { op(catalog, "attack-pawn").data = []; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/blocks.json block yakuza underControl uses op attack-pawn, whose data list omits yakuza`);
  const blocksPath = "spec/data/speedrunners/blocks.json";
  const legacyBlocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
  legacyBlocks.blocks.find((entry) => entry.id === "yakuza")!.effects = { underControl: "sp-hacktivism" };
  expect(errorsAfter(() => {}, { [blocksPath]: canonical(legacyBlocks) })).toContain(`${OPS_CATALOG_PATH}: ${blocksPath} block yakuza underControl is a legacy string-form effect id, rejected outside the provisional-v1 fixture`);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").params = { type: "object", not: {} }; })).toContain(`${OPS_CATALOG_PATH}: op area-attack params uses unsupported schema keyword not`);
});

test("ops catalog: card bindings must match both action-card schema kind sources", () => {
  // genericCardEffect.kind enum and cardEffect.oneOf[0].kind const are both card kinds.
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.filter((entry) => !(entry.surface === "card" && entry.kind === "draw-cards")); })).toEqual([`${OPS_CATALOG_PATH}: surface card schema kind draw-cards has no binding`]);
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.filter((entry) => !(entry.surface === "card" && entry.kind === "gain-target-control")); })).toEqual([
    `${OPS_CATALOG_PATH}: surface card schema kind gain-target-control has no binding`,
    `${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card virus effect 0 kind gain-target-control has no card binding`,
  ]);
  expect(errorsAfter((catalog) => { cardBinding(catalog, "place-pawn").triggers = ["underControl"]; })).toContain(`${OPS_CATALOG_PATH}: binding card/place-pawn trigger underControl is not a card trigger`);
  // No delegated binding remains (T-DATA-023); the rule is checked on the reconstructed pre-hook catalog.
  expect(errorsAfter((catalog) => { preCardAttachHook(catalog); delete cardBinding(catalog, "gain-target-control").owner; })).toEqual([`${OPS_CATALOG_PATH}: binding card/gain-target-control is delegated and must name its owner files`]);
  expect(errorsAfter((catalog) => { (catalog as unknown as { surfaces: Array<Record<string, unknown>> }).surfaces[1]!.defaultTrigger = "inCybernet"; })).toContain(`${OPS_CATALOG_PATH}: surface card default trigger inCybernet is not one of its triggers`);
});

test("ops catalog: spec/data card effects must sit on a bound trigger and match their op params", () => {
  expect(errorsAfter((catalog) => { cardBinding(catalog, "place-pawn").triggers = ["on-play"]; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 kind place-pawn is not bound on on-attach`);
  expect(errorsAfter((catalog) => { op(catalog, "place-pawn").data = []; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 uses op place-pawn, whose data list omits cracker`);
  const strict = errorsAfter((catalog) => { op(catalog, "place-pawn").params = { type: "object", additionalProperties: false, properties: { target: { type: "string" } } }; });
  expect(strict).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 does not match op place-pawn params: $.trigger is not allowed`);
  // The Virus effect is bound on on-attach only (T-DATA-023: card and card-attach bind it to gain-target-control).
  expect(errorsAfter((catalog) => { cardBinding(catalog, "gain-target-control").triggers = ["on-play"]; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card virus effect 0 kind gain-target-control is not bound on on-attach`);
  expect(errorsAfter((catalog) => { cardBinding(catalog, "place-pawn").disposition = "reserved"; delete cardBinding(catalog, "place-pawn").op; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 kind place-pawn is reserved, not dispatched to an op`);
});

test("ops catalog: handlers, evidence, goldens and rule ids must exist", () => {
  expect(errorsAfter(() => undefined, { "impl/go/internal/engine/op_area_attack.go": undefined })).toEqual([`${OPS_CATALOG_PATH}: op area-attack handler impl/go/internal/engine/op_area_attack.go does not exist`]);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").handlers = { go: "impl/go/internal/engine/area_attack.go", ts: "impl/ts/src/engine/op-area-attack.ts" }; })).toContain(`${OPS_CATALOG_PATH}: op area-attack Go handler must be impl/go/internal/engine/op_area_attack.go`);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").handlers = null; })).toEqual([`${OPS_CATALOG_PATH}: op area-attack is implemented and must name its handler files`]);
  expect(errorsAfter((catalog) => { (op(catalog, "attack-pawn").tests as { go: Array<{ path: string; contains: string }> }).go[0]!.contains = "TestNoSuchYakuzaTest"; })).toEqual([`${OPS_CATALOG_PATH}: op attack-pawn go test evidence impl/go/internal/engine/yakuza_test.go does not contain "TestNoSuchYakuzaTest"`]);
  expect(errorsAfter((catalog) => { op(catalog, "attack-pawn").goldens = ["golden/no-such.json"]; })).toEqual([`${OPS_CATALOG_PATH}: op attack-pawn golden golden/no-such.json does not exist`]);
  expect(errorsAfter((catalog) => { op(catalog, "attack-pawn").rules = ["SR-BOARD-999"]; })).toEqual([`${OPS_CATALOG_PATH}: op attack-pawn cites rule SR-BOARD-999, which no registered rule module declares`]);
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.map((entry) => entry.kind === "controller-core" ? { surface: "block", kind: "controller-core", triggers: ["underControl"], disposition: "reserved" } : entry); })).toContain(`${OPS_CATALOG_PATH}: op controller-core is implemented but no binding dispatches to it`);
});

test("ops catalog: shared vectors are linted (T-DATA-006)", () => {
  const vectors = (catalog: Catalog, id: string) => op(catalog, id).vectors as Array<Record<string, unknown> & { effect: Record<string, unknown>; expect: Record<string, unknown> }>;
  const where = `${OPS_CATALOG_PATH}: op gain-bonus-all-players vector printed-copyleft`;
  expect(zeroValuePaths({ amount: 0, nested: [{ target: "" }, { optional: false }], ok: 1 })).toEqual(["$.amount", "$.nested[0].target", "$.nested[1].optional"]);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.effect.target = ""; })).toEqual([
    `${where} effect.target is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`,
    `${where} is search-eligible but does not match the op params: $.target is not allowed`,
  ]);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.effect.amont = 1; })).toEqual([
    `${where} effect field amont is not a block effect field`,
    `${where} is search-eligible but does not match the op params: $.amont is not allowed`,
  ]);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.effect.kind = "gain-bonus-all-players"; })).toContain(`${where} effect must omit kind (the binding supplies it)`);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.trigger = "underControl"; })).toEqual([`${where} search and demand expectations read the block inCybernet slot only`]);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.trigger = "on-play"; })).toContain(`${where} trigger on-play is not a block trigger`);
  expect(errorsAfter((catalog) => { vectors(catalog, "gain-bonus-all-players")[0]!.surface = "card"; })).toContain(`${where} surface card has no binding dispatching to the op`);
  expect(errorsAfter((catalog) => { delete vectors(catalog, "gain-bonus-all-players")[0]!.players; })).toEqual([`${where} expects a demand without a player count`]);
  expect(errorsAfter((catalog) => { op(catalog, "gain-bonus-all-players").demand = false; })).toContain(`${where} expects demand 4, but the op declares no demand hook`);
  expect(errorsAfter((catalog) => { op(catalog, "gain-bonus-all-players").eligibility = { search: null }; })).toContain(`${where} expects search eligibility, but the op declares none`);
  expect(errorsAfter((catalog) => { const list = vectors(catalog, "gain-bonus-all-players"); list[1]!.name = list[0]!.name; })).toContain(`${where} is not the only vector with that name`);
  const pawn = `${OPS_CATALOG_PATH}: op place-neutral-pawn vector printed-idoru`;
  expect(errorsAfter((catalog) => { (vectors(catalog, "place-neutral-pawn")[0]!.spaces as Array<Record<string, unknown>>)[0]!.type = "standard"; })).toEqual([`${pawn} spaces[0].type: $ must be one of "normal", "special", "pawn", "effect", "event", "drone"`]);
  expect(errorsAfter((catalog) => { (vectors(catalog, "place-neutral-pawn")[0]!.spaces as Array<Record<string, unknown>>)[0]!.pawn = "idoru"; })).toEqual([`${pawn} spaces[0].pawn is not a block space field`]);
});

test("ops catalog: validate vectors and validator wiring are linted (T-DATA-007)", () => {
  const vectors = (catalog: Catalog, id: string) => op(catalog, id).vectors as Array<Record<string, unknown> & { expect: Record<string, unknown> }>;
  const yakuza = `${OPS_CATALOG_PATH}: op attack-pawn vector printed-yakuza`;
  expect(errorsAfter((catalog) => { vectors(catalog, "attack-pawn")[0]!.expect = {}; })).toEqual([`${yakuza} declares no expectation`]);
  expect(errorsAfter((catalog) => { vectors(catalog, "attack-pawn")[0]!.surface = "card"; })).toContain(`${yakuza} validate expectations run the block content validators and need a block vector`);
  expect(errorsAfter((catalog) => { op(catalog, "controller-core").validator = { go: "ValidateControllerCores", ts: "validateControllerCores" }; })).toEqual([
    `${OPS_CATALOG_PATH}: op controller-core validator ValidateControllerCores/validateControllerCores is not in blockValidatorOrder`,
  ]);
});

test("ops catalog: the shared block validator order is linted (T-DATA-008)", () => {
  type Ordered = Catalog & { blockValidatorOrder: Array<{ go: string; ts: string }> };
  // Positions come from the live catalog so adding a validator does not rewrite this test.
  const order0 = (JSON.parse(base(OPS_CATALOG_PATH)!) as Ordered).blockValidatorOrder;
  const at = (go: string) => order0.findIndex((entry) => entry.go === go);
  const attack = at("ValidateBlockAttack"), effects = at("ValidateSpaceEffects"), arrows = at("ValidateSpaceArrows");
  expect(arrows).toBe(effects + 1);
  const goList = base(BLOCK_VALIDATION_PATHS.go)!.replace(`"ValidateBlockAttack"`, `"ValidateBlockAttackRenamed"`);
  expect(errorsAfter(() => undefined, { [BLOCK_VALIDATION_PATHS.go]: goList })).toEqual([`${OPS_CATALOG_PATH}: blockValidatorOrder[${attack}] validator ValidateBlockAttack is not listed in ${BLOCK_VALIDATION_PATHS.go}`]);
  const tsList = base(BLOCK_VALIDATION_PATHS.ts)!.replace(`"validateSpaceArrows"`, `"validateSpaceArrowz"`);
  expect(errorsAfter(() => undefined, { [BLOCK_VALIDATION_PATHS.ts]: tsList })).toEqual([`${OPS_CATALOG_PATH}: blockValidatorOrder[${arrows}] validator validateSpaceArrows is not listed in ${BLOCK_VALIDATION_PATHS.ts}`]);
  expect(errorsAfter((catalog) => { const order = (catalog as Ordered).blockValidatorOrder; order.push({ ...order[0]! }); })).toEqual([
    `${OPS_CATALOG_PATH}: blockValidatorOrder[${order0.length}] repeats validator ValidateControlledPlacement`,
    `${OPS_CATALOG_PATH}: blockValidatorOrder[${order0.length}] repeats validator validateControlledPlacement`,
  ]);
  expect(errorsAfter((catalog) => { (catalog as Ordered).blockValidatorOrder = (catalog as Ordered).blockValidatorOrder.filter((entry) => entry.go !== "ValidateBlockAttack"); })).toEqual([
    `${OPS_CATALOG_PATH}: op attack-pawn validator ValidateBlockAttack/validateBlockAttack is not in blockValidatorOrder`,
  ]);
  // Swapping the TS column of two op-less validators would let the mirrors run them in opposite orders.
  expect(errorsAfter((catalog) => {
    const order = (catalog as Ordered).blockValidatorOrder;
    [order[effects]!.ts, order[arrows]!.ts] = [order[arrows]!.ts, order[effects]!.ts];
  })).toEqual([
    `${OPS_CATALOG_PATH}: blockValidatorOrder[${effects}] pairs Go ValidateSpaceEffects with TS validateSpaceArrows; the TS name must be the Go name with a lower-case first letter`,
    `${OPS_CATALOG_PATH}: blockValidatorOrder[${arrows}] pairs Go ValidateSpaceArrows with TS validateSpaceEffects; the TS name must be the Go name with a lower-case first letter`,
  ]);
  expect(errorsAfter((catalog) => { delete (catalog as Partial<Ordered>).blockValidatorOrder; })[0]).toContain("blockValidatorOrder");
});

type Surface = Record<string, unknown> & { id: string; dispatch: string };
const surfaceOf = (catalog: Catalog, id: string) => (catalog as unknown as { surfaces: Surface[] }).surfaces.find((entry) => entry.id === id)!;
const at = (catalog: Catalog, surface: string, kind: string) => catalog.bindings.find((entry) => entry.surface === surface && entry.kind === kind)!;

/**
 * Rewinds a catalog copy to its state before the last Phase-5 surface hook (T-DATA-023): card-attach is a legacy
 * surface whose one binding names the planned op gain-target-control, and the card binding of that kind is delegated
 * to the attach path. Every surface now dispatches through the registry and no op is planned, so the legacy,
 * planned-op and delegated lint rules are exercised on this reconstruction.
 */
function preCardAttachHook(catalog: Catalog): void {
  const owner = { go: "impl/go/internal/engine/attach.go", ts: "impl/ts/src/engine/attach.ts" };
  Object.assign(surfaceOf(catalog, "card-attach"), { dispatch: "legacy", legacyOwner: owner });
  // Spammer's op (ADR-0032) shares Virus's card-attach contract, so it takes the same pre-hook form.
  for (const kind of ["gain-target-control", "ban-target-add-ons"]) {
    at(catalog, "card-attach", kind).disposition = "legacy";
    const card = at(catalog, "card", kind);
    card.disposition = "delegated";
    delete card.op;
    card.owner = owner;
    Object.assign(op(catalog, kind), { status: "planned", handlers: null });
  }
}

test("ops catalog: legacy surfaces, legacy bindings and planned-op naming are linted (T-DATA-010)", () => {
  // Every Phase-5 surface hook has landed (card-attach last, T-DATA-023), so these rules run on the reconstructed
  // pre-hook catalog; control-marker (T-DATA-022), elimination-prevention (T-DATA-021), space-effect (T-DATA-019) and
  // pawn-phase (T-DATA-018) served here before it.
  expect(errorsAfter(preCardAttachHook)).toEqual([]);
  const legacy = (edit: (catalog: Catalog) => void) => (catalog: Catalog) => { preCardAttachHook(catalog); edit(catalog); };
  expect(errorsAfter(legacy((catalog) => { delete surfaceOf(catalog, "card-attach").legacyOwner; }))).toEqual([`${OPS_CATALOG_PATH}: binding card-attach/ban-target-add-ons is legacy and must name its owner files (or its surface a legacyOwner)`, `${OPS_CATALOG_PATH}: binding card-attach/gain-target-control is legacy and must name its owner files (or its surface a legacyOwner)`, `${OPS_CATALOG_PATH}: surface card-attach has dispatch legacy and must name its legacyOwner dispatcher files`]);
  // (attach.go also owns the delegated card binding gain-target-control.)
  expect(errorsAfter(preCardAttachHook, { "impl/go/internal/engine/attach.go": undefined })).toEqual([
    `${OPS_CATALOG_PATH}: binding card/ban-target-add-ons owner impl/go/internal/engine/attach.go does not exist`,
    `${OPS_CATALOG_PATH}: binding card/gain-target-control owner impl/go/internal/engine/attach.go does not exist`,
    `${OPS_CATALOG_PATH}: surface card-attach legacyOwner impl/go/internal/engine/attach.go does not exist`,
    `${OPS_CATALOG_PATH}: op gain-target-control port legacy file impl/go/internal/engine/attach.go does not exist`,
  ]);
  expect(errorsAfter(legacy((catalog) => { at(catalog, "card", "gain-target-control").op = "gain-target-control"; }))).toContain(`${OPS_CATALOG_PATH}: binding card/gain-target-control is delegated and must not name an op`);
  expect(errorsAfter(legacy((catalog) => { at(catalog, "card-attach", "gain-target-control").op = "nope"; }))).toContain(`${OPS_CATALOG_PATH}: binding card-attach/gain-target-control names unknown op nope`);
  // A legacy surface has no registry hook, so nothing on it may dispatch to an op yet.
  expect(errorsAfter(legacy((catalog) => { at(catalog, "card-attach", "gain-target-control").disposition = "op"; at(catalog, "card-attach", "gain-target-control").op = "place-pawn"; }))).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding card-attach/gain-target-control dispatches to an op, but surface card-attach has no registry hook yet (dispatch legacy, surface-hook:card-attach)`,
  ]));
  expect(errorsAfter(legacy((catalog) => { op(catalog, "gain-target-control").handlers = { go: "impl/go/internal/engine/op_gain_target_control.go", ts: "impl/ts/src/engine/op-gain-target-control.ts" }; }))).toContain(`${OPS_CATALOG_PATH}: op gain-target-control is planned and must not name handler files (bun tools/scaffold.ts op gain-target-control sets them)`);
});

test("ops catalog: a registry surface keeps no legacy dispatcher or binding (T-DATA-017)", () => {
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "attach-phase").legacyOwner = { go: "impl/go/internal/engine/phase_effects.go", ts: "impl/ts/src/engine/phase-effects.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface attach-phase dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "attach-phase", "discard-hand").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding attach-phase/discard-hand is legacy, but surface attach-phase dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // pawn-phase is the second hook (T-DATA-018): the same rules hold for it.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "pawn-phase").legacyOwner = { go: "impl/go/internal/engine/pawn_phase_effects.go", ts: "impl/ts/src/engine/pawn-phase-effects.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface pawn-phase dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "pawn-phase", "steal-random-card").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding pawn-phase/steal-random-card is legacy, but surface pawn-phase dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // space-effect is the third hook (T-DATA-019): the same rules hold for it.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "space-effect").legacyOwner = { go: "impl/go/internal/engine/space_effects.go", ts: "impl/ts/src/engine/space-effects.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface space-effect dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "space-effect", "discard-attachment").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding space-effect/discard-attachment is legacy, but surface space-effect dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // space-modifier is the fourth hook (T-DATA-020): the same rules hold for its query ops.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "space-modifier").legacyOwner = { go: "impl/go/internal/engine/defense.go", ts: "impl/ts/src/engine/defense.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface space-modifier dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "space-modifier", "ice").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding space-modifier/ice is legacy, but surface space-modifier dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // elimination-prevention is the fifth hook (T-DATA-021): the same rules hold for it.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "elimination-prevention").legacyOwner = { go: "impl/go/internal/engine/prevention.go", ts: "impl/ts/src/engine/prevention.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface elimination-prevention dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "elimination-prevention", "discard-self").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding elimination-prevention/discard-self is legacy, but surface elimination-prevention dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // control-marker is the sixth hook (T-DATA-022): the same rules hold for it.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "control-marker").legacyOwner = { go: "impl/go/internal/engine/control_markers.go", ts: "impl/ts/src/engine/control-markers.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface control-marker dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "control-marker", "place-on-control-card").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding control-marker/place-on-control-card is legacy, but surface control-marker dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // card-attach is the seventh and last hook (T-DATA-023): the same rules hold for it.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "card-attach").legacyOwner = { go: "impl/go/internal/engine/attach.go", ts: "impl/ts/src/engine/attach.ts" }; })).toEqual([
    `${OPS_CATALOG_PATH}: surface card-attach dispatches through the registry and must not name a legacyOwner`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "card-attach", "gain-target-control").disposition = "legacy"; })).toEqual(expect.arrayContaining([
    `${OPS_CATALOG_PATH}: binding card-attach/gain-target-control is legacy, but surface card-attach dispatches through the registry (its hook has landed); bind it to its op`,
  ]));
  // Flipping the surface back to legacy while its bindings dispatch to ops is the surface-hook error.
  expect(errorsAfter((catalog) => { surfaceOf(catalog, "attach-phase").dispatch = "legacy"; surfaceOf(catalog, "attach-phase").legacyOwner = { go: "impl/go/internal/engine/phase_effects.go", ts: "impl/ts/src/engine/phase-effects.ts" }; })).toContain(
    `${OPS_CATALOG_PATH}: binding attach-phase/discard-hand dispatches to an op, but surface attach-phase has no registry hook yet (dispatch legacy, surface-hook:attach-phase)`,
  );
});

test("ops catalog: planned ports must cover their bindings and name existing legacy files (T-DATA-010)", () => {
  type Port = { surface: string; kinds: string[]; legacy: { go: string[]; ts: string[] }; order: number };
  const port = (catalog: Catalog, id: string) => op(catalog, id).port as Port;
  // Every port has landed with its hook (card-attach last, T-DATA-023) and keeps its port as provenance, so the
  // planned-port rules run on the reconstructed pre-hook catalog.
  const planned = (edit: (catalog: Catalog) => void) => (catalog: Catalog) => { preCardAttachHook(catalog); edit(catalog); };
  expect(errorsAfter(planned((catalog) => { port(catalog, "gain-target-control").kinds = ["gain-target-control", "place-on-control-card"]; }))).toEqual([
    `${OPS_CATALOG_PATH}: op gain-target-control port kind card-attach/place-on-control-card has no binding naming the op`,
  ]);
  // A reserved binding may name a planned op, but only a binding in that op's port.
  expect(errorsAfter(planned((catalog) => { at(catalog, "card", "draw-cards").op = "gain-target-control"; }))).toEqual([
    `${OPS_CATALOG_PATH}: op gain-target-control binding card/draw-cards names the op but is not in its port`,
  ]);
  expect(errorsAfter(planned((catalog) => { port(catalog, "gain-target-control").surface = "nowhere"; }))).toEqual([
    `${OPS_CATALOG_PATH}: op gain-target-control port names unknown surface nowhere`,
    `${OPS_CATALOG_PATH}: op gain-target-control port kind nowhere/gain-target-control has no binding naming the op`,
    `${OPS_CATALOG_PATH}: op gain-target-control binding card-attach/gain-target-control names the op but is not in its port`,
  ]);
  // A landed port is still linted: its kinds must name bindings of the op, and its order stays unique.
  expect(errorsAfter((catalog) => { port(catalog, "gain-target-control").kinds = ["gain-target-control", "place-on-control-card"]; })).toEqual([
    `${OPS_CATALOG_PATH}: op gain-target-control port kind card-attach/place-on-control-card has no binding naming the op`,
  ]);
  expect(errorsAfter((catalog) => { port(catalog, "gain-target-control").order = port(catalog, "place-on-control-card").order; })).toEqual([
    `${OPS_CATALOG_PATH}: op gain-target-control port order 13 is not unique`,
    `${OPS_CATALOG_PATH}: op place-on-control-card port order 13 is not unique`,
  ]);
});

test("ops catalog: an unfinished scaffold cannot land (T-DATA-010)", () => {
  const handler = "impl/ts/src/engine/op-area-attack.ts";
  expect(errorsAfter(() => undefined, { [handler]: `${base(handler)}// TODO(scaffold): implement resolve\n` })).toEqual([`${OPS_CATALOG_PATH}: op area-attack is implemented, but ${handler} still contains TODO(scaffold)`]);
  const evidence = "impl/go/internal/engine/sprawl_test.go";
  expect(errorsAfter(() => undefined, { [evidence]: `${base(evidence)}// TODO(scaffold): evidence\n` })).toEqual(expect.arrayContaining([`${OPS_CATALOG_PATH}: op discard-per-controlled-pawn is implemented, but ${evidence} still contains TODO(scaffold)`]));
  expect(errorsAfter((catalog) => { (op(catalog, "area-attack").tests as { ts: unknown[] }).ts = []; })).toEqual([`${OPS_CATALOG_PATH}: op area-attack is implemented without a golden or test evidence in both mirrors`]);
  // A planned op is never registered, so a placeholder in its (future) files is not checked.
  expect(errorsAfter(() => undefined, { "impl/go/internal/engine/phase_effects.go": `${base("impl/go/internal/engine/phase_effects.go")}// TODO(scaffold)\n` })).toEqual([]);
});

test("ops catalog: spec/data effects on Phase-5 surfaces are bound and match their planned ops (T-DATA-010)", () => {
  expect(errorsAfter((catalog) => { op(catalog, "space-hand-size").data = ["armament-research", "arms-industry", "cleaner-b", "cleaner-c", "freeside", "military-development", "zion-cluster", "mercenary-b"]; })).toEqual([
    `${OPS_CATALOG_PATH}: spec/data/speedrunners/blocks.json block black-clinic space hand modifier uses op space-hand-size, whose data list omits black-clinic`,
  ]);
  expect(errorsAfter((catalog) => { (op(catalog, "prevent-by-discarding-self").params as { required?: string[] }).required = ["amount"]; })).toEqual([
    `${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card dummy attach.eliminationPrevention does not match op prevent-by-discarding-self params: $.amount is required`,
  ]);
  expect(errorsAfter((catalog) => { at(catalog, "attach-phase", "discard-hand").triggers = ["begin-turn"]; })).toEqual([
    `${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card rootkit attach.phaseEffects 0 kind discard-hand is not bound on end-action`,
  ]);
  const pawnsPath = "spec/data/speedrunners/pawns.json";
  const pawns = JSON.parse(base(pawnsPath)!) as { pawns: Array<{ id: string; controlMarkerEffect?: Record<string, unknown> }> };
  pawns.pawns.find((entry) => entry.id === "idoru")!.controlMarkerEffect = { kind: "place-on-control-card", amount: 3 };
  expect(errorsAfter(() => undefined, { [pawnsPath]: canonical(pawns) })).toEqual([
    `${OPS_CATALOG_PATH}: ${pawnsPath} pawn idoru controlMarkerEffect does not match op place-on-control-card params: $.amount must be one of 1, 2`,
  ]);
});

test("ops catalog: surface kinds are read from the bindings (editor kind lists)", () => {
  const catalog = JSON.parse(catalogText) as Catalog;
  expect(surfaceKinds(catalog, "space-modifier")).toEqual(["attack", "defense", "hand-size", "ice"]);
  expect(surfaceKinds(catalog, "attach-phase")).toEqual(["activate-block-effect", "attack-chosen-block", "attack-cybernet", "discard-all-attachments", "discard-all-hands", "discard-and-relocate", "discard-cards", "discard-hand", "discard-or-sacrifice", "discard-self", "sacrifice-and-draw", "sacrifice-self"]);
  expect(surfaceKinds(catalog, "block")).toContain("controller-core");
  expect(surfaceKinds(catalog, "nowhere")).toEqual([]);
});

test("ops catalog: the vocabulary schema copies are byte-identical and referenced (T-DATA-011)", () => {
  expect(vocabularyErrors(base)).toEqual([]);
  const blockPath = "spec/schema/block.schema.json", cardPath = "spec/schema/action-card.schema.json";
  const block = JSON.parse(base(blockPath)!) as { $defs: Record<string, { oneOf?: unknown[]; enum?: string[] }> };
  block.$defs["vocab-selector"]!.enum = ["cybernet"];
  block.$defs.effect!.oneOf = block.$defs.effect!.oneOf!.slice(0, 2);
  expect(vocabularyErrors(overlayReader(base, { [blockPath]: canonical(block) }))).toEqual([
    `${blockPath} $defs.vocab-selector differs from ${EFFECT_SCHEMA_PATH}; copy it byte-identically`,
    `${blockPath} /$defs/effect/oneOf must reference #/$defs/vocab-node`,
  ]);
  const card = JSON.parse(base(cardPath)!) as { $defs: Record<string, unknown> };
  card.$defs["vocab-extra"] = { type: "string" };
  delete card.$defs["vocab-use"];
  expect(vocabularyErrors(overlayReader(base, { [cardPath]: canonical(card) }))).toEqual([
    `${cardPath} $defs.vocab-use differs from ${EFFECT_SCHEMA_PATH}; copy it byte-identically`,
    `${cardPath} $defs.vocab-extra is not defined by ${EFFECT_SCHEMA_PATH}`,
  ]);
  const effect = JSON.parse(base(EFFECT_SCHEMA_PATH)!) as { $defs: Record<string, Record<string, unknown>> };
  effect.$defs["vocab-id"]!.format = "slug";
  expect(vocabularyErrors(overlayReader(base, { [EFFECT_SCHEMA_PATH]: canonical(effect) }))).toContain(`${EFFECT_SCHEMA_PATH} $.$defs.vocab-id uses unsupported schema keyword format`);
});

test("ops catalog: composers take node params and no binding (T-DATA-011)", () => {
  expect(errorsAfter((catalog) => { delete op(catalog, "sequence").nodeParams; })).toContain(`${OPS_CATALOG_PATH}: op sequence is a composer and must declare nodeParams`);
  expect(errorsAfter((catalog) => { op(catalog, "sequence").nodeParams = ["children"]; })).toContain(`${OPS_CATALOG_PATH}: op sequence node param children must be an array property of its params`);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").nodeParams = ["steps"]; })).toContain(`${OPS_CATALOG_PATH}: op area-attack is a primitive and cannot declare nodeParams`);
  expect(errorsAfter((catalog) => { binding(catalog, "custom").op = "sequence"; })).toContain(`${OPS_CATALOG_PATH}: op sequence is a composer, so no binding may name it`);
});

test("ops catalog: spec/data effect nodes follow the node rules (T-DATA-011)", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json", cardsPath = "spec/data/speedrunners/action-cards.json";
  const withBlockNode = (node: unknown, trigger = "inCybernet"): Record<string, string> => {
    const blocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
    blocks.blocks.find((entry) => entry.id === "server-farm")!.effects = { [trigger]: node };
    return { [blocksPath]: canonical(blocks) };
  };
  const listData = (catalog: Catalog) => { for (const id of ["sequence", "area-attack", "place-pawn", "gain-bonus-all-players", "attack-pawn", "discard-per-controlled-pawn"]) (op(catalog, id).data as string[]).push("server-farm", "move-1"); };
  const where = `${OPS_CATALOG_PATH}: ${blocksPath} block server-farm inCybernet`;
  const valid = { op: "sequence", params: { steps: [{ op: "area-attack", params: { amount: 2 } }, { op: "place-pawn", params: { target: "cracker" } }] } };
  expect(errorsAfter(listData, withBlockNode(valid))).toEqual([]);
  expect(errorsAfter(() => {}, withBlockNode(valid))).toEqual([`${where} uses op sequence, whose data list omits server-farm`, `${where} steps[0] uses op area-attack, whose data list omits server-farm`, `${where} steps[1] uses op place-pawn, whose data list omits server-farm`]);
  const cases: Array<[unknown, string]> = [
    [{ op: "no-such-op" }, `${where} names op no-such-op, which spec/engine/ops.json does not catalogue`],
    [{ op: "gain-target-control" }, `${where} op gain-target-control is not bound on the block surface`],
    [{ op: "sequence", params: { steps: [{ use: "controlled-pawn-arrives", with: { pawn: "cracker" } }] } }, `${where} steps[0] is a {use} behaviour reference inside an effect node; the loaders expand references only at block slots and card effects (T-DATA-012)`],
    [{ op: "area-attack", trigger: "inCybernet" }, `${where} block slot effect node op area-attack must not carry a trigger`],
    [{ op: "area-attack", target: "cybernet" }, `${where} op area-attack takes no target selector`],
    [{ op: "area-attack", when: { test: "always" } }, `${where} op area-attack has a when condition always, but spec/engine/ops.json catalogues no such predicate`],
    [{ op: "area-attack", params: { amount: 0 } }, `${where} op area-attack params.amount is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`],
    [{ op: "area-attack", params: { amount: "2" } }, `${where} does not match op area-attack params: $.amount must be an integer`],
    [{ op: "gain-bonus" }, `${where} op gain-bonus is not bound on the block surface`],
    [{ op: "gain-bonus-all-players", params: { amount: 1 } }, `${where} op gain-bonus-all-players is policed by a whole-block validator and cannot be authored as an effect node yet`],
    [{ op: "sequence", params: { steps: [{ op: "discard-per-controlled-pawn" }] } }, `${where} steps[0] composer sequence step op discard-per-controlled-pawn suspends (batch); a composer step may suspend only through an effect choice`],
    [{ op: "sequence", params: { steps: [{ op: "area-attack", trigger: "inCybernet" }] } }, `${where} steps[0] composer sequence step op area-attack must not carry a trigger`],
    [{ op: "sequence", params: { steps: [] } }, `${where} does not match op sequence params: $.steps must have at least 1 item(s)`],
    // A composer step is shape-checked against spec/schema/effect.schema.json, as the engines' strict decoders check it.
    [{ op: "sequence", params: { steps: [{ op: "place-pawn", bogus: 1, params: { target: "cracker" } }] } }, `${where} steps[0] is not a valid effect node: $.bogus is not allowed`],
    [{ op: "sequence", params: { steps: [{ op: "area-attack", trigger: "" }] } }, `${where} steps[0] is not a valid effect node: $.trigger must be at least 1 character(s)`],
    [{ op: "sequence", params: { steps: [{ op: "area-attack", target: "nowhere" }] } }, `${where} steps[0] is not a valid effect node: $.target must be one of "source-controller", "source-block", "each-player", "each-controlled-pawn", "adjacent-blocks", "cybernet"`],
  ];
  for (const [node, want] of cases) expect(errorsAfter(listData, withBlockNode(node))).toContain(want);
  // No op is planned since T-DATA-023, so the planned-op rule runs on the reconstructed pre-hook catalog.
  expect(errorsAfter((catalog) => { listData(catalog); preCardAttachHook(catalog); }, withBlockNode({ op: "gain-target-control" }))).toContain(`${where} names op gain-target-control, which is planned; only implemented or blocked ops can be authored`);
  expect(errorsAfter(listData, withBlockNode({ op: "place-pawn", params: { target: "cracker" } }, "underControl"))).toEqual([]);
  const cards = JSON.parse(base(cardsPath)!) as { cards: Array<{ id: string; effects?: unknown[] }> };
  cards.cards.find((entry) => entry.id === "move-1")!.effects = [{ op: "place-pawn", params: { target: "cracker", trigger: "on-play" } }, { op: "sequence", trigger: "end-turn", params: { steps: [{ op: "gain-bonus", params: { amount: 2 } }] } }];
  const cardErrors = errorsAfter((catalog) => { listData(catalog); (op(catalog, "gain-bonus").data as string[]).push("move-1"); }, { [cardsPath]: canonical(cards) });
  expect(cardErrors).toEqual([`${OPS_CATALOG_PATH}: ${cardsPath} card move-1 effect 0 op place-pawn param trigger is not a card descriptor field`]);
});


test("ops catalog: for-each selectors, actor-scoped steps and when predicates are linted (T-DATA-013)", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json";
  const withBlockNode = (node: unknown): Record<string, string> => {
    const blocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
    blocks.blocks.find((entry) => entry.id === "server-farm")!.effects = { inCybernet: node };
    return { [blocksPath]: canonical(blocks) };
  };
  const listData = (catalog: Catalog) => { for (const id of ["for-each", "sequence", "area-attack", "place-pawn"]) (op(catalog, id).data as string[]).push("server-farm"); };
  const where = `${OPS_CATALOG_PATH}: ${blocksPath} block server-farm inCybernet`;
  const pawn = { op: "place-pawn", params: { target: "cracker" } };
  const guarded = (params: unknown) => ({ op: "for-each", target: "each-player", params: { steps: [{ ...pawn, when: { test: "actor-controls-pawns", params } }] } });
  expect(errorsAfter(listData, withBlockNode({ op: "for-each", target: "each-controlled-pawn", params: { steps: [pawn] } }))).toEqual([]);
  expect(errorsAfter(listData, withBlockNode(guarded({ minimum: 2 })))).toEqual([]);
  const cases: Array<[unknown, string]> = [
    [{ op: "for-each", params: { steps: [pawn] } }, `${where} op for-each needs a target selector (each-controlled-pawn, each-player)`],
    [{ op: "for-each", target: "cybernet", params: { steps: [pawn] } }, `${where} op for-each target cybernet is not one of its selectors (each-controlled-pawn, each-player)`],
    [{ op: "sequence", target: "each-player", params: { steps: [pawn] } }, `${where} op sequence takes no target selector`],
    [{ op: "for-each", target: "each-player", params: { steps: [{ op: "area-attack" }] } }, `${where} steps[0] composer for-each step op area-attack is not actor-scoped; its steps run once per selected actor`],
    [{ op: "for-each", target: "each-player", params: { steps: [{ op: "sequence", params: { steps: [pawn] } }] } }, `${where} steps[0] composer for-each step op sequence is not actor-scoped; its steps run once per selected actor`],
    [guarded({}), `${where} steps[0] op place-pawn when actor-controls-pawns params: $.minimum is required`],
    [guarded({ minimum: 0 }), `${where} steps[0] op place-pawn when.params.minimum is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`],
    [guarded({ minimum: 1, zone: "board" }), `${where} steps[0] op place-pawn when actor-controls-pawns params: $.zone is not allowed`],
    [{ ...pawn, when: { test: "nope" } }, `${where} op place-pawn has a when condition nope, but spec/engine/ops.json catalogues no such predicate`],
  ];
  for (const [node, want] of cases) expect(errorsAfter(listData, withBlockNode(node))).toContain(want);
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").selectors = ["each-player"]; })).toContain(`${OPS_CATALOG_PATH}: op area-attack is a primitive and cannot declare selectors`);
  expect(errorsAfter((catalog) => { op(catalog, "for-each").selectors = ["each-player", "each-controlled-pawn"]; })).toContain(`${OPS_CATALOG_PATH}: op for-each selectors must be sorted`);
  type Predicates = Array<Record<string, unknown> & { id: string; tests: { go: unknown[]; ts: unknown[] } }>;
  const predicates = (catalog: Catalog) => (catalog as unknown as { predicates: Predicates }).predicates;
  expect(errorsAfter((catalog) => { predicates(catalog).push({ ...predicates(catalog)[0]!, id: "actor-controls-pawns" }); })).toContain(`${OPS_CATALOG_PATH}: predicates must be sorted by id with unique ids`);
  expect(errorsAfter((catalog) => { predicates(catalog)[0]!.tests.ts = []; })).toContain(`${OPS_CATALOG_PATH}: predicate actor-controls-pawns has no ts test evidence`);
  expect(errorsAfter((catalog) => { predicates(catalog).push({ ...predicates(catalog)[0]!, id: "zz-probe" }); })).toContain(`${OPS_CATALOG_PATH}: predicate zz-probe handler impl/go/internal/engine/predicate_zz_probe.go does not exist`);
  expect(errorsAfter((catalog) => { predicates(catalog)[0]!.params = { type: "object", format: "x" }; })).toContain(`${OPS_CATALOG_PATH}: predicate actor-controls-pawns params uses unsupported schema keyword format`);
});

test("ops catalog: effect choices sit in underControl or last on their card trigger (T-DATA-014)", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json", cardsPath = "spec/data/speedrunners/action-cards.json";
  const withBlockNode = (node: unknown, trigger: string): Record<string, string> => {
    const blocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
    blocks.blocks.find((entry) => entry.id === "server-farm")!.effects = { [trigger]: node };
    return { [blocksPath]: canonical(blocks) };
  };
  const withCardEffects = (effects: unknown[]): Record<string, string> => {
    const cards = JSON.parse(base(cardsPath)!) as { cards: Array<{ id: string; effects?: unknown[] }> };
    cards.cards.find((entry) => entry.id === "move-1")!.effects = effects;
    return { [cardsPath]: canonical(cards) };
  };
  const listData = (catalog: Catalog) => { for (const id of ["choice", "optional", "sequence", "place-pawn", "area-attack", "gain-bonus"]) (op(catalog, id).data as string[]).push("server-farm", "move-1"); };
  const pawn = { op: "place-pawn", params: { target: "cracker" } };
  const choice = { op: "choice", params: { options: [pawn, { op: "area-attack" }] } };
  const optional = { op: "optional", trigger: "on-play", params: { options: [{ op: "gain-bonus", params: { amount: 2 } }] } };
  expect(errorsAfter(listData, withBlockNode(choice, "underControl"))).toEqual([]);
  expect(errorsAfter(listData, withCardEffects([{ kind: "gain-bonus", amount: 1 }, optional, { kind: "gain-bonus", amount: 1, trigger: "end-turn" }]))).toEqual([]);
  const block = `${OPS_CATALOG_PATH}: ${blocksPath} block server-farm`;
  expect(errorsAfter(listData, withBlockNode(choice, "inCybernet"))).toContain(`${block} inCybernet composer choice asks the source block's controller, so it belongs in the underControl slot`);
  // An effect choice may nest in a composer (T-DATA-024), except under a for-each on a block, where it would ask each selected actor.
  expect(errorsAfter(listData, withBlockNode({ op: "sequence", params: { steps: [choice] } }, "underControl"))).toEqual([]);
  expect(errorsAfter(listData, withBlockNode({ op: "optional", params: { options: [choice] } }, "underControl"))).toEqual([]);
  expect(errorsAfter((catalog) => { listData(catalog); (op(catalog, "for-each").data as string[]).push("server-farm"); }, withBlockNode({ op: "for-each", target: "each-player", params: { steps: [choice] } }, "underControl"))).toContain(`${block} underControl steps[0] composer choice under for-each would ask each selected actor, but a block effect choice asks the source block's controller`);
  expect(errorsAfter(listData, withBlockNode({ op: "sequence", params: { steps: [{ op: "attack-pawn", params: { amount: 1, scope: "adjacent-blocks", optional: true } }] } }, "underControl"))).toContain(`${block} underControl steps[0] composer sequence step op attack-pawn suspends (pending-choice); a composer step may suspend only through an effect choice`);
  expect(errorsAfter(listData, withBlockNode({ op: "choice", params: { options: [] } }, "underControl"))).toContain(`${block} underControl does not match op choice params: $.options must have at least 1 item(s)`);
  // A suspending card effect may precede other effects for its trigger, and a block underControl effect choice may
  // coexist with a card on-icebreak effect: the effect continuation stack defers what follows (T-DATA-024).
  expect(errorsAfter(listData, withCardEffects([optional, { kind: "gain-bonus", amount: 1 }]))).toEqual([]);
  const icebreak = withCardEffects([{ op: "gain-bonus", trigger: "on-icebreak" }]);
  expect(errorsAfter(listData, icebreak)).toEqual([]);
  expect(errorsAfter(listData, { ...withBlockNode(choice, "underControl"), ...icebreak })).toEqual([]);
  expect(errorsAfter((catalog) => { op(catalog, "choice").choice = null; })).toContain(`${OPS_CATALOG_PATH}: op choice is a suspending composer, so its choice must be effect-choice and its resolution pending-effect-choice`);
  expect(errorsAfter((catalog) => { op(catalog, "optional").suspends = "batch"; })).toContain(`${OPS_CATALOG_PATH}: op optional is a composer and can suspend only through an effect choice (pending-choice)`);
});

test("ops catalog: the behaviours library is consistent and its examples expand (T-DATA-012)", () => {
  expect(behaviourErrors(base)).toEqual([]);
  const libraryText = base(BEHAVIOURS_PATH)!;
  type Library = { behaviours: Array<Record<string, unknown> & { id: string; with: Record<string, unknown>; examples: Array<{ with: Record<string, unknown>; expands: Record<string, unknown> }> }> };
  const after = (edit: (library: Library) => void): string[] => {
    const library = JSON.parse(libraryText) as Library;
    edit(library);
    return behaviourErrors(overlayReader(base, { [BEHAVIOURS_PATH]: canonical(library) }));
  };
  const at = (id: string) => `${BEHAVIOURS_PATH}: behaviour ${id}`;
  const sacrifice = (library: Library) => library.behaviours.find((entry) => entry.id === "sacrifice-per-player")!;
  expect(behaviourErrors(overlayReader(base, { [BEHAVIOURS_PATH]: undefined }))).toEqual([`missing ${BEHAVIOURS_PATH}`]);
  expect(after((library) => { sacrifice(library).bogus = 1; })).toEqual([`${BEHAVIOURS_PATH}: json: unknown field "bogus"`]);
  expect(after((library) => { library.behaviours.push({ ...sacrifice(library) }); })).toEqual([`${BEHAVIOURS_PATH}: duplicate behaviour "sacrifice-per-player"`]);
  expect(after((library) => { sacrifice(library).with = { type: "object", properties: { minimumControlledPawns: { anyOf: [] } } }; })).toEqual([
    `${at("sacrifice-per-player")} with.properties.minimumControlledPawns uses unsupported schema keyword anyOf`,
    `${at("sacrifice-per-player")} with must be an object schema with additionalProperties false`,
  ]);
  expect(after((library) => { (sacrifice(library).with.required as string[]).push("amount"); })).toContain(`${at("sacrifice-per-player")} with requires undeclared property amount`);
  expect(after((library) => { sacrifice(library).effect = { kind: "sacrifice-per-player", amount: { $with: "amount" }, minimumControlledPawns: { $with: "minimumControlledPawns" } }; })).toContain(`${at("sacrifice-per-player")} effect.amount names undeclared with property amount`);
  expect(after((library) => { sacrifice(library).effect = { kind: "sacrifice-per-player", amount: 1, minimumControlledPawns: { $with: "minimumControlledPawns", default: 2 } }; })).toContain(`${at("sacrifice-per-player")} effect.minimumControlledPawns must be {"$with": name} alone`);
  expect(after((library) => { sacrifice(library).examples[0]!.expands.amount = 2; })).toEqual([
    `${at("sacrifice-per-player")} example 0 expands on block to {"amount":1,"kind":"sacrifice-per-player","minimumControlledPawns":2}, not its expands`,
  ]);
  expect(after((library) => { sacrifice(library).examples[0]!.with = { minimumControlledPawns: 0 }; sacrifice(library).examples[0]!.expands.minimumControlledPawns = 0; })).toEqual([
    `${at("sacrifice-per-player")} example 0 with: $.minimumControlledPawns must be >= 1`,
    `${at("sacrifice-per-player")} example 0 expands is not a valid block effect: $ must match exactly one schema variant (matched 0)`,
  ]);
  expect(after((library) => { sacrifice(library).examples[0]!.with = {}; })).toContain(`${at("sacrifice-per-player")} example 0 does not expand on block: behaviour "sacrifice-per-player" at example 0 is missing with key "minimumControlledPawns"`);
  expect(after((library) => { sacrifice(library).rules = ["SR-BOARD-999"]; })).toEqual([`${at("sacrifice-per-player")} cites rule SR-BOARD-999, which no registered rule module declares`]);
});

test("ops catalog: spec/data {use} references expand like the loaders and are checked as effects (T-DATA-012)", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json", cardsPath = "spec/data/speedrunners/action-cards.json";
  const withBlockEffect = (id: string, slot: string, effect: unknown): Record<string, string> => {
    const blocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
    blocks.blocks.find((entry) => entry.id === id)!.effects = { [slot]: effect };
    return { [blocksPath]: canonical(blocks) };
  };
  // The canonical Electromagnetic Pulse and Cleaner B effects, written as references, check exactly as authored.
  expect(errorsAfter(() => {}, withBlockEffect("electromagnetic-pulse", "inCybernet", { use: "sacrifice-per-player", with: { minimumControlledPawns: 2 } }))).toEqual([]);
  expect(errorsAfter(() => {}, withBlockEffect("cleaner-b", "underControl", { use: "controlled-pawn-arrives", with: { pawn: "cleaner-b" }, text: "Cleaner B arrives." }))).toEqual([]);
  const where = `${OPS_CATALOG_PATH}: ${blocksPath} block electromagnetic-pulse inCybernet`;
  expect(errorsAfter(() => {}, withBlockEffect("electromagnetic-pulse", "inCybernet", { use: "sacrifice-per-player", with: { minimumControlledPawns: 0 } }))).toEqual([
    `${where} with does not match behaviour sacrifice-per-player: $.minimumControlledPawns must be >= 1`,
    `${where} does not match op sacrifice-per-player params: $.minimumControlledPawns must be >= 1`,
  ]);
  expect(errorsAfter(() => {}, withBlockEffect("electromagnetic-pulse", "inCybernet", { use: "no-such-behaviour" }))).toEqual([
    `${OPS_CATALOG_PATH}: unknown behaviour "no-such-behaviour" at ${blocksPath} block electromagnetic-pulse inCybernet`,
  ]);
  // The expansion is held to the slot binding: controller placement is bound on underControl only.
  expect(errorsAfter(() => {}, withBlockEffect("cleaner-b", "inCybernet", { use: "controlled-pawn-arrives", with: { pawn: "cleaner-b" } }))).toContain(
    `${OPS_CATALOG_PATH}: ${blocksPath} block cleaner-b inCybernet effect kind place-controlled-pawn is not bound on inCybernet`,
  );
  const cards = JSON.parse(base(cardsPath)!) as { cards: Array<{ id: string; effects?: unknown[] }> };
  cards.cards.find((entry) => entry.id === "move-1")!.effects = [{ use: "controlled-pawn-arrives", with: { pawn: "cracker" } }];
  expect(errorsAfter(() => {}, { [cardsPath]: canonical(cards) })).toEqual([
    `${OPS_CATALOG_PATH}: behaviour "controlled-pawn-arrives" at ${cardsPath} card move-1 effect 0 does not apply to card effects`,
  ]);
});

test("ops catalog: spec/data is walked through the content packs (T-DATA-034)", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json", cardsPath = "spec/data/speedrunners/action-cards.json";
  /** The canonical registry plus homebrew pack brew (depending on speedrunners) with behaviours, cards and modes files. */
  const withBrew = (): PackRegistry => {
    const registry = readPackRegistry(root);
    const file = (collection: "behaviours" | "cards" | "modes", path: string) => ({ path, schema: COLLECTION_SCHEMA[collection] });
    registry.packs.set("brew", { packVersion: 1, id: "brew", name: "Brew", kind: "homebrew", dependsOn: ["speedrunners"], defaultMode: "brew-run", files: { behaviours: file("behaviours", "behaviours.json"), cards: file("cards", "action-cards.json"), modes: file("modes", "modes.json") } } satisfies Pack);
    return registry;
  };
  const boost = { id: "brew-boost", summary: "Gain bonus counters.", surfaces: ["card"], with: { type: "object", additionalProperties: false, required: ["amount"], properties: { amount: { type: "integer", minimum: 1 } } }, effect: { kind: "gain-bonus", amount: { $with: "amount" } }, examples: [{ with: { amount: 2 }, expands: { kind: "gain-bonus", amount: 2 } }], provisional: true };
  const brewFiles = (cards: unknown[], expansions: string[] = ["speedrunners", "brew"]): Record<string, string> => ({
    "spec/data/brew/behaviours.json": canonical({ behaviours: [boost] }),
    "spec/data/brew/action-cards.json": canonical({ cards }),
    "spec/data/brew/modes.json": canonical({ modes: [{ id: "brew-run", expansions, provisional: true }] }),
  });
  const run = (registry: PackRegistry, files: Record<string, string>, edit: (catalog: Catalog) => void = () => {}): string[] => {
    const catalog = JSON.parse(catalogText) as Catalog;
    edit(catalog);
    return checkOpsCatalog(overlayReader(base, { [OPS_CATALOG_PATH]: canonical(catalog), ...files }), registry);
  };
  const withCardEffects = (effects: unknown[]): Record<string, string> => {
    const cards = JSON.parse(base(cardsPath)!) as { cards: Array<{ id: string; effects?: unknown[] }> };
    cards.cards.find((entry) => entry.id === "move-1")!.effects = effects;
    return { [cardsPath]: canonical(cards) };
  };
  const place = { op: "place-pawn", params: { target: "cracker" } };

  // The canonical registry walks the canonical files exactly as before.
  expect(checkOpsCatalog(base, readPackRegistry(root))).toEqual([]);

  // Op data lists name official records only: a homebrew record is exempt, but every other check still applies.
  expect(run(readPackRegistry(root), withCardEffects([place]))).toEqual([`${OPS_CATALOG_PATH}: ${cardsPath} card move-1 effect 0 uses op place-pawn, whose data list omits move-1`]);
  expect(run(withBrew(), brewFiles([{ id: "brew-drop", effects: [place] }]))).toEqual([]);
  expect(run(withBrew(), brewFiles([{ id: "brew-drop", effects: [{ op: "place-pawn", params: { target: "cracker", amount: 0 } }] }]))).toEqual([
    `${OPS_CATALOG_PATH}: spec/data/brew/action-cards.json card brew-drop effect 0 op place-pawn params.amount is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`,
    `${OPS_CATALOG_PATH}: spec/data/brew/action-cards.json card brew-drop effect 0 does not match op place-pawn params: $.amount is not allowed`,
  ]);

  // An extend result is walked like a file record and named in data lists by its target id.
  const extending = (set: Record<string, unknown>): PackRegistry => {
    const registry = readPackRegistry(root);
    registry.packs.get("speedrunners")!.patches = [{ op: "extend", collection: "blocks", target: "electromagnetic-pulse", id: "emp-mk2", set }];
    return registry;
  };
  expect(run(extending({ name: "EMP Mk II" }), {})).toEqual([]);
  expect(run(extending({ effects: { inCybernet: { kind: "gain-bonus-all-players", amount: 1, minimumControlledPawns: null } } }), {})).toEqual([
    `${OPS_CATALOG_PATH}: spec/data/speedrunners/pack.json patches[0] block emp-mk2 inCybernet uses op gain-bonus-all-players, whose data list omits electromagnetic-pulse`,
  ]);
  // The target's owner decides: a homebrew extend of a homebrew record is exempt like the record it extends, while a
  // homebrew extend of an official record is still named by its target id.
  const brewExtending = (collection: "cards", target: string): PackRegistry => {
    const registry = withBrew();
    registry.packs.get("brew")!.patches = [{ op: "extend", collection, target, id: "brew-drop-2", set: { name: "Drop II" } }];
    return registry;
  };
  expect(run(brewExtending("cards", "brew-drop"), brewFiles([{ id: "brew-drop", effects: [place] }]))).toEqual([]);
  expect(run(brewExtending("cards", "move-1"), { ...brewFiles([]), ...withCardEffects([place]) })).toEqual([
    `${OPS_CATALOG_PATH}: ${cardsPath} card move-1 effect 0 uses op place-pawn, whose data list omits move-1`,
    `${OPS_CATALOG_PATH}: spec/data/brew/pack.json patches[0] card brew-drop-2 effect 0 uses op place-pawn, whose data list omits move-1`,
  ]);

  // {use} resolves in the library of the record's pack closure: brew's behaviour is not available to Speedrunners.
  expect(run(withBrew(), brewFiles([{ id: "brew-boosted", effects: [{ use: "brew-boost", with: { amount: 2 } }] }]))).toEqual([]);
  expect(run(withBrew(), { ...brewFiles([]), ...withCardEffects([{ use: "brew-boost", with: { amount: 2 } }]) })).toEqual([
    `${OPS_CATALOG_PATH}: unknown behaviour "brew-boost" at ${cardsPath} card move-1 effect 0`,
  ]);
  // Every pack's behaviours file is checked, under its own path.
  const read = overlayReader(base, brewFiles([]));
  expect(behaviourErrors(read, withBrew())).toEqual([]);
  expect(behaviourErrors(overlayReader(read, { "spec/data/brew/behaviours.json": canonical({ behaviours: [{ ...boost, examples: [{ with: { amount: 2 }, expands: { kind: "gain-bonus", amount: 3 } }] }] }) }), withBrew())).toEqual([
    'spec/data/brew/behaviours.json: behaviour brew-boost example 0 expands on card to {"amount":2,"kind":"gain-bonus"}, not its expands',
  ]);

  // A homebrew on-icebreak card may play beside a suspending underControl block: since T-DATA-024 the pair is no
  // constraint, so no play set reports it.
  const choice = { op: "choice", params: { options: [place, { op: "area-attack" }] } };
  const blocks = JSON.parse(base(blocksPath)!) as { blocks: Array<{ id: string; effects?: Record<string, unknown> }> };
  blocks.blocks.find((entry) => entry.id === "server-farm")!.effects = { underControl: choice };
  const listData = (catalog: Catalog) => { for (const id of ["choice", "place-pawn", "area-attack"]) (op(catalog, id).data as string[]).push("server-farm"); };
  const icebreak = [{ id: "brew-trap", effects: [{ kind: "gain-bonus", amount: 1, trigger: "on-icebreak" }] }];
  expect(run(withBrew(), { [blocksPath]: canonical(blocks), ...brewFiles(icebreak, ["brew"]) }, listData)).toEqual([]);
  expect(run(withBrew(), { [blocksPath]: canonical(blocks), ...brewFiles(icebreak) }, listData)).toEqual([]);
});
