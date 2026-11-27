import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { checkOpsCatalog, OPS_CATALOG_PATH, opsCatalogErrors, overlayReader, repoReader, subsetKeywordErrors } from "./ops-lib.ts";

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
  expect(errorsAfter((catalog) => { catalog.bindings = catalog.bindings.filter((entry) => entry.kind !== "modify-ice"); })).toEqual([`${OPS_CATALOG_PATH}: surface block schema kind modify-ice has no binding`]);
  expect(errorsAfter((catalog) => { catalog.bindings.push({ surface: "block", kind: "zz-invented", triggers: ["inCybernet"], disposition: "reserved" }); })).toEqual([`${OPS_CATALOG_PATH}: surface block binding zz-invented is not in its schema kinds`]);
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
  expect(errorsAfter((catalog) => { op(catalog, "area-attack").params = { type: "object", not: {} }; })).toContain(`${OPS_CATALOG_PATH}: op area-attack params uses unsupported schema keyword not`);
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
