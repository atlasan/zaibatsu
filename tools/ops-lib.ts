// Semantic checks for spec/engine/ops.json, the effect-op catalog (ADR-0027).
// The engines never read the catalog: both mirrors' op registries are compared
// with it by their parity tests, and this module (called from
// tools/validate-spec.ts) keeps it consistent with the schemas, spec/data, the
// rule modules and the files it cites. Every check is pure over a file reader,
// so tests can overlay edited files on the real repository. spec/data is walked
// through the content packs (ADR-0028, T-DATA-034): every pack-declared file plus
// every extend result, each {use} resolved in the library of its pack's closure,
// and the cross-record engine constraints checked per composed play set.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isObject, schemaErrors, type Json, type Schema } from "./schema-lib.ts";
import { expandBehaviourEntry, parseBehaviours, type Behaviour, type BehaviourLibrary, type BehaviourSurface } from "../impl/ts/src/data/behaviours.ts";
import { materializeAllModes, packFiles, readPackData, readPackRegistry, type PackData, type PackRegistry } from "./pack-lib.ts";

export const OPS_CATALOG_PATH = "spec/engine/ops.json";
export const OPS_CATALOG_SCHEMA_PATH = "spec/schema/ops-catalog.schema.json";
/** The canonical effect vocabulary node schema (T-DATA-011); its vocab-* $defs are copied byte-identically into the embedding schemas. */
export const EFFECT_SCHEMA_PATH = "spec/schema/effect.schema.json";
/** Each schema embedding the vocabulary node, with the JSON pointer of the effect `oneOf` that must reference it. */
export const VOCABULARY_EMBEDDINGS = [
  { path: "spec/schema/block.schema.json", oneOf: "/$defs/effect/oneOf" },
  { path: "spec/schema/action-card.schema.json", oneOf: "/$defs/cardEffect/oneOf" },
] as const;
/** The ordered whole-block constructor validator lists each mirror runs for every block (T-DATA-007); both follow the catalog blockValidatorOrder (T-DATA-008). */
export const BLOCK_VALIDATION_PATHS = { go: "impl/go/internal/engine/block_validation.go", ts: "impl/ts/src/engine/block-validation.ts" } as const;

/** The shared pack's behaviours library (T-DATA-012), expanded by both loaders, and the schema of one behaviour.
 *  Every pack may declare a behaviours file; this is the shared library pack's (tests use it). */
export const BEHAVIOURS_PATH = "spec/data/shared/behaviours.json";
export const BEHAVIOUR_SCHEMA_PATH = "spec/schema/behaviour.schema.json";

/** Returns a repository file's text, or undefined when it does not exist. */
export type FileReader = (path: string) => string | undefined;

/** The repository this module lives in: the default pack registry when a caller passes none (tests overlay files
 *  on it through a reader; the pack.json descriptors themselves come from disk). */
const REPO_ROOT = resolve(import.meta.dir, "..");
/** Pack kinds whose records the official op data lists name (ADR-0028). */
const OFFICIAL_PACK_KINDS: ReadonlySet<string> = new Set(["base", "expansion", "promo"]);

export function repoReader(root: string): FileReader {
  return (path) => {
    const full = join(root, path);
    return existsSync(full) ? readFileSync(full, "utf8") : undefined;
  };
}

/** A reader that answers from `files` first, then from `base` (tests edit single files this way). */
export function overlayReader(base: FileReader, files: Record<string, string | undefined>): FileReader {
  return (path) => (path in files ? files[path] : base(path));
}

/** Keywords tools/schema-lib.ts understands. Anything else would be silently ignored, so it is rejected. */
const SUBSET_KEYWORDS = new Set([
  "type", "properties", "required", "additionalProperties", "items", "minItems", "maxItems", "uniqueItems",
  "enum", "const", "oneOf", "$ref", "minLength", "pattern", "minimum", "maximum", "$defs", "$comment", "title", "description",
]);

/** Keywords outside the schema-lib subset, and `additionalProperties` other than `false`, as "<path> ..." lines. */
export function subsetKeywordErrors(schema: unknown, path = "$"): string[] {
  if (!isObject(schema)) return [`${path} must be a schema object`];
  const errors: string[] = [];
  for (const [key, value] of Object.entries(schema)) {
    if (!SUBSET_KEYWORDS.has(key)) { errors.push(`${path} uses unsupported schema keyword ${key}`); continue; }
    if (key === "additionalProperties" && value !== false) errors.push(`${path} additionalProperties must be false when present`);
    if ((key === "properties" || key === "$defs") && isObject(value)) {
      for (const [name, child] of Object.entries(value)) errors.push(...subsetKeywordErrors(child, `${path}.${key}.${name}`));
    }
    if (key === "items") errors.push(...subsetKeywordErrors(value, `${path}.items`));
    if (key === "oneOf") {
      if (!Array.isArray(value)) errors.push(`${path}.oneOf must be an array`);
      else value.forEach((child, index) => errors.push(...subsetKeywordErrors(child, `${path}.oneOf[${index}]`)));
    }
  }
  return errors;
}

/** Resolves "<file>#/json/pointer" against the reader; undefined when the file or pointer is missing. */
function pointerValue(read: FileReader, ref: string): unknown {
  const [file, pointer = ""] = ref.split("#");
  const text = file ? read(file) : undefined;
  if (text === undefined) return undefined;
  let current: unknown = JSON.parse(text);
  for (const part of pointer.split("/").filter(Boolean)) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) current = current[Number(key)];
    else if (isObject(current)) current = current[key];
    else return undefined;
  }
  return current;
}

