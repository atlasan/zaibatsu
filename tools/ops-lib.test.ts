import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { BLOCK_VALIDATION_PATHS, checkOpsCatalog, OPS_CATALOG_PATH, opsCatalogErrors, overlayReader, repoReader, subsetKeywordErrors, zeroValuePaths } from "./ops-lib.ts";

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
  expect(errorsAfter((catalog) => { op(catalog, "attack-pawn").status = "done"; })[0]).toContain("$.ops[1].status must be one of");
});

test("ops catalog: bindings must match the schema enum, surface triggers and catalogued ops", () => {
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.filter((entry) => !(entry.surface === "block" && entry.kind === "modify-ice")); })).toEqual([`${OPS_CATALOG_PATH}: surface block schema kind modify-ice has no binding`]);
  expect(errorsAfter((catalog) => { catalog.bindings.splice(catalog.bindings.findIndex((entry) => entry.surface !== "block"), 0, { surface: "block", kind: "zz-invented", triggers: ["inCybernet"], disposition: "reserved" }); })).toEqual([`${OPS_CATALOG_PATH}: surface block binding zz-invented is not in its schema kinds`]);
  expect(errorsAfter((catalog) => { binding(catalog, "controller-core").triggers = ["on-play"]; })).toContain(`${OPS_CATALOG_PATH}: binding block/controller-core trigger on-play is not a block trigger`);
  expect(errorsAfter((catalog) => { binding(catalog, "area-attack").op = "missing-op"; })).toContain(`${OPS_CATALOG_PATH}: binding block/area-attack must name a catalogued op (got missing-op)`);
  expect(errorsAfter((catalog) => { binding(catalog, "custom").op = "area-attack"; })).toContain(`${OPS_CATALOG_PATH}: binding block/custom is reserved and must not name an op`);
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
  expect(errorsAfter((catalog) => { delete cardBinding(catalog, "gain-target-control").owner; })).toEqual([`${OPS_CATALOG_PATH}: binding card/gain-target-control is delegated and must name its owner files`]);
  expect(errorsAfter((catalog) => { (catalog as unknown as { surfaces: Array<Record<string, unknown>> }).surfaces[1]!.defaultTrigger = "inCybernet"; })).toContain(`${OPS_CATALOG_PATH}: surface card default trigger inCybernet is not one of its triggers`);
});

test("ops catalog: spec/data card effects must sit on a bound trigger and match their op params", () => {
  expect(errorsAfter((catalog) => { cardBinding(catalog, "place-pawn").triggers = ["on-play"]; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 kind place-pawn is not bound on on-attach`);
  expect(errorsAfter((catalog) => { op(catalog, "place-pawn").data = []; })).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 uses op place-pawn, whose data list omits cracker`);
  const strict = errorsAfter((catalog) => { op(catalog, "place-pawn").params = { type: "object", additionalProperties: false, properties: { target: { type: "string" } } }; });
  expect(strict).toContain(`${OPS_CATALOG_PATH}: spec/data/speedrunners/action-cards.json card cracker effect 0 does not match op place-pawn params: $.trigger is not allowed`);
  // The delegated Virus effect is owned by the attach path; its catalog binding alone covers it.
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
  const goList = base(BLOCK_VALIDATION_PATHS.go)!.replace(`"ValidateBlockAttack"`, `"ValidateBlockAttackRenamed"`);
  expect(errorsAfter(() => undefined, { [BLOCK_VALIDATION_PATHS.go]: goList })).toEqual([`${OPS_CATALOG_PATH}: blockValidatorOrder[4] validator ValidateBlockAttack is not listed in ${BLOCK_VALIDATION_PATHS.go}`]);
  const tsList = base(BLOCK_VALIDATION_PATHS.ts)!.replace(`"validateSpaceArrows"`, `"validateSpaceArrowz"`);
  expect(errorsAfter(() => undefined, { [BLOCK_VALIDATION_PATHS.ts]: tsList })).toEqual([`${OPS_CATALOG_PATH}: blockValidatorOrder[10] validator validateSpaceArrows is not listed in ${BLOCK_VALIDATION_PATHS.ts}`]);
  expect(errorsAfter((catalog) => { const order = (catalog as Ordered).blockValidatorOrder; order.push({ ...order[0]! }); })).toEqual([
    `${OPS_CATALOG_PATH}: blockValidatorOrder[12] repeats validator ValidateControlledPlacement`,
    `${OPS_CATALOG_PATH}: blockValidatorOrder[12] repeats validator validateControlledPlacement`,
  ]);
  expect(errorsAfter((catalog) => { (catalog as Ordered).blockValidatorOrder = (catalog as Ordered).blockValidatorOrder.filter((entry) => entry.go !== "ValidateBlockAttack"); })).toEqual([
    `${OPS_CATALOG_PATH}: op attack-pawn validator ValidateBlockAttack/validateBlockAttack is not in blockValidatorOrder`,
  ]);
  // Swapping the TS column of two op-less validators would let the mirrors run them in opposite orders.
  expect(errorsAfter((catalog) => {
    const order = (catalog as Ordered).blockValidatorOrder;
    [order[9]!.ts, order[10]!.ts] = [order[10]!.ts, order[9]!.ts];
  })).toEqual([
    `${OPS_CATALOG_PATH}: blockValidatorOrder[9] pairs Go ValidateSpaceEffects with TS validateSpaceArrows; the TS name must be the Go name with a lower-case first letter`,
    `${OPS_CATALOG_PATH}: blockValidatorOrder[10] pairs Go ValidateSpaceArrows with TS validateSpaceEffects; the TS name must be the Go name with a lower-case first letter`,
  ]);
  expect(errorsAfter((catalog) => { delete (catalog as Partial<Ordered>).blockValidatorOrder; })[0]).toContain("blockValidatorOrder");
});