/** Rule ids declared by the registered rule modules (DOCS/registry.json class rule-module). */
function registeredRuleIds(read: FileReader): Set<string> {
  const ids = new Set<string>();
  const registry = read("DOCS/registry.json");
  if (registry === undefined) return ids;
  for (const document of (JSON.parse(registry) as { documents?: Array<{ path: string; class: string }> }).documents ?? []) {
    if (document.class !== "rule-module") continue;
    for (const match of (read(document.path) ?? "").matchAll(/^## ([A-Z]{2,4}-[A-Z]+-\d{3})\s+—/gm)) ids.add(match[1]!);
  }
  return ids;
}

interface CatalogEvidence { path: string; contains: string }
interface CatalogSurface { id: string; dispatch: "registry" | "legacy"; triggers: string[]; defaultTrigger?: string; schemaKinds: string[]; legacyOwner?: { go: string; ts: string } }
interface CatalogBinding { surface: string; kind: string; triggers: string[]; disposition: string; op?: string; owner?: { go: string; ts: string } }
interface CatalogVector {
  name: string; surface: string; trigger: string; effect: Json; spaces?: unknown[]; players?: number;
  expect: { search?: boolean; validate?: string; validateStrict?: string; demand?: number };
}
interface CatalogOp {
  id: string; class: string; status: string; params: Json; rules: string[]; data: string[]; dependsOn?: string[]; nodeParams?: string[]; suspends: string;
  actorScoped: boolean; selectors?: string[]; resolution: string | null; choice: string | null;
  eligibility: { search: string | null }; demand: boolean; validator: { go: string; ts: string } | null;
  handlers: { go: string; ts: string } | null; tests: { go: CatalogEvidence[]; ts: CatalogEvidence[] }; goldens: string[];
  vectors: CatalogVector[]; port?: CatalogPort;
}
/** A planned port of a legacy dispatcher onto the registry (T-DATA-010); tools/task-lib.ts turns it into an implement-op item. */
interface CatalogPort { surface: string; kinds: string[]; legacy: { go: string[]; ts: string[] }; order: number }
/** A `when` predicate (T-DATA-013): both mirrors register it from predicate_<snake>.go / predicate-<id>.ts. */
interface CatalogPredicate { id: string; params: Json; tests: { go: CatalogEvidence[]; ts: CatalogEvidence[] } }
interface Catalog { surfaces: CatalogSurface[]; ops: CatalogOp[]; bindings: CatalogBinding[]; predicates: CatalogPredicate[]; blockValidatorOrder: Array<{ go: string; ts: string }> }

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** JSON paths under `value` holding 0, false or "": Go cannot tell them from an absent field (T-DATA-016). */
export function zeroValuePaths(value: unknown, path = "$"): string[] {
  if (value === 0 || value === false || value === "") return [path];
  if (Array.isArray(value)) return value.flatMap((item, index) => zeroValuePaths(item, `${path}[${index}]`));
  if (isObject(value)) return Object.entries(value).flatMap(([key, item]) => zeroValuePaths(item, `${path}.${key}`));
  return [];
}

/** Problems with one op's shared vectors (T-DATA-006); both mirrors' catalog tests execute them. */
function vectorErrors(read: FileReader, op: CatalogOp, catalog: Catalog): string[] {
  const errors: string[] = [];
  const blockSchemaText = read("spec/schema/block.schema.json");
  const blockSchema = blockSchemaText === undefined ? undefined : (JSON.parse(blockSchemaText) as Schema);
  const effectFields = new Set(Object.keys((pointerValue(read, "spec/schema/block.schema.json#/$defs/effect/oneOf/1/properties") ?? {}) as Json));
  const names = new Set<string>();
  for (const vector of op.vectors) {
    const where = `op ${op.id} vector ${vector.name}`;
    if (names.has(vector.name)) errors.push(`${where} is not the only vector with that name`);
    names.add(vector.name);
    const surface = catalog.surfaces.find((entry) => entry.id === vector.surface);
    if (!catalog.bindings.some((binding) => binding.surface === vector.surface && binding.disposition === "op" && binding.op === op.id)) errors.push(`${where} surface ${vector.surface} has no binding dispatching to the op`);
    if (surface && !surface.triggers.includes(vector.trigger)) errors.push(`${where} trigger ${vector.trigger} is not a ${vector.surface} trigger`);
    for (const path of zeroValuePaths(vector.effect, "effect")) errors.push(`${where} ${path} is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`);
    if ("kind" in vector.effect) errors.push(`${where} effect must omit kind (the binding supplies it)`);
    if (vector.surface === "block") for (const key of Object.keys(vector.effect)) if (key !== "kind" && !effectFields.has(key)) errors.push(`${where} effect field ${key} is not a block effect field`);
    // Vector spaces are partial block spaces: every field present must be a valid block-space field.
    const spaceProperties = (pointerValue(read, "spec/schema/block.schema.json#/$defs/space/properties") ?? {}) as Json;
    for (const [index, space] of (vector.spaces ?? []).entries()) {
      if (!isObject(space)) { errors.push(`${where} spaces[${index}] must be an object`); continue; }
      for (const [key, value] of Object.entries(space)) {
        const schema = spaceProperties[key];
        if (!isObject(schema) || !blockSchema) { errors.push(`${where} spaces[${index}].${key} is not a block space field`); continue; }
        for (const error of schemaErrors(value, { ...schema, $defs: blockSchema.$defs })) errors.push(`${where} spaces[${index}].${key}: ${error}`);
      }
    }
    const { search, demand, validate, validateStrict } = vector.expect;
    if (search === undefined && demand === undefined && validate === undefined && validateStrict === undefined) errors.push(`${where} declares no expectation`);
    if ((validate !== undefined || validateStrict !== undefined) && vector.surface !== "block") errors.push(`${where} validate expectations run the block content validators and need a block vector`);
    if ((search !== undefined || demand !== undefined) && (vector.surface !== "block" || vector.trigger !== "inCybernet")) errors.push(`${where} search and demand expectations read the block inCybernet slot only`);
    if (search === true) {
      if (op.eligibility.search === null) errors.push(`${where} expects search eligibility, but the op declares none`);
      for (const error of schemaErrors(vector.effect, op.params)) errors.push(`${where} is search-eligible but does not match the op params: ${error}`);
    }
    if (demand !== undefined && vector.players === undefined) errors.push(`${where} expects a demand without a player count`);
    if (demand !== undefined && demand > 0 && !op.demand) errors.push(`${where} expects demand ${demand}, but the op declares no demand hook`);
  }
  return errors;
}
const bindingKey = (binding: { surface: string; kind: string }): string => `${binding.surface}/${binding.kind}`;

/** The marker every scaffold placeholder carries (tools/scaffold.ts); registered ops must not contain it. */
export const SCAFFOLD_TODO = "TODO(scaffold)";

/** Problems with an op's planned port (T-DATA-010): its surface, kinds and legacy files must exist, and a
 *  planned op's port must cover exactly the bindings that name it. */
function portErrors(read: FileReader, op: CatalogOp, catalog: Catalog, surfaces: Map<string, CatalogSurface>): string[] {
  const named = catalog.bindings.filter((binding) => binding.op === op.id && binding.disposition !== "op");
  const port = op.port;
  if (!port) return [];
  const errors: string[] = [];
  if (!surfaces.has(port.surface)) errors.push(`port names unknown surface ${port.surface}`);
  for (const kind of port.kinds) {
    if (!catalog.bindings.some((binding) => binding.surface === port.surface && binding.kind === kind && binding.op === op.id)) errors.push(`port kind ${port.surface}/${kind} has no binding naming the op`);
  }
  if (op.status === "planned") for (const binding of named) if (binding.surface !== port.surface || !port.kinds.includes(binding.kind)) errors.push(`binding ${bindingKey(binding)} names the op but is not in its port`);
  for (const path of [...port.legacy.go, ...port.legacy.ts]) if (read(path) === undefined) errors.push(`port legacy file ${path} does not exist`);
  if (catalog.ops.some((other) => other !== op && other.port?.order === port.order)) errors.push(`port order ${port.order} is not unique`);
  return errors;
}

/** One spec/data record the op checks walk: a file record of a pack-declared file, or an extend result. `label`
 *  starts each message (the file path, or `spec/data/<pack>/pack.json patches[<k>]`); `dataId` is the id an op's data
 *  list must name, undefined when the record is exempt (ADR-0028: official packs' file records are listed by their
 *  own id and an extend of an official record by its target id; homebrew file records, and extends of them, are
 *  exempt). */
interface DataRecord { pack: string; tree: Json; label: string; dataId: string | undefined }

/** The records of one collection: each declared file's records in pack id order, then each pack's extend results. */
function dataRecords(registry: PackRegistry, data: PackData, collection: "blocks" | "cards" | "pawns"): DataRecord[] {
  const records: DataRecord[] = [];
  for (const file of packFiles(registry, collection)) {
    const official = OFFICIAL_PACK_KINDS.has(registry.packs.get(file.pack)!.kind);
    for (const tree of data.records.get(file.pack)?.[collection] ?? []) if (isObject(tree)) records.push({ pack: file.pack, tree, label: file.path, dataId: official ? String(tree.id) : undefined });
  }
  for (const id of [...registry.packs.keys()].sort(compare)) {
    for (const result of data.extends.get(id) ?? []) {
      if (result.collection !== collection) continue;
      // The target's owner decides: an extend of an official record is listed by the target id, an extend of a
      // homebrew record (the patcher's own or another homebrew pack's) is exempt like the record it extends.
      const owner = registry.packs.get(data.origins.get(result.target)?.pack ?? "");
      const official = owner !== undefined && OFFICIAL_PACK_KINDS.has(owner.kind);
      records.push({ pack: id, tree: result.tree, label: `spec/data/${id}/pack.json patches[${result.index}]`, dataId: official ? result.patch.target : undefined });
    }
  }
  return records;
}

/** One effect authored on a legacy (Phase-5) surface in spec/data, with its kind removed. */
interface SurfaceInstance { surface: string; kind: string; trigger?: string; dataId: string | undefined; where: string; params: Json }

/** The effects spec/data authors on the Phase-5 surfaces (T-DATA-010), so their bindings and planned ops can be checked like block and card effects. */
function surfaceInstances(registry: PackRegistry, data: PackData): SurfaceInstance[] {
  const instances: SurfaceInstance[] = [];
  const add = (surface: string, effect: unknown, record: DataRecord, where: string): void => {
    if (!isObject(effect)) return;
    const { kind, ...params } = effect;
    instances.push({ surface, kind: String(kind), trigger: typeof effect.trigger === "string" ? effect.trigger : undefined, dataId: record.dataId, where, params });
  };
  for (const record of dataRecords(registry, data, "cards")) {
    const card = record.tree, at = `${record.label} card ${String(card.id)}`;
    const attach = isObject(card.attach) ? card.attach : {};
    (Array.isArray(attach.phaseEffects) ? attach.phaseEffects : []).forEach((effect, index) => add("attach-phase", effect, record, `${at} attach.phaseEffects ${index}`));
    add("elimination-prevention", attach.eliminationPrevention, record, `${at} attach.eliminationPrevention`);
    (Array.isArray(card.effects) ? card.effects : []).forEach((effect, index) => { if (isObject(effect) && effect.kind === "gain-target-control") add("card-attach", effect, record, `${at} effect ${index}`); });
  }
  for (const record of dataRecords(registry, data, "pawns")) {
    const pawn = record.tree, at = `${record.label} pawn ${String(pawn.id)}`;
    (Array.isArray(pawn.phaseEffects) ? pawn.phaseEffects : []).forEach((effect, index) => add("pawn-phase", effect, record, `${at} phaseEffects ${index}`));
    add("control-marker", pawn.controlMarkerEffect, record, `${at} controlMarkerEffect`);
  }
  for (const record of dataRecords(registry, data, "blocks")) {
    const block = record.tree, at = `${record.label} block ${String(block.id)}`;
    for (const space of Array.isArray(block.spaces) ? block.spaces.filter(isObject) : []) {
      add("space-effect", space.effect, record, `${at} space ${String(space.id)} effect`);
      add("space-modifier", space.modifier, record, `${at} space ${String(space.id)} modifier`);
    }
  }
  return instances;
}

/** Problems with the vocabulary schemas (T-DATA-011): spec/schema/effect.schema.json uses the schema-lib subset, and
 *  every embedding schema carries byte-identical vocab-* $defs and references vocab-node from its effect oneOf. */
export function vocabularyErrors(read: FileReader): string[] {
  const text = read(EFFECT_SCHEMA_PATH);
  if (text === undefined) return [`missing ${EFFECT_SCHEMA_PATH}`];
  const effect = JSON.parse(text) as Json;
  const errors = subsetKeywordErrors(effect).map((error) => `${EFFECT_SCHEMA_PATH} ${error}`);
  const defs = isObject(effect.$defs) ? effect.$defs : {};
  const names = Object.keys(defs).filter((name) => name.startsWith("vocab-"));
  if (!names.includes("vocab-node")) errors.push(`${EFFECT_SCHEMA_PATH} must define $defs.vocab-node`);
  for (const embedding of VOCABULARY_EMBEDDINGS) {
    const embeddingText = read(embedding.path);
    if (embeddingText === undefined) { errors.push(`missing ${embedding.path}`); continue; }
    const schema = JSON.parse(embeddingText) as Json;
    const copies = isObject(schema.$defs) ? schema.$defs : {};
    for (const name of names) {
      if (JSON.stringify(copies[name]) !== JSON.stringify(defs[name])) errors.push(`${embedding.path} $defs.${name} differs from ${EFFECT_SCHEMA_PATH}; copy it byte-identically`);
    }
    for (const name of Object.keys(copies)) if (name.startsWith("vocab-") && !names.includes(name)) errors.push(`${embedding.path} $defs.${name} is not defined by ${EFFECT_SCHEMA_PATH}`);
    const oneOf = pointerValue(read, `${embedding.path}#${embedding.oneOf}`);
    if (!Array.isArray(oneOf) || !oneOf.some((option) => isObject(option) && option.$ref === "#/$defs/vocab-node")) errors.push(`${embedding.path} ${embedding.oneOf} must reference #/$defs/vocab-node`);
  }
  return errors;
}

/** The legacy descriptor fields a primitive node's params may set on a surface: the descriptor's properties
 *  other than kind (and, for cards, trigger, which is the node's own). The engines' nodeEffect adapters accept
 *  these (effects.go nodeParamFields / effects.ts NODE_PARAM_FIELDS, tied to the schemas by the mirrored
 *  node-param-field tests) intersected with the op's catalog params (OpDef.Params / OpDef.params). */
function nodeParamFieldNames(read: FileReader, surface: string): Set<string> {
  const ref = surface === "block" ? "spec/schema/block.schema.json#/$defs/effect/oneOf/1/properties" : "spec/schema/action-card.schema.json#/$defs/genericCardEffect/properties";
  const fields = Object.keys((pointerValue(read, ref) ?? {}) as Json).filter((name) => name !== "kind" && name !== "trigger");
  return new Set(fields);
}

/** Violations of the vocab-op shape in spec/schema/effect.schema.json (unknown keys, wrong types, an empty
 *  trigger, a selector outside the enum) by one node, as the engines' strict node decoders would reject it. */
function effectNodeShapeErrors(read: FileReader, node: Json): string[] {
  const text = read(EFFECT_SCHEMA_PATH);
  if (text === undefined) return [`missing ${EFFECT_SCHEMA_PATH}`];
  const effect = JSON.parse(text) as Json;
  return schemaErrors(node, { $ref: "#/$defs/vocab-op", $defs: effect.$defs } as Schema);
}

/** Context for checking the vocabulary nodes spec/data authors (T-DATA-011). */
interface NodeContext {
  read: FileReader; catalog: Catalog; ops: Map<string, CatalogOp>; surface: string; trigger: string | undefined;
  /** The id the op's data list must name; undefined for a record the data lists exempt (ADR-0028: homebrew). */
  record: string | undefined; where: string;
}

/**
 * Problems with one authored vocabulary node and its composer steps (T-DATA-011), as the engines'
 * validateEffectNode would see them plus the catalog facts only the spec gate knows: the op is implemented or
 * blocked, a primitive is bound on the surface (and, on a block slot, on the slot), its params match the
 * catalog params and are descriptor fields, no 0/false/"" param, a node `target` exactly when the op declares
 * selectors and then one of them (T-DATA-013), a `when` naming a catalogued predicate with params matching its
 * schema (no 0/false/""), no trigger on a block slot node or a composer step, composer steps that never suspend
 * and, under a composer with selectors (for-each), are actor-scoped, an effect choice (`choice`, `optional`) on a
 * block only in the underControl slot (T-DATA-014), no primitive owned by a whole-block validator, and the op's
 * data list names the record (unless the record is exempt, ADR-0028).
 */
export function nodeErrors(context: NodeContext, node: unknown, parent?: CatalogOp): string[] {
  const { read, catalog, ops, surface, trigger, record, where } = context;
  if (!isObject(node)) return [`${where} must be an effect node object`];
  // The loaders expand {use} references only at block slots and card effects (T-DATA-012); a top-level reference
  // is expanded by useSite before this check, so one seen here sits inside a node (a composer step).
  if ("use" in node) return [`${where} is a {use} behaviour reference inside an effect node; the loaders expand references only at block slots and card effects (T-DATA-012)`];
  // Shape first, against spec/schema/effect.schema.json: the slot schemas check only a top-level node and the
  // sequence params schema types a step as a bare object, so a composer step reaches this check unvalidated.
  const shape = effectNodeShapeErrors(read, node);
  if (shape.length) return shape.map((error) => `${where} is not a valid effect node: ${error}`);
  const id = String(node.op);
  const op = ops.get(id);
  if (!op) return [`${where} names op ${id}, which spec/engine/ops.json does not catalogue`];
  if (op.status === "planned") return [`${where} names op ${id}, which is planned; only implemented or blocked ops can be authored`];
  const errors: string[] = [];
  const params = isObject(node.params) ? node.params : {};
  const selectors = op.selectors ?? [];
  if (node.target !== undefined && !selectors.length) errors.push(`${where} op ${id} takes no target selector`);
  if (node.target === undefined && selectors.length) errors.push(`${where} op ${id} needs a target selector (${selectors.join(", ")})`);
  if (node.target !== undefined && selectors.length && !selectors.includes(String(node.target))) errors.push(`${where} op ${id} target ${String(node.target)} is not one of its selectors (${selectors.join(", ")})`);
  const when = isObject(node.when) ? node.when : undefined;
  const predicate = when ? catalog.predicates.find((entry) => entry.id === when.test) : undefined;
  if (when && !predicate) errors.push(`${where} op ${id} has a when condition ${String(when.test)}, but spec/engine/ops.json catalogues no such predicate`);
  if (when && predicate) {
    const whenParams = isObject(when.params) ? when.params : {};
    for (const path of zeroValuePaths(whenParams, "when.params")) errors.push(`${where} op ${id} ${path} is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`);
    for (const error of schemaErrors(whenParams, predicate.params)) errors.push(`${where} op ${id} when ${predicate.id} params: ${error}`);
  }
  if (parent && op.suspends !== "never") errors.push(`${where} composer ${parent.id} step op ${id} suspends (${op.suspends}); composer steps must never suspend`);
  if (parent && parent.selectors?.length && !op.actorScoped) errors.push(`${where} composer ${parent.id} step op ${id} is not actor-scoped; its steps run once per selected actor`);
  if (parent && node.trigger !== undefined) errors.push(`${where} composer ${parent.id} step op ${id} must not carry a trigger`);
  if (!parent && surface === "block" && node.trigger !== undefined) errors.push(`${where} block slot effect node op ${id} must not carry a trigger`);
  // An effect choice (T-DATA-014) asks the source block's controller, whom only the underControl slot guarantees.
  if (op.class === "composer" && op.suspends === "pending-choice" && surface === "block" && trigger !== "underControl") errors.push(`${where} composer ${id} asks the source block's controller, so it belongs in the underControl slot`);
  for (const path of zeroValuePaths(params, "params")) errors.push(`${where} op ${id} ${path} is 0, false or "", which the Go mirror reads as absent (T-DATA-016)`);
  for (const error of schemaErrors(params, op.params)) errors.push(`${where} does not match op ${id} params: ${error}`);
  if (record !== undefined && !op.data.includes(record)) errors.push(`${where} uses op ${id}, whose data list omits ${record}`);
  if (op.class === "composer") {
    for (const name of op.nodeParams ?? []) {
      const steps = params[name];
      if (!Array.isArray(steps)) continue; // the params schema reports it
      steps.forEach((step, index) => errors.push(...nodeErrors({ ...context, where: `${where} ${name}[${index}]` }, step, op)));
    }
    return errors;
  }
  const binding = catalog.bindings.find((entry) => entry.surface === surface && entry.disposition === "op" && entry.op === id);
  if (!binding) return [...errors, `${where} op ${id} is not bound on the ${surface} surface`];
  if (trigger === undefined || !binding.triggers.includes(trigger)) errors.push(`${where} op ${id} is not bound on ${String(trigger)}`);
  const fields = nodeParamFieldNames(read, surface);
  for (const name of Object.keys(params)) if (!fields.has(name)) errors.push(`${where} op ${id} param ${name} is not a ${surface} descriptor field`);
  if (op.validator) errors.push(`${where} op ${id} is policed by a whole-block validator and cannot be authored as an effect node yet`);
  return errors;
}

/**
 * One spec/data effect site (T-DATA-012): a {use} reference must name a known behaviour that applies to the
 * site's surface, with values matching the behaviour's with schema, and expand as the loaders expand it. Returns
 * the effect to check further (the expansion, the authored value itself when it is no reference, or undefined
 * when the reference cannot be expanded).
 */
function useSite(library: BehaviourLibrary, authored: unknown, surface: BehaviourSurface, where: string): { errors: string[]; effect: unknown } {
  if (!isObject(authored) || !("use" in authored)) return { errors: [], effect: authored };
  const errors: string[] = [];
  const behaviour = typeof authored.use === "string" ? library.get(authored.use) : undefined;
  if (behaviour && isObject(authored.with)) for (const error of schemaErrors(authored.with, behaviour.with)) errors.push(`${where} with does not match behaviour ${behaviour.id}: ${error}`);
  try {
    return { errors, effect: expandBehaviourEntry(authored, library, surface, where) };
  } catch (error) {
    return { errors: [...errors, (error as Error).message], effect: undefined };
  }
}

/** Every {"$with"} object under `value`, with its JSON path. */
function withReferences(value: unknown, path: string): Array<{ path: string; ref: Json }> {
  if (Array.isArray(value)) return value.flatMap((item, index) => withReferences(item, `${path}[${index}]`));
  if (!isObject(value)) return [];
  if ("$with" in value) return [{ path, ref: value }];
  return Object.entries(value).flatMap(([key, item]) => withReferences(item, `${path}.${key}`));
}

/** The effect schema of a surface: the block slot effect or the action-card effect, with its schema's $defs. */
function surfaceEffectSchema(read: FileReader, surface: BehaviourSurface): Schema | undefined {
  const [path, ref] = surface === "block" ? ["spec/schema/block.schema.json", "#/$defs/effect"] : ["spec/schema/action-card.schema.json", "#/$defs/cardEffect"];
  const text = read(path);
  return text === undefined ? undefined : { $ref: ref, $defs: (JSON.parse(text) as Json).$defs };
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(sortedJson(a)) === JSON.stringify(sortedJson(b));
function sortedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedJson(value[key])]));
}

/**
 * Problems with every pack's behaviours library (T-DATA-012; each pack-declared behaviours file, ADR-0028), beyond
 * its schema (pack-lib's records phase binds the declared behaviour.schema.json): the loaders' strict parse (unknown
 * fields, unique ids); each with schema stays in the schema-lib subset, is an object schema with additionalProperties
 * false and requires only declared properties; every {"$with"} names a declared with property and is the only key of
 * its object; rules exist in a registered rule module; and every example's with matches the with schema and expands,
 * on each surface, to its `expands`, which is a valid effect for that surface. Ids unique across a closure and the
 * homebrew rules are pack-lib's; use sites in spec/data are checked by checkOpsCatalog.
 */
export function behaviourErrors(read: FileReader, registry: PackRegistry = readPackRegistry(REPO_ROOT)): string[] {
  const ruleIds = registeredRuleIds(read);
  return packFiles(registry, "behaviours").flatMap((file) => libraryErrors(read, file.path, ruleIds));
}

/** behaviourErrors for one behaviours file. */
function libraryErrors(read: FileReader, path: string, ruleIds: ReadonlySet<string>): string[] {
  const text = read(path);
  if (text === undefined) return [`missing ${path}`];
  let library: Map<string, Behaviour>;
  try { library = parseBehaviours(JSON.parse(text)); } catch (error) { return [`${path}: ${(error as Error).message}`]; }
  const errors: string[] = [];
  for (const behaviour of library.values()) {
    const where = `${path}: behaviour ${behaviour.id}`;
    const schema = isObject(behaviour.with) ? behaviour.with : {};
    for (const error of subsetKeywordErrors(schema, "with")) errors.push(`${where} ${error}`);
    if (schema.type !== "object" || schema.additionalProperties !== false) errors.push(`${where} with must be an object schema with additionalProperties false`);
    const properties = new Set(isObject(schema.properties) ? Object.keys(schema.properties) : []);
    for (const key of Array.isArray(schema.required) ? schema.required : []) if (!properties.has(String(key))) errors.push(`${where} with requires undeclared property ${String(key)}`);
    for (const { path, ref } of withReferences(behaviour.effect, "effect")) {
      if (Object.keys(ref).length !== 1 || typeof ref.$with !== "string") errors.push(`${where} ${path} must be {"$with": name} alone`);
      else if (!properties.has(ref.$with)) errors.push(`${where} ${path} names undeclared with property ${ref.$with}`);
    }
    for (const rule of behaviour.rules ?? []) if (!ruleIds.has(rule)) errors.push(`${where} cites rule ${rule}, which no registered rule module declares`);
    behaviour.examples.forEach((example, index) => {
      const at = `${where} example ${index}`;
      for (const error of schemaErrors(example.with, schema)) errors.push(`${at} with: ${error}`);
      for (const surface of behaviour.surfaces) {
        let expanded: unknown;
        try { expanded = expandBehaviourEntry({ use: behaviour.id, with: example.with }, library, surface, `example ${index}`); }
        catch (error) { errors.push(`${at} does not expand on ${surface}: ${(error as Error).message}`); continue; }
        if (!sameJson(expanded, example.expands)) errors.push(`${at} expands on ${surface} to ${JSON.stringify(expanded)}, not its expands`);
        const effectSchema = surfaceEffectSchema(read, surface);
        for (const error of effectSchema ? schemaErrors(example.expands, effectSchema) : [`missing the ${surface} effect schema`]) errors.push(`${at} expands is not a valid ${surface} effect: ${error}`);
      }
    });
  }
  return errors;
}

/** Kinds bound on a surface, in catalog order (bindings are sorted by kind). The block editor and its
 *  operator UI derive their effect-kind lists from this instead of hand-written copies (T-DATA-010). */
export function surfaceKinds(catalog: { bindings: Array<{ surface: string; kind: string }> }, surface: string): string[] {
  return catalog.bindings.filter((binding) => binding.surface === surface).map((binding) => binding.kind);
}

/** Every problem with the catalog as seen through `read`; empty when it is consistent. spec/data is walked through
 *  `registry`, the pack descriptors (default: this repository's), with each declared file read through `read`, so
 *  tests overlay edited data files on the real repository. */
export function checkOpsCatalog(read: FileReader, registry: PackRegistry = readPackRegistry(REPO_ROOT)): string[] {
  const text = read(OPS_CATALOG_PATH);
  if (text === undefined) return [`missing ${OPS_CATALOG_PATH}`];
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (error) { return [`cannot parse ${OPS_CATALOG_PATH}: ${(error as Error).message}`]; }
  const schemaText = read(OPS_CATALOG_SCHEMA_PATH);
  if (schemaText === undefined) return [`missing ${OPS_CATALOG_SCHEMA_PATH}`];
  const shape = schemaErrors(raw, JSON.parse(schemaText) as Schema);
  if (shape.length) return shape.map((error) => `${OPS_CATALOG_PATH}: ${error}`);
  const errors: string[] = [];
  const fail = (message: string): void => { errors.push(`${OPS_CATALOG_PATH}: ${message}`); };
  if (text !== `${JSON.stringify(raw, null, 2)}\n`) fail("is not canonically formatted (JSON.stringify(x, null, 2) plus newline)");
  const catalog = raw as Catalog;

  const opIds = catalog.ops.map((op) => op.id);
  if (opIds.join("\n") !== [...new Set(opIds)].sort(compare).join("\n")) fail("ops must be sorted by id with unique ids");
  const keys = catalog.bindings.map(bindingKey);
  const sortedKeys = [...catalog.bindings].sort((a, b) => compare(a.surface, b.surface) || compare(a.kind, b.kind)).map(bindingKey);
  if (keys.join("\n") !== [...new Set(sortedKeys)].join("\n")) fail("bindings must be sorted by surface then kind, one per (surface, kind)");
  const surfaceIds = catalog.surfaces.map((surface) => surface.id);
  if (new Set(surfaceIds).size !== surfaceIds.length) fail("surface ids must be unique");

  const ops = new Map(catalog.ops.map((op) => [op.id, op]));
  const surfaces = new Map(catalog.surfaces.map((surface) => [surface.id, surface]));
  const boundOps = new Set<string>();
  for (const binding of catalog.bindings) {
    const where = `binding ${bindingKey(binding)}`;
    const surface = surfaces.get(binding.surface);
    if (!surface) { fail(`${where} names unknown surface ${binding.surface}`); continue; }
    for (const trigger of binding.triggers) if (!surface.triggers.includes(trigger)) fail(`${where} trigger ${trigger} is not a ${binding.surface} trigger`);
    if (binding.disposition === "op") {
      const op = binding.op === undefined ? undefined : ops.get(binding.op);
      if (!op) fail(`${where} must name a catalogued op (got ${String(binding.op)})`);
      else if (op.status !== "implemented" && op.status !== "blocked") fail(`${where} binds op ${op.id}, which is ${op.status}; only implemented or blocked ops can be bound`);
      else boundOps.add(op.id);
      if (surface.dispatch === "legacy") fail(`${where} dispatches to an op, but surface ${surface.id} has no registry hook yet (dispatch legacy, surface-hook:${surface.id})`);
    } else if (binding.op !== undefined) {
      // A reserved or legacy binding may name the planned op it will dispatch to once that op is implemented
      // (bun tools/scaffold.ts op <id> flips it to "op"); a delegated kind belongs to another engine path.
      const op = ops.get(binding.op);
      if (binding.disposition === "delegated") fail(`${where} is delegated and must not name an op`);
      else if (!op) fail(`${where} names unknown op ${binding.op}`);
      else if (op.status !== "planned") fail(`${where} is ${binding.disposition} and names op ${op.id}, which is ${op.status}; a ${binding.disposition} binding may only name the planned op it will dispatch to`);
    }
    if (binding.disposition === "delegated" && !binding.owner) fail(`${where} is delegated and must name its owner files`);
    if (binding.disposition === "legacy" && surface.dispatch === "registry") fail(`${where} is legacy, but surface ${surface.id} dispatches through the registry (its hook has landed); bind it to its op`);
    else if (binding.disposition === "legacy" && !binding.owner && !surface.legacyOwner) fail(`${where} is legacy and must name its owner files (or its surface a legacyOwner)`);
    for (const path of binding.owner ? [binding.owner.go, binding.owner.ts] : []) if (read(path) === undefined) fail(`${where} owner ${path} does not exist`);
  }

  // Each surface's binding kinds equal the schema enums content may author on it, in both directions.
  for (const surface of catalog.surfaces) {
    if (surface.defaultTrigger !== undefined && !surface.triggers.includes(surface.defaultTrigger)) fail(`surface ${surface.id} default trigger ${surface.defaultTrigger} is not one of its triggers`);
    if (surface.dispatch === "legacy" && !surface.legacyOwner) fail(`surface ${surface.id} has dispatch legacy and must name its legacyOwner dispatcher files`);
    // A surface hook (T-DATA-017 to T-DATA-023) retires the legacy dispatcher with the last port.
    if (surface.dispatch === "registry" && surface.legacyOwner) fail(`surface ${surface.id} dispatches through the registry and must not name a legacyOwner`);
    for (const path of surface.legacyOwner ? [surface.legacyOwner.go, surface.legacyOwner.ts] : []) if (read(path) === undefined) fail(`surface ${surface.id} legacyOwner ${path} does not exist`);
    const schemaKinds = new Set<string>();
    for (const ref of surface.schemaKinds) {
      const value = pointerValue(read, ref);
      if (Array.isArray(value)) for (const kind of value) schemaKinds.add(String(kind));
      else if (typeof value === "string") schemaKinds.add(value);
      else fail(`surface ${surface.id} schemaKinds ${ref} must resolve to an enum or const`);
    }
    const bound = new Set(catalog.bindings.filter((binding) => binding.surface === surface.id).map((binding) => binding.kind));
    for (const kind of schemaKinds) if (!bound.has(kind)) fail(`surface ${surface.id} schema kind ${kind} has no binding`);
    for (const kind of bound) if (!schemaKinds.has(kind)) fail(`surface ${surface.id} binding ${kind} is not in its schema kinds`);
  }

  // The shared constructor order of the whole-block validators (T-DATA-008): unique names, each listed
  // in both mirrors' ordered lists, and each Go name paired with its idiomatic TS twin so the two order
  // columns cannot drift apart. The mirrors' order tests require each list to equal its column.
  for (const [index, entry] of catalog.blockValidatorOrder.entries()) {
    const where = `blockValidatorOrder[${index}]`;
    if (entry.go !== entry.ts.charAt(0).toUpperCase() + entry.ts.slice(1)) fail(`${where} pairs Go ${entry.go} with TS ${entry.ts}; the TS name must be the Go name with a lower-case first letter`);
    for (const mirror of ["go", "ts"] as const) {
      if (catalog.blockValidatorOrder.findIndex((other) => other[mirror] === entry[mirror]) !== index) fail(`${where} repeats validator ${entry[mirror]}`);
      const path = BLOCK_VALIDATION_PATHS[mirror];
      if (!(read(path) ?? "").includes(`"${entry[mirror]}"`)) fail(`${where} validator ${entry[mirror]} is not listed in ${path}`);
    }
  }

  const ruleIds = registeredRuleIds(read);
  for (const op of catalog.ops) {
    const where = `op ${op.id}`;
    for (const error of subsetKeywordErrors(op.params, "params")) fail(`${where} ${error}`);
    if (op.class === "primitive" && op.status !== "planned" && !boundOps.has(op.id)) fail(`${where} is ${op.status} but no binding dispatches to it`);
    // Composers (T-DATA-011) are reached only as vocabulary nodes: no binding names them, and each node param is an
    // array of child nodes in their params schema. Primitives take no node params.
    if (op.class === "composer") {
      if (catalog.bindings.some((binding) => binding.op === op.id)) fail(`${where} is a composer, so no binding may name it`);
      if (!op.nodeParams?.length) fail(`${where} is a composer and must declare nodeParams`);
      const properties = isObject(op.params.properties) ? op.params.properties : {};
      for (const name of op.nodeParams ?? []) if (!isObject(properties[name]) || properties[name].type !== "array") fail(`${where} node param ${name} must be an array property of its params`);
    } else if (op.nodeParams?.length) fail(`${where} is a primitive and cannot declare nodeParams`);
    // A composer suspends only by opening an effect choice (T-DATA-014): a PendingChoice of kind effect-choice
    // whose resolution is pending-effect-choice. Its children never suspend (no continuation stack yet, T-DATA-024).
    if (op.class === "composer" && op.suspends === "batch") fail(`${where} is a composer and can suspend only through an effect choice (pending-choice)`);
    if (op.class === "composer" && op.suspends === "pending-choice" && (op.choice !== "effect-choice" || op.resolution !== "pending-effect-choice")) fail(`${where} is a suspending composer, so its choice must be effect-choice and its resolution pending-effect-choice`);
    // Only a composer that iterates (for-each, T-DATA-013) takes a node target selector.
    if (op.class !== "composer" && op.selectors?.length) fail(`${where} is a primitive and cannot declare selectors`);
    if (op.selectors && op.selectors.join("\n") !== [...op.selectors].sort(compare).join("\n")) fail(`${where} selectors must be sorted`);
    for (const rule of op.rules) if (!ruleIds.has(rule)) fail(`${where} cites rule ${rule}, which no registered rule module declares`);
    for (const id of op.dependsOn ?? []) if (!ops.has(id)) fail(`${where} depends on unknown op ${id}`);
    if (op.handlers) {
      const snake = op.id.replaceAll("-", "_");
      if (op.handlers.go !== `impl/go/internal/engine/op_${snake}.go`) fail(`${where} Go handler must be impl/go/internal/engine/op_${snake}.go`);
      if (op.handlers.ts !== `impl/ts/src/engine/op-${op.id}.ts`) fail(`${where} TS handler must be impl/ts/src/engine/op-${op.id}.ts`);
      for (const path of [op.handlers.go, op.handlers.ts]) if (read(path) === undefined) fail(`${where} handler ${path} does not exist`);
    } else if (op.status !== "planned") {
      fail(`${where} is ${op.status} and must name its handler files`);
    }
    if (op.status === "planned" && op.handlers) fail(`${where} is planned and must not name handler files (bun tools/scaffold.ts op ${op.id} sets them)`);
    for (const [mirror, evidence] of [["go", op.tests.go], ["ts", op.tests.ts]] as const) {
      for (const { path, contains } of evidence) {
        const body = read(path);
        if (body === undefined) fail(`${where} ${mirror} test evidence ${path} does not exist`);
        else if (!body.includes(contains)) fail(`${where} ${mirror} test evidence ${path} does not contain ${JSON.stringify(contains)}`);
      }
    }
    for (const golden of op.goldens) if (read(golden) === undefined) fail(`${where} golden ${golden} does not exist`);
    // An unfinished scaffold cannot land: registered ops carry no TODO(scaffold) in their handlers or test
    // evidence, and an implemented op has a golden or test evidence in both mirrors (T-DATA-010).
    if (op.status !== "planned") {
      const files = [...(op.handlers ? [op.handlers.go, op.handlers.ts] : []), ...op.tests.go.map((entry) => entry.path), ...op.tests.ts.map((entry) => entry.path)];
      for (const path of [...new Set(files)]) if ((read(path) ?? "").includes(SCAFFOLD_TODO)) fail(`${where} is ${op.status}, but ${path} still contains ${SCAFFOLD_TODO}`);
    }
    if (op.status === "implemented" && !op.goldens.length && (!op.tests.go.length || !op.tests.ts.length)) fail(`${where} is implemented without a golden or test evidence in both mirrors`);
    for (const error of portErrors(read, op, catalog, surfaces)) fail(`${where} ${error}`);
    // The owning validator must be in the shared order (the blockValidatorOrder loop above wires each entry into both lists);
    // the mirrors' completeness tests check ownership.
    if (op.validator && !catalog.blockValidatorOrder.some((entry) => entry.go === op.validator!.go && entry.ts === op.validator!.ts)) {
      fail(`${where} validator ${op.validator.go}/${op.validator.ts} is not in blockValidatorOrder`);
    }
    for (const error of vectorErrors(read, op, catalog)) fail(error);
  }

  // `when` predicates (T-DATA-013): sorted unique ids, subset params schemas, the registering file in each mirror
  // (Go predicate_<snake>.go, TS predicate-<id>.ts) and test evidence in both mirrors.
  const predicateIds = catalog.predicates.map((predicate) => predicate.id);
  if (predicateIds.join("\n") !== [...new Set(predicateIds)].sort(compare).join("\n")) fail("predicates must be sorted by id with unique ids");
  for (const predicate of catalog.predicates) {
    const where = `predicate ${predicate.id}`;
    for (const error of subsetKeywordErrors(predicate.params, "params")) fail(`${where} ${error}`);
    const snake = predicate.id.replaceAll("-", "_");
    for (const path of [`impl/go/internal/engine/predicate_${snake}.go`, `impl/ts/src/engine/predicate-${predicate.id}.ts`]) if (read(path) === undefined) fail(`${where} handler ${path} does not exist`);
    for (const [mirror, evidence] of [["go", predicate.tests.go], ["ts", predicate.tests.ts]] as const) {
      if (!evidence.length) fail(`${where} has no ${mirror} test evidence`);
      for (const { path, contains } of evidence) {
        const body = read(path);
        if (body === undefined) fail(`${where} ${mirror} test evidence ${path} does not exist`);
        else if (!body.includes(contains)) fail(`${where} ${mirror} test evidence ${path} does not contain ${JSON.stringify(contains)}`);
      }
    }
  }

  // {use} references in spec/data are expanded as the loaders expand them, each in the behaviour library of the
  // dependency closure of the record's pack (ADR-0028), then checked like authored effects. spec/data is every
  // pack-declared file plus every extend result (T-DATA-034).
  const data = readPackData(read, registry);
  const libraryOf = (pack: string): BehaviourLibrary => data.libraries.get(pack) ?? new Map<string, Behaviour>();
  const omits = (record: DataRecord, op: CatalogOp): boolean => record.dataId !== undefined && !op.data.includes(record.dataId);

  // Every block effect in spec/data is typed (the engines reject string-form ids outside the
  // provisional-v1 fixture, T-DATA-009), bound on its slot and matches its op's params.
  const bindings = new Map(catalog.bindings.map((binding) => [bindingKey(binding), binding]));
  // Block underControl nodes that suspend and card effects on on-icebreak: both engines reject the pair (T-DATA-014)
  // within one GameData, so the pair is checked per composed play set once every block and card is read.
  const suspendingUnderControl: Array<{ pack: string; where: string; op: CatalogOp }> = [];
  const onIcebreak: Array<{ pack: string; card: string }> = [];
  for (const record of dataRecords(registry, data, "blocks")) {
    const block = record.tree;
    const effects = isObject(block.effects) ? block.effects : {};
    for (const [trigger, authored] of Object.entries(effects)) {
      const where = `${record.label} block ${String(block.id)} ${trigger}`;
      if (typeof authored === "string") { fail(`${where} is a legacy string-form effect id, rejected outside the provisional-v1 fixture`); continue; }
      const site = useSite(libraryOf(record.pack), authored, "block", where);
      for (const error of site.errors) fail(error);
      const effect = site.effect;
      if (!isObject(effect)) continue;
      if ("op" in effect) {
        const op = ops.get(String(effect.op));
        if (op && op.suspends !== "never" && trigger === "underControl") suspendingUnderControl.push({ pack: record.pack, where, op });
        for (const error of nodeErrors({ read, catalog, ops, surface: "block", trigger, record: record.dataId, where }, effect)) fail(error);
        continue;
      }
      const binding = bindings.get(`block/${String(effect.kind)}`);
      if (!binding) { fail(`${where} effect kind ${String(effect.kind)} has no block binding`); continue; }
      if (!binding.triggers.includes(trigger)) fail(`${where} effect kind ${binding.kind} is not bound on ${trigger}`);
      const op = binding.disposition === "op" && binding.op ? ops.get(binding.op) : undefined;
      if (!op) { fail(`${where} effect kind ${binding.kind} is ${binding.disposition}, not dispatched to an op`); continue; }
      const { kind: _kind, ...params } = effect;
      for (const error of schemaErrors(params, op.params)) fail(`${where} does not match op ${op.id} params: ${error}`);
      if (omits(record, op)) fail(`${where} uses op ${op.id}, whose data list omits ${String(record.dataId)}`);
    }
  }

  // Every card effect in spec/data is bound on its trigger (absent: the surface default) and is
  // either delegated to its owning engine path or matches its op's params.
  const cardSurface = surfaces.get("card");
  for (const record of cardSurface ? dataRecords(registry, data, "cards") : []) {
    const card = record.tree;
    // Each effect's trigger, and the suspending node ops: a suspending node (an effect choice, T-DATA-014) must be
    // its trigger's last effect, as both engines enforce (no continuation stack yet, T-DATA-024).
    const triggers: Array<string | undefined> = [];
    const suspending: Array<{ index: number; where: string; op: CatalogOp; trigger: string | undefined }> = [];
    for (const [index, authored] of (Array.isArray(card.effects) ? card.effects : []).entries()) {
      const where = `${record.label} card ${String(card.id)} effect ${index}`;
      const site = useSite(libraryOf(record.pack), authored, "card", where);
      for (const error of site.errors) fail(error);
      const effect = site.effect;
      if (!isObject(effect)) continue;
      triggers[index] = typeof effect.trigger === "string" ? effect.trigger : cardSurface!.defaultTrigger;
      if (triggers[index] === "on-icebreak") onIcebreak.push({ pack: record.pack, card: String(card.id) });
      if ("op" in effect) {
        const trigger = typeof effect.trigger === "string" ? effect.trigger : cardSurface!.defaultTrigger;
        const op = ops.get(String(effect.op));
        if (op && op.suspends !== "never") suspending.push({ index, where, op, trigger });
        for (const error of nodeErrors({ read, catalog, ops, surface: "card", trigger, record: record.dataId, where }, effect)) fail(error);
        continue;
      }
      const binding = bindings.get(`card/${String(effect.kind)}`);
      if (!binding) { fail(`${where} kind ${String(effect.kind)} has no card binding`); continue; }
      const trigger = typeof effect.trigger === "string" ? effect.trigger : cardSurface!.defaultTrigger;
      if (trigger === undefined || !binding.triggers.includes(trigger)) fail(`${where} kind ${binding.kind} is not bound on ${String(trigger)}`);
      if (binding.disposition === "delegated") continue;
      const op = binding.disposition === "op" && binding.op ? ops.get(binding.op) : undefined;
      if (!op) { fail(`${where} kind ${binding.kind} is ${binding.disposition}, not dispatched to an op`); continue; }
      const { kind: _kind, ...params } = effect;
      for (const error of schemaErrors(params, op.params)) fail(`${where} does not match op ${op.id} params: ${error}`);
      if (omits(record, op)) fail(`${where} uses op ${op.id}, whose data list omits ${String(record.dataId)}`);
    }
    for (const { index, where, op, trigger } of suspending) {
      if (triggers.slice(index + 1).includes(trigger)) fail(`${where} op ${op.id} suspends (${op.suspends}), so it must be the last effect for trigger ${String(trigger)} (no continuation stack yet, T-DATA-024)`);
    }
  }
  // A successful Icebreak resolves the block's underControl effect before the card's on-icebreak effects, so a
  // suspending underControl node cannot coexist with any on-icebreak card effect in one play set (no continuation
  // stack yet, T-DATA-024). Every record of a play pack is in play, so membership is the record's pack; a mode that
  // does not compose is reported by pack-lib's materialization phase.
  if (suspendingUnderControl.length && onIcebreak.length) {
    const reported = new Set<string>();
    for (const { composition } of [...materializeAllModes(data, registry).modes.values()]) {
      const playing = new Set(composition.playPacks);
      const card = onIcebreak.find((entry) => playing.has(entry.pack));
      if (!card) continue;
      for (const { pack, where, op } of suspendingUnderControl) {
        if (!playing.has(pack)) continue;
        const message = `${where} op ${op.id} suspends (${op.suspends}), so no card may have an on-icebreak effect (card ${card.card} resolves one after it; no continuation stack yet, T-DATA-024)`;
        if (!reported.has(message)) { reported.add(message); fail(message); }
      }
    }
  }

  // Every spec/data effect on a catalogued Phase-5 surface is bound (on its authored trigger, when it has one)
  // and, when its binding names an op (planned for a legacy port), matches that op's params and data list.
  for (const instance of surfaceInstances(registry, data)) {
    if (!surfaces.has(instance.surface)) continue;
    const binding = bindings.get(`${instance.surface}/${instance.kind}`);
    if (!binding) { fail(`${instance.where} kind ${instance.kind} has no ${instance.surface} binding`); continue; }
    if (instance.trigger !== undefined && !binding.triggers.includes(instance.trigger)) fail(`${instance.where} kind ${binding.kind} is not bound on ${instance.trigger}`);
    const op = binding.op === undefined ? undefined : ops.get(binding.op);
    if (!op) continue;
    for (const error of schemaErrors(instance.params, op.params)) fail(`${instance.where} does not match op ${op.id} params: ${error}`);
    if (instance.dataId !== undefined && !op.data.includes(instance.dataId)) fail(`${instance.where} uses op ${op.id}, whose data list omits ${instance.dataId}`);
  }
  return errors;
}

/** The catalog problems in the repository at `root` (tools/validate-spec.ts). */
export function opsCatalogErrors(root: string, registry: PackRegistry = readPackRegistry(root)): string[] {
  const read = repoReader(root);
  return [...checkOpsCatalog(read, registry), ...vocabularyErrors(read)];
}
