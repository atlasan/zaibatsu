// Content-pack registry and checks (ADR-0028, DOCS/content-packs.md). Every directory under spec/data/ is a pack
// declared by its pack.json; this module reads them with the same strict decode as the loaders
// (impl/ts/src/data/packs.ts) plus a schema-lib check, and reports the rules the schema subset cannot express. Pure
// apart from reading files under `root` (or through a FileReader), so tests run it on fixture repositories.
//
// Three check phases, each run from tools/validate-spec.ts:
// - "structure" (T-DATA-031): identity, kinds, dependencies, declared files, rule docs, provenance;
// - "records" (T-DATA-032, completed in T-DATA-034): every declared file against its declared schema, record ids,
//   pack identity, homebrew prefixes and provisional flags, mode sources, products, card attach rules;
// - "materialization" (T-DATA-034): every mode of every playable pack composed by composePacks, then the source
//   rules, references and executable-mode rules on its play set, and every extend result checked like a record.
// manifestEntries derives the validation manifest from the declarations. Every message names the file to change
// and how to fix it.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { composePacks, decodePack, mergePatch, PACK_COLLECTIONS, PACK_PLAY_COLLECTIONS, packLoadOrder, type Composition, type Pack, type PackCollection, type PackKind, type PackPatch, type PackPlayCollection, type PackRecords } from "../impl/ts/src/data/packs.ts";
import { expandBehaviourEntry, parseBehaviours, type Behaviour, type BehaviourLibrary } from "../impl/ts/src/data/behaviours.ts";
import { allowComment, collectionSchema, isObject, schemaErrors, type Schema } from "./schema-lib.ts";
import { blockSourceErrors, controlCardSourceErrors, expandedSourceBlocks } from "./validate-blocks.ts";

export const PACK_SCHEMA_PATH = "spec/schema/pack.schema.json";
/** Files allowed directly in spec/data/. block-layout-overrides.json is editor-only and belongs to no pack (T-DATA-045). */
export const TOP_LEVEL_DATA_FILES: readonly string[] = ["block-layouts.json", "block-layout-overrides.json"];

/** The record kind of each collection, as provenance and knowledge keys write it (`<kind>/<id>`). */
export const COLLECTION_KIND: Readonly<Record<PackCollection, string>> = {
  behaviours: "behaviour", blocks: "block", pawns: "pawn", cards: "action-card", mode: "mode",
  controlCards: "control-card", threats: "threat", missions: "mission", modes: "mode",
};
/** The schema each collection's file validates against: pack.schema.json pins it by const. */
export const COLLECTION_SCHEMA: Readonly<Record<PackCollection, string>> = {
  behaviours: "spec/schema/behaviour.schema.json", blocks: "spec/schema/block.schema.json", pawns: "spec/schema/pawn.schema.json",
  cards: "spec/schema/action-card.schema.json", mode: "spec/schema/mode.schema.json", controlCards: "spec/schema/control-card.schema.json",
  threats: "spec/schema/threat.schema.json", missions: "spec/schema/mission-card.schema.json", modes: "spec/schema/mode.schema.json",
};
/** The conventional file name of each collection inside a pack directory. */
export const DEFAULT_FILE: Readonly<Record<PackCollection, string>> = {
  behaviours: "behaviours.json", blocks: "blocks.json", pawns: "pawns.json", cards: "action-cards.json", mode: "mode.json",
  controlCards: "control-cards.json", threats: "threats.json", missions: "missions.json", modes: "modes.json",
};

const OFFICIAL_KINDS: ReadonlySet<PackKind> = new Set(["base", "expansion", "promo"]);

export interface PackRegistry { packs: Map<string, Pack>; errors: string[] }
/** One declared data file; `path` is repository-relative. */
export interface DeclaredFile { pack: string; collection: PackCollection; path: string; schema: string }

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const packJsonPath = (id: string): string => `spec/data/${id}/pack.json`;
function readJsonAt(root: string, path: string): unknown {
  const full = join(root, path);
  if (!existsSync(full)) return undefined;
  try { return JSON.parse(readFileSync(full, "utf8")) as unknown; } catch { return undefined; }
}

/** Every pack under `root`/spec/data, decoded strictly and checked against pack.schema.json. A pack that fails
 *  to decode is reported and left out; a schema failure is reported and the pack kept for further checks. */
export function readPackRegistry(root: string): PackRegistry {
  const packs = new Map<string, Pack>();
  const errors: string[] = [];
  const dataDir = join(root, "spec/data");
  if (!existsSync(dataDir)) return { packs, errors: ["spec/data/ is missing"] };
  const schema = readJsonAt(root, PACK_SCHEMA_PATH);
  if (!isObject(schema)) errors.push(`${PACK_SCHEMA_PATH} is missing or not valid JSON`);
  for (const entry of readdirSync(dataDir, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name))) {
    if (entry.isFile()) {
      if (!TOP_LEVEL_DATA_FILES.includes(entry.name)) errors.push(`spec/data/${entry.name} is not inside a pack; move it into spec/data/<pack>/ and declare it in that pack.json (allowed top-level files: ${TOP_LEVEL_DATA_FILES.join(", ")})`);
      continue;
    }
    if (!entry.isDirectory()) continue;
    const path = packJsonPath(entry.name);
    if (!existsSync(join(root, path))) {
      errors.push(`spec/data/${entry.name}/ has no pack.json; every directory under spec/data/ is a content pack: add ${path} (DOCS/content-packs.md)`);
      continue;
    }
    const raw = readFileSync(join(root, path), "utf8");
    let pack: Pack;
    try { pack = decodePack(entry.name, raw); }
    catch (error) { errors.push(`${path}: ${(error as Error).message}`); continue; }
    if (isObject(schema)) for (const message of schemaErrors(JSON.parse(raw), schema as Schema)) errors.push(`${path}: ${message} (${PACK_SCHEMA_PATH})`);
    packs.set(pack.id, pack);
  }
  return { packs, errors };
}

/** The dependency closure of a pack in load order (root last). Throws on an unknown pack or a cycle. */
export function packClosure(registry: PackRegistry, id: string): Pack[] {
  return packLoadOrder(id, (dependency) => registry.packs.get(dependency));
}

/** Declared data files in pack id order, then canonical collection order; optionally one collection only. */
export function packFiles(registry: PackRegistry, collection?: PackCollection): DeclaredFile[] {
  return [...registry.packs.values()].sort((a, b) => compare(a.id, b.id)).flatMap((pack) =>
    PACK_COLLECTIONS.filter((name) => (collection === undefined || name === collection) && pack.files[name] !== undefined).map((name) => {
      const file = pack.files[name]!;
      return { pack: pack.id, collection: name, path: `spec/data/${pack.id}/${file.path}`, schema: file.schema };
    }));
}

/** The pack whose directory holds a repository-relative path, if any. */
export function packOfPath(registry: PackRegistry, path: string): Pack | undefined {
  const match = /^spec\/data\/([^/]+)\//.exec(path.replaceAll("\\", "/"));
  return match ? registry.packs.get(match[1]!) : undefined;
}

/** spec/provenance/<id>.json for an official pack, or for a homebrew pack that has one; otherwise null. */
export function packProvenancePath(root: string, pack: Pack): string | null {
  const path = `spec/provenance/${pack.id}.json`;
  if (OFFICIAL_KINDS.has(pack.kind)) return path;
  return pack.kind === "homebrew" && existsSync(join(root, path)) ? path : null;
}

/** Packs with rule docs by rules.prefix (the first pack in id order wins a duplicate; packErrors reports it). */
export function packByRulePrefix(registry: PackRegistry): Map<string, Pack> {
  const byPrefix = new Map<string, Pack>();
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) if (pack.rules && !byPrefix.has(pack.rules.prefix)) byPrefix.set(pack.rules.prefix, pack);
  return byPrefix;
}

/** The open rule-id prefix (pack.schema.json `rules.prefix`: two to four capitals) as a regex source with one
 *  capture group (T-DATA-037). The rule-id regexes in the tools (task-lib, rules-coverage, validate-docs,
 *  ops-lib) and the rule-id schema patterns keep literal `[A-Z]{2,4}` prefixes
 *  next to their membership checks; pack-lib.test asserts every one of them matches this source and the
 *  pack.schema.json `rules.prefix` pattern, so widening the prefix fails a test until all of them follow. */
export const RULE_PREFIX = "([A-Z]{2,4})";

/** The open rule-id prefix group plus the membership check a tool runs on each captured prefix: a prefix no pack
 *  declares as `rules.prefix` is an error, never an implied new game. */
export function rulePrefixPattern(registry: PackRegistry): { group: string; registered: (prefix: string) => boolean } {
  const byPrefix = packByRulePrefix(registry);
  return { group: RULE_PREFIX, registered: (prefix) => byPrefix.has(prefix) };
}

/** Repository facts the pack checks compare against. */
export interface PackContext {
  catalogGames: ReadonlySet<string>;
  recipeGames: ReadonlyMap<string, string>;
  taxonomyTags: ReadonlySet<string>;
  /** spec/inventory.json products (id and game) and mode ids. */
  inventoryProducts: ReadonlyArray<{ id: string; game: string }>;
  inventoryModes: readonly string[];
}

/** Reads the source catalog games, the ingest recipe games (game -> recipe path), the knowledge taxonomy tags and
 *  the spec/inventory.json products and modes. */
export function packContext(root: string): PackContext {
  const catalog = readJsonAt(root, "DOCS/artifacts/source-catalog.json");
  const assets = isObject(catalog) && Array.isArray(catalog.assets) ? catalog.assets.filter(isObject) : [];
  const recipeGames = new Map<string, string>();
  const recipeDir = join(root, "spec/ingest");
  if (existsSync(recipeDir)) {
    for (const name of readdirSync(recipeDir).filter((file) => file.endsWith(".recipe.json")).sort(compare)) {
      const recipe = readJsonAt(root, `spec/ingest/${name}`);
      if (isObject(recipe) && typeof recipe.game === "string") recipeGames.set(recipe.game, `spec/ingest/${name}`);
    }
  }
  const taxonomy = readJsonAt(root, "spec/knowledge/taxonomy.json");
  const tags = isObject(taxonomy) && Array.isArray(taxonomy.tags) ? taxonomy.tags.filter(isObject) : [];
  const inventory = readJsonAt(root, "spec/inventory.json");
  const listed = (key: string): Record<string, unknown>[] => (isObject(inventory) && Array.isArray(inventory[key]) ? inventory[key].filter(isObject) : []);
  return {
    catalogGames: new Set(assets.map((asset) => asset.game).filter((game): game is string => typeof game === "string")),
    recipeGames,
    taxonomyTags: new Set(tags.map((tag) => tag.tag).filter((tag): tag is string => typeof tag === "string")),
    inventoryProducts: listed("products").map((product) => ({ id: String(product.id), game: String(product.game) })),
    inventoryModes: listed("modes").map((mode) => mode.id).filter((id): id is string => typeof id === "string"),
  };
}

/** The ids of the records a pack's declared file holds (`mode` is a single record). Missing or unreadable files hold none. */
function fileRecordIds(root: string, pack: Pack, collection: PackCollection): string[] {
  return fileRecords(root, pack, collection).map((record) => record.id).filter((id): id is string => typeof id === "string");
}

/** A declared file's records (`mode` is a single record); a missing or unreadable file holds none. */
function fileRecords(root: string, pack: Pack, collection: PackCollection): Record<string, unknown>[] {
  const file = pack.files[collection];
  if (!file) return [];
  const content = readJsonAt(root, `spec/data/${pack.id}/${file.path}`);
  if (!isObject(content)) return [];
  if (collection === "mode") return [content];
  const records = content[collection];
  return Array.isArray(records) ? records.filter(isObject) : [];
}

/** Pack check phases (see the module comment). */
export type PackPhase = "structure" | "records" | "materialization";

/** Every violation of the pack rules for `phase`. */
export function packErrors(root: string, registry: PackRegistry, ctx: PackContext, phase: PackPhase = "structure"): string[] {
  if (phase === "structure") return structureErrors(root, registry, ctx);
  const data = readPackData(rootReader(root), registry);
  return phase === "records" ? recordErrors(registry, ctx, data) : materializationErrors(registry, data);
}

/** Returns a repository file's text, or undefined when it does not exist (tools/ops-lib.ts FileReader). */
export type FileReader = (path: string) => string | undefined;

/** A FileReader over the files under `root`. */
export function rootReader(root: string): FileReader {
  return (path) => {
    const full = join(root, path);
    return existsSync(full) ? readFileSync(full, "utf8") : undefined;
  };
}

type Json = Record<string, unknown>;
/** The layout a block without layoutId uses (both loaders' default). */
const STANDARD_LAYOUT = "standard-seven-zone-2-3-2-pointy";
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]+$/.test(value);

/** Where a file record is declared. */
export interface RecordOrigin { pack: string; collection: PackCollection; path: string; index: number }
/** One extend patch's result, built as composePacks builds it (RFC 7396 merge over the target file record of a
 *  pack in the patcher's closure). Patches composePacks would reject are left out; the materialization phase reports them. */
export interface ExtendResult { pack: string; collection: PackPlayCollection; index: number; patch: PackPatch; target: Json; tree: Json }
/** Every pack's declared files read through one reader: raw record trees (as the loaders parse them), where each
 *  file record is declared, the behaviour library of each pack's closure and each pack's extend results. */
export interface PackData {
  read: FileReader;
  /** Parsed declared files by repository-relative path (missing or unparseable files are absent). */
  files: Map<string, unknown>;
  records: Map<string, PackRecords>;
  origins: Map<unknown, RecordOrigin>;
  /** The behaviours of every pack in a pack's dependency closure, merged in load order (first id wins). */
  libraries: Map<string, BehaviourLibrary>;
  extends: Map<string, ExtendResult[]>;
  /** Declared files that do not parse. */
  errors: string[];
}

/** Reads every pack's declared files through `read`. */
export function readPackData(read: FileReader, registry: PackRegistry): PackData {
  const data: PackData = { read, files: new Map(), records: new Map(), origins: new Map(), libraries: new Map(), extends: new Map(), errors: [] };
  const packs = [...registry.packs.values()].sort((a, b) => compare(a.id, b.id));
  for (const pack of packs) {
    const records: PackRecords = {};
    for (const collection of PACK_COLLECTIONS) {
      const file = pack.files[collection];
      if (!file) continue;
      const path = `spec/data/${pack.id}/${file.path}`;
      const text = read(path);
      let content: unknown;
      if (text === undefined) continue; // the structure phase reports a missing declared file
      try { content = JSON.parse(text); } catch (error) { data.errors.push(`${path}: cannot parse: ${(error as Error).message}; fix the JSON`); continue; }
      data.files.set(path, content);
      const list = collection === "mode" ? (isObject(content) ? [content] : []) : isObject(content) && Array.isArray(content[collection]) ? content[collection] as unknown[] : [];
      list.forEach((tree, index) => { if (isObject(tree)) data.origins.set(tree, { pack: pack.id, collection, path, index }); });
      records[collection] = list;
    }
    data.records.set(pack.id, records);
  }
  const behaviours = new Map<string, Map<string, Behaviour>>();
  for (const pack of packs) {
    const file = pack.files.behaviours;
    const content = file ? data.files.get(`spec/data/${pack.id}/${file.path}`) : undefined;
    if (content === undefined) continue;
    try { behaviours.set(pack.id, parseBehaviours(content)); } catch { /* ops-lib behaviourErrors reports a malformed library */ }
  }
  for (const pack of packs) {
    let closure: Pack[];
    try { closure = packClosure(registry, pack.id); } catch { continue; } // the structure phase reports it
    const library = new Map<string, Behaviour>();
    for (const member of closure) for (const [id, behaviour] of behaviours.get(member.id) ?? []) if (!library.has(id)) library.set(id, behaviour);
    data.libraries.set(pack.id, library);
    data.extends.set(pack.id, buildExtends(data, closure, pack));
  }
  return data;
}

/** A pack's extend results (closure = its load order, the pack last). */
function buildExtends(data: PackData, closure: Pack[], pack: Pack): ExtendResult[] {
  const results: ExtendResult[] = [];
  (pack.patches ?? []).forEach((patch, index) => {
    if (!(PACK_PLAY_COLLECTIONS as readonly string[]).includes(patch.collection)) return;
    const set: unknown = patch.set;
    if (!isObject(set) || Object.hasOwn(set, "id") || Object.hasOwn(set, "expansion")) return;
    let target: Json | undefined;
    for (const member of closure) {
      const found = (data.records.get(member.id)?.[patch.collection] ?? []).find((record) => isObject(record) && record.id === patch.target);
      if (isObject(found)) { target = found; break; }
    }
    if (!target) return;
    const tree = mergePatch(target, set) as Json;
    tree.id = patch.id;
    if (Object.hasOwn(target, "expansion")) tree.expansion = pack.id;
    results.push({ pack: pack.id, collection: patch.collection, index, patch, target, tree });
  });
  return results;
}

/** One composed mode: the play set composePacks builds for a mode of a playable pack (its owner as load root). */
export interface MaterializedMode { pack: string; mode: string; composition: Composition }

/** Composes one mode of `packId` (its default mode when `modeId` is absent) from the declared files. Throws
 *  composePacks' error. */
export function materialize(source: string | PackData, registry: PackRegistry, packId: string, modeId?: string): Composition {
  const data = typeof source === "string" ? readPackData(rootReader(source), registry) : source;
  const order = packClosure(registry, packId);
  return composePacks(order, new Map(order.map((pack) => [pack.id, data.records.get(pack.id) ?? {}])), modeId);
}

/** The pack a composePacks message blames: the patching pack, the pack holding a record without an id or a duplicate
 *  id (the later one of two), or else the load root (mode selection). */
function faultPack(message: string, root: string): string {
  const named = /^pack (\S+) patch /.exec(message) ?? /^pack (\S+) \S+ record \d+ has no id$/.exec(message)
    ?? / in pack (\S+)$/.exec(message) ?? / in packs \S+ and (\S+)$/.exec(message);
  return named?.[1] ?? root;
}

/** Every mode of every non-library pack composed with its owning pack as load root, keyed `<pack>/<mode>`, plus
 *  each composition failure once (a pack without modes is composed only to surface its patch errors). Packs are
 *  composed in registry-wide dependency order, so a failure shared by several modes is reported by the lowest pack
 *  that reaches it, and against the pack.json of the pack the message blames. */
export function materializeAllModes(source: string | PackData, registry: PackRegistry): { modes: Map<string, MaterializedMode>; errors: string[] } {
  const data = typeof source === "string" ? readPackData(rootReader(source), registry) : source;
  const modes = new Map<string, MaterializedMode>();
  const errors: string[] = [];
  const reported = new Set<string>();
  const report = (pack: string, mode: string | undefined, message: string): void => {
    if (reported.has(message)) return;
    reported.add(message);
    const fault = faultPack(message, pack);
    const subject = mode === undefined ? `pack${fault === pack ? "" : ` ${pack}`}` : `mode ${mode}${fault === pack ? "" : ` of pack ${pack}`}`;
    errors.push(`spec/data/${fault}/pack.json: ${subject} does not compose: ${message}; fix the pack descriptors or records it names`);
  };
  for (const pack of registryOrder(registry)) {
    if (pack.kind === "library") continue;
    let order: Pack[];
    try { order = packClosure(registry, pack.id); } catch { continue; } // the structure phase reports it
    const records = new Map(order.map((member) => [member.id, data.records.get(member.id) ?? {}]));
    const own = data.records.get(pack.id) ?? {};
    const ids = [...(own.mode ?? []), ...(own.modes ?? [])].map((tree) => (isObject(tree) && typeof tree.id === "string" ? tree.id : undefined)).filter((id): id is string => id !== undefined);
    if (!ids.length) {
      if (!pack.patches?.length) continue;
      try { composePacks(order, records); }
      catch (error) { if (!/ declares no default mode$/.test((error as Error).message)) report(pack.id, undefined, (error as Error).message); }
      continue;
    }
    for (const id of ids) {
      try { modes.set(`${pack.id}/${id}`, { pack: pack.id, mode: id, composition: composePacks(order, records, id) }); }
      catch (error) { report(pack.id, id, (error as Error).message); }
    }
  }
  return { modes, errors };
}

/** The pack whose mode plays spec/inventory.json mode `inventoryModeId`: a mode whose sourceId is that id, or with no
 *  sourceId whose id is. Throws when no mode or several modes claim it. */
export function modeOwner(source: string | PackData, registry: PackRegistry, inventoryModeId: string): string {
  const data = typeof source === "string" ? readPackData(rootReader(source), registry) : source;
  const owners: string[] = [];
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    const own = data.records.get(pack.id) ?? {};
    for (const mode of [...(own.mode ?? []), ...(own.modes ?? [])].filter(isObject)) {
      const source = typeof mode.sourceId === "string" ? mode.sourceId : mode.id;
      if (source === inventoryModeId) owners.push(pack.id);
    }
  }
  if (owners.length !== 1) throw new Error(owners.length ? `inventory mode ${inventoryModeId} is claimed by modes of several packs (${owners.join(", ")})` : `inventory mode ${inventoryModeId} is claimed by no pack mode`);
  return owners[0]!;
}

/** A card with its effects' {use} references expanded (a reference that cannot expand stays as authored). */
function expandedCard(card: Json, library: BehaviourLibrary, site: string): { card: Json; errors: string[] } {
  if (!Array.isArray(card.effects)) return { card, errors: [] };
  const errors: string[] = [];
  const effects = card.effects.map((effect, index) => {
    try { return expandBehaviourEntry(effect, library, "card", `${site}[${index}]`); } catch (error) { errors.push((error as Error).message); return effect; }
  });
  return { card: { ...card, effects }, errors };
}

/** A block with its slots' {use} references expanded (a reference that cannot expand stays as authored). */
function expandedBlock(block: Json, library: BehaviourLibrary, site: string): { block: Json; errors: string[] } {
  if (!isObject(block.effects)) return { block, errors: [] };
  const errors: string[] = [];
  const effects = { ...block.effects };
  for (const slot of ["inCybernet", "underControl"]) {
    if (!(slot in effects)) continue;
    try { effects[slot] = expandBehaviourEntry(effects[slot], library, "block", `${site}.${slot}`); } catch (error) { errors.push((error as Error).message); }
  }
  return { block: { ...block, effects }, errors };
}

/** The attachment rules of one card with its {use} references expanded (moved from validate-spec, T-DATA-034):
 *  target-class restrictions, printed Delete fields, hand visibility, movement restrictions and Virus control timing.
 *  `label` is `<pack>/<file>` (or `<pack>/pack.json` for an extend result). */
function cardAttachErrors(label: string, card: Json): string[] {
  const errors: string[] = [];
  const id = String(card.id);
  const attach = isObject(card.attach) ? card.attach : undefined;
  const pawnLike = (): boolean => ["pawn", "enemy"].includes(String(attach?.as));
  if (attach && (attach.class !== undefined || attach.forbiddenClasses !== undefined) && !pawnLike()) errors.push(`${label} card ${id} target-class restrictions require a pawn or enemy attachment`);
  if (attach && attach.delete !== undefined) {
    const grants = Array.isArray(attach.grants) ? attach.grants : [];
    if (!pawnLike() || grants.includes("delete") || (Array.isArray(attach.abilityUses) && attach.abilityUses.some((use) => isObject(use) && use.ability === "delete"))) errors.push(`${label} card ${id} has incompatible printed Delete fields`);
  }
  if (attach?.controllerHand !== undefined && !pawnLike()) errors.push(`${label} card ${id} hand visibility requires a pawn attachment`);
  if (attach?.forbiddenDestinations !== undefined && !pawnLike()) errors.push(`${label} card ${id} movement restrictions require a pawn attachment`);
  const effects = Array.isArray(card.effects) ? card.effects.filter(isObject) : [];
  if (effects.some((effect) => effect.kind === "gain-target-control") && (attach?.as !== "enemy" || (attach.cost !== undefined && attach.cost !== 0) || effects.filter((effect) => effect.trigger === "on-attach").length !== 1)) errors.push(`${label} card ${id} has unsupported attachment control timing/target/cost`);
  return errors;
}

/** Reads a JSON file through `read`; undefined when missing or not valid JSON. */
function readJsonWith(read: FileReader, path: string): unknown {
  const text = read(path);
  if (text === undefined) return undefined;
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

/** The layouts of spec/data/block-layouts.json (none when it is missing). */
function blockLayouts(read: FileReader): Json[] {
  const content = readJsonWith(read, "spec/data/block-layouts.json");
  return isObject(content) && Array.isArray(content.layouts) ? content.layouts.filter(isObject) : [];
}

/** Record rules over every declared file (see the module comment). Messages keep validate-spec's former
 *  `<pack>/<file>` labels for the id, layout and card rules they replace. */
function recordErrors(registry: PackRegistry, ctx: PackContext, data: PackData): string[] {
  const errors: string[] = [...data.errors];
  const schemas = new Map<string, unknown>();
  const schemaOf = (path: string): unknown => { if (!schemas.has(path)) schemas.set(path, readJsonWith(data.read, path)); return schemas.get(path); };
  const layoutIds = new Set(blockLayouts(data.read).map((layout) => String(layout.id)));
  const inventoryModes = new Set(ctx.inventoryModes);
  /** Non-homebrew record ids per collection, and every mode id: id -> the file that declares it first. */
  const officialIds = new Map<string, Map<string, string>>();
  const modeIds = new Map<string, string>();
  const modeClaims = new Map<string, string[]>();
  const claim = (collection: string, id: string, where: string, kind: string): void => {
    let ids = officialIds.get(collection);
    if (!ids) officialIds.set(collection, ids = new Map());
    const other = ids.get(id);
    if (other !== undefined) errors.push(`${where}: ${kind} ${id} is also declared in ${other}; official ids are unique per collection across packs (ADR-0028), rename one`);
    else ids.set(id, where);
  };
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    let closure: ReadonlySet<string> | undefined;
    try { closure = new Set(packClosure(registry, pack.id).map((member) => member.id)); }
    catch { closure = undefined; } // reported by the structure phase
    const homebrew = pack.kind === "homebrew";
    const prefix = `${pack.id}-`;
    const library = data.libraries.get(pack.id) ?? new Map<string, Behaviour>();
    const packJson = packJsonPath(pack.id);
    for (const collection of PACK_COLLECTIONS) {
      const file = pack.files[collection];
      if (!file) continue;
      const where = `spec/data/${pack.id}/${file.path}`;
      const label = `${pack.id}/${file.path}`;
      const kind = COLLECTION_KIND[collection];
      const content = data.files.get(where);
      if (content === undefined) continue; // missing (structure phase) or unparseable (reported above)
      const schema = schemaOf(file.schema);
      if (!isObject(schema)) errors.push(`${where}: declared schema ${file.schema} is missing or not valid JSON; fix files.${collection}.schema in ${packJson}`);
      else for (const message of schemaErrors(content, collection === "mode" ? allowComment(schema as Schema) : collectionSchema(collection, schema as Schema))) errors.push(`${label}: ${message}`);
      const list = data.records.get(pack.id)?.[collection] ?? [];
      const seen = new Set<string>();
      for (const value of list) {
        const record: Json = isObject(value) ? value : {};
        const id = typeof record.id === "string" && record.id !== "" ? record.id : undefined;
        const shown = id ?? "(no id)";
        // A duplicate within one file is reported here once, not again as a cross-pack collision.
        const repeated = id !== undefined && seen.has(id);
        if (collection !== "mode") {
          if (!validId(record.id) || repeated) errors.push(`${label} has invalid or duplicate record id ${String(record.id)}`);
          if (id !== undefined) seen.add(id);
        }
        // Pack identity (T-DATA-032): a record's expansion is its declaring pack; a mode plays packs of its closure.
        if (typeof record.expansion === "string" && record.expansion !== pack.id) {
          errors.push(registry.packs.has(record.expansion)
            ? `${where}: ${kind} ${shown} has expansion "${record.expansion}", but pack ${pack.id} declares it; set expansion to "${pack.id}" or move the record to pack ${record.expansion}`
            : `${where}: ${kind} ${shown} has expansion "${record.expansion}", which is not a pack; set expansion to "${pack.id}", the pack that declares it`);
        }
        const isMode = collection === "mode" || collection === "modes";
        if (isMode && Array.isArray(record.expansions)) {
          for (const played of record.expansions) {
            if (typeof played !== "string") continue; // the mode schema reports it
            const target = registry.packs.get(played);
            if (target === undefined) errors.push(`${where}: mode ${shown} plays "${played}", which is not a pack; list packs from spec/data/*/pack.json in expansions`);
            else if (target.kind === "library") errors.push(`${where}: mode ${shown} plays library pack ${played}; a library is never in a play set, remove it from expansions`);
            else if (closure !== undefined && !closure.has(played)) errors.push(`${where}: mode ${shown} plays pack ${played}, which is outside the dependsOn closure of pack ${pack.id}; add it to dependsOn in ${packJson} or remove it from expansions`);
          }
        }
        if (collection === "blocks" && !layoutIds.has(String(record.layoutId ?? STANDARD_LAYOUT))) errors.push(`${label} block ${shown} must use a layout declared in spec/data/block-layouts.json`);
        // Id spaces: mode ids are unique across all packs; other official ids per collection across packs.
        if (id !== undefined && !repeated) {
          if (isMode) {
            const other = modeIds.get(id);
            if (other !== undefined) errors.push(`${where}: mode ${id} is also declared in ${other}; mode ids are unique across all packs, rename one`);
            else modeIds.set(id, where);
          } else if (!homebrew) claim(collection, id, where, kind);
        }
        if (homebrew) {
          if (id !== undefined && !id.startsWith(prefix)) errors.push(`${where}: ${kind} ${id} must start with "${prefix}"; homebrew ids carry their pack id so they never collide with official ids`);
          if (record.provisional !== true) errors.push(`${where}: ${kind} ${shown} must set "provisional": true; homebrew content is never source-verified`);
          if (collection === "behaviours" && record.rules !== undefined) errors.push(`${where}: behaviour ${shown} may not cite rules; a homebrew behaviour cannot cite a registered rule module, remove rules`);
        }
        if (isMode) {
          if (typeof record.sourceId === "string" && !inventoryModes.has(record.sourceId)) errors.push(`${where}: mode ${shown} has sourceId "${record.sourceId}", which is not a mode in spec/inventory.json; fix sourceId`);
          const source = typeof record.sourceId === "string" ? record.sourceId : id;
          if (source !== undefined && inventoryModes.has(source)) modeClaims.set(source, [...(modeClaims.get(source) ?? []), `${where} mode ${shown}`]);
        }
      }
      // Rules that read effects run on the records as the loaders see them: {use} references expanded with the
      // library of the pack's closure (T-DATA-012). Expansion failures of block slots are reported here once;
      // ops-lib reports card and block reference errors with their op checks.
      if (collection === "blocks") for (const error of expandedSourceBlocks(list, library).errors) errors.push(`${label}: ${error}`);
      if (collection === "cards") list.forEach((card, index) => { if (isObject(card)) errors.push(...cardAttachErrors(label, expandedCard(card, library, `cards[${index}].effects`).card)); });
    }
    for (const patch of pack.patches ?? []) {
      if (!homebrew) claim(patch.collection, patch.id, `${packJson} patch ${patch.id}`, COLLECTION_KIND[patch.collection]);
      else if (!patch.id.startsWith(prefix)) errors.push(`${packJson}: patch ${patch.id} must start with "${prefix}"; homebrew ids carry their pack id so they never collide with official ids`);
    }
    for (const product of pack.products ?? []) {
      const listed = ctx.inventoryProducts.find((entry) => entry.id === product);
      if (!listed) errors.push(`${packJson}: product ${product} is not a product in spec/inventory.json; fix products`);
      else if (listed.game !== pack.id) errors.push(`${packJson}: product ${product} belongs to game ${listed.game} in spec/inventory.json, not pack ${pack.id}; fix products`);
    }
  }
  for (const product of ctx.inventoryProducts) if (!registry.packs.has(product.game)) errors.push(`spec/inventory.json: product ${product.id} has game ${product.game}, which is not a pack; add spec/data/${product.game}/pack.json or fix the game`);
  for (const mode of ctx.inventoryModes) {
    const claims = modeClaims.get(mode) ?? [];
    if (claims.length === 0) errors.push(`spec/inventory.json: mode ${mode} is played by no pack mode; declare a mode with id or sourceId "${mode}" in a pack's mode or modes file`);
    else if (claims.length > 1) errors.push(`spec/inventory.json: mode ${mode} is claimed by several pack modes (${claims.join(", ")}); keep exactly one with id or sourceId "${mode}"`);
  }
  return errors;
}

/** The object-valued effect sites an RFC 7396 merge reaches key by key (an array site is replaced whole). */
const MERGED_EFFECT_SITES: Readonly<Record<PackPlayCollection, readonly string[][]>> = {
  blocks: [["effects", "inCybernet"], ["effects", "underControl"]], cards: [["attach", "eliminationPrevention"]], pawns: [["controlMarkerEffect"]],
  controlCards: [], threats: [], missions: [],
};
/** Whether a set path is a site the loaders expand {use} references at (T-DATA-012). */
const USE_SITES: Readonly<Record<PackPlayCollection, RegExp | undefined>> = {
  blocks: /^effects\.(inCybernet|underControl)$/, cards: /^effects\[\d+\]$/, pawns: undefined, controlCards: undefined, threats: undefined, missions: undefined,
};
const at = (value: unknown, path: readonly string[]): unknown => path.reduce<unknown>((current, key) => (isObject(current) ? current[key] : undefined), value);

/** {use} references a set writes outside the expansion sites, as set paths (a site's own subtree is ops-lib's). */
function strayUses(value: unknown, collection: PackPlayCollection, path: string): string[] {
  if (Array.isArray(value)) return value.flatMap((item, index) => strayUses(item, collection, `${path}[${index}]`));
  if (!isObject(value)) return [];
  if (USE_SITES[collection]?.test(path)) return [];
  const own = "use" in value ? [path || "(the record)"] : [];
  return [...own, ...Object.entries(value).flatMap(([key, item]) => strayUses(item, collection, path ? `${path}.${key}` : key))];
}

/** Rules for one extend result, checked once per patching pack whether or not a mode plays it. */
function extendErrors(registry: PackRegistry, data: PackData, result: ExtendResult, schemaOf: (path: string) => unknown, layoutIds: ReadonlySet<string>): string[] {
  const pack = registry.packs.get(result.pack)!;
  const where = packJsonPath(pack.id);
  const label = `${pack.id}/pack.json`;
  const named = `pack ${pack.id} patch ${result.patch.id}`;
  const kind = COLLECTION_KIND[result.collection];
  const library = data.libraries.get(pack.id) ?? new Map<string, Behaviour>();
  const errors: string[] = [];
  const schemaPath = COLLECTION_SCHEMA[result.collection];
  const schema = schemaOf(schemaPath);
  if (isObject(schema)) for (const message of schemaErrors(result.tree, schema as Schema)) errors.push(`${where}: ${named} builds ${kind} ${result.patch.id} where ${message} (${schemaPath}); fix set`);
  if (pack.kind === "homebrew" && result.tree.provisional !== true) errors.push(`${where}: ${named} builds ${kind} ${result.patch.id} without "provisional": true; homebrew content is never source-verified, add "provisional": true to set`);
  for (const site of MERGED_EFFECT_SITES[result.collection]) {
    const replacement = at(result.patch.set, site), original = at(result.target, site);
    if (!isObject(replacement) || !isObject(original) || !["kind", "op", "use"].some((key) => Object.hasOwn(replacement, key))) continue;
    const stale = Object.keys(original).filter((key) => !Object.hasOwn(replacement, key)).sort(compare);
    if (stale.length) errors.push(`${where}: ${named}: set at ${site.join(".")} must null ${stale.join(", ")} to replace the effect`);
  }
  for (const path of strayUses(result.patch.set, result.collection, "")) errors.push(`${where}: ${named}: set has a {use} behaviour reference at ${path}; the loaders expand references only at block slots and card effects (T-DATA-012)`);
  if (result.collection === "blocks") {
    if (!layoutIds.has(String(result.tree.layoutId ?? STANDARD_LAYOUT))) errors.push(`${label} block ${result.patch.id} must use a layout declared in spec/data/block-layouts.json`);
    for (const error of expandedBlock(result.tree, library, `patches[${result.index}].set.effects`).errors) errors.push(`${where}: ${named}: ${error}`);
  }
  if (result.collection === "cards") {
    const expanded = expandedCard(result.tree, library, `patches[${result.index}].set.effects`);
    for (const error of expanded.errors) errors.push(`${where}: ${named}: ${error}`);
    errors.push(...cardAttachErrors(label, expanded.card));
  }
  return errors;
}

/** Materialization rules (see the module comment), each message once. */
function materializationErrors(registry: PackRegistry, data: PackData): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const add = (message: string): void => { if (!seen.has(message)) { seen.add(message); errors.push(message); } };
  const schemas = new Map<string, unknown>();
  const schemaOf = (path: string): unknown => { if (!schemas.has(path)) schemas.set(path, readJsonWith(data.read, path)); return schemas.get(path); };
  const layouts = blockLayouts(data.read);
  const layoutIds = new Set(layouts.map((layout) => String(layout.id)));
  const extendLabels = new Map<string, string>();
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    for (const result of data.extends.get(pack.id) ?? []) {
      extendLabels.set(`${result.collection}/${result.patch.id}`, `${packJsonPath(pack.id)} patch ${result.patch.id}`);
      for (const error of extendErrors(registry, data, result, schemaOf, layoutIds)) add(error);
    }
  }
  const { modes, errors: composeErrors } = materializeAllModes(data, registry);
  for (const error of composeErrors) add(error);
  const references = new Map<string, { at: number; head: string; fix: string; modes: string[] }>();
  for (const { pack, mode, composition } of modes.values()) {
    const records = (collection: PackPlayCollection): Json[] => composition.collections[collection].filter(isObject);
    const blocks = records("blocks"), pawns = records("pawns"), cards = records("cards"), controlCards = records("controlCards"), threats = records("threats"), missions = records("missions");
    const library = data.libraries.get(pack) ?? new Map<string, Behaviour>();
    const origin = (collection: PackPlayCollection, record: Json): string => data.origins.get(record)?.path ?? extendLabels.get(`${collection}/${String(record.id)}`) ?? packJsonPath(pack);
    const playing = `mode ${mode} (packs ${composition.playPacks.join(", ")})`;
    /** A dangling reference, merged across the modes that reach it (`head` names the record, `fix` the remedy). */
    const reference = (head: string, fix: string): void => {
      const key = `${head}\u0000${fix}`;
      const known = references.get(key);
      if (known) { known.modes.push(`${mode} (packs ${composition.playPacks.join(", ")})`); return; }
      references.set(key, { at: errors.length, head, fix, modes: [`${mode} (packs ${composition.playPacks.join(", ")})`] });
      errors.push(""); // filled in once every mode is checked
    };
    // Source rules on the play set as the loaders will see it (replaces the Speedrunners-only call).
    const expanded = expandedSourceBlocks(blocks, library).blocks; // expansion errors are reported per file and per patch
    for (const error of blockSourceErrors(expanded, pawns, controlCards, layouts)) add(error);
    for (const error of controlCardSourceErrors(pawns, controlCards)) add(error);
    // References close within the play set.
    const ids = (list: Json[]): Set<string> => new Set(list.map((record) => String(record.id)));
    const blockIds = ids(blocks), pawnIds = ids(pawns), threatIds = ids(threats);
    for (const card of controlCards) {
      const subject = isObject(card.subject) ? card.subject : undefined;
      if (!subject) continue;
      const known = subject.kind === "block" ? blockIds : subject.kind === "pawn" ? pawnIds : undefined;
      if (known && !known.has(String(subject.id))) reference(`${origin("controlCards", card)}: control card ${String(card.id)} subject ${String(subject.kind)} ${String(subject.id)}`, "fix the subject or play the pack that declares it");
    }
    for (const block of blocks) {
      for (const space of Array.isArray(block.spaces) ? block.spaces.filter(isObject) : []) {
        if (space.threatId !== undefined && !threatIds.has(String(space.threatId))) reference(`${origin("blocks", block)}: block ${String(block.id)} space ${String(space.id)} threatId ${String(space.threatId)}`, "fix threatId or play the pack that declares it");
      }
    }
    for (const mission of missions) {
      const reward = isObject(mission.reward) ? mission.reward : undefined;
      if (reward?.pawnId !== undefined && !pawnIds.has(String(reward.pawnId))) reference(`${origin("missions", mission)}: mission ${String(mission.id)} reward pawnId ${String(reward.pawnId)}`, "fix pawnId or play the pack that declares it");
    }
    // A mode without setup steps is executable (ADR-0028 point 7): its play set must load.
    const modeTree = isObject(composition.mode) ? composition.mode : {};
    if (Array.isArray(modeTree.setup) && modeTree.setup.length) continue;
    const modeWhere = data.origins.get(composition.mode)?.path ?? packJsonPath(pack);
    for (const [collection, list] of [["blocks", blocks], ["pawns", pawns], ["cards", cards]] as const) {
      if (!list.length) add(`${modeWhere}: ${playing} has no setup steps, so it must be executable, but no played pack declares ${collection}; play a pack with ${collection} or add setup steps (T-PLAY-002)`);
    }
    const cores = blocks.filter((block) => block.isCentralCore === true).length;
    if (blocks.length && cores !== 1) add(`${modeWhere}: ${playing} has no setup steps, so it must put exactly one isCentralCore block in play, not ${cores}; fix isCentralCore or the mode's expansions`);
    if (pawns.length && !pawns.some((pawn) => pawn.isStarter === true)) add(`${modeWhere}: ${playing} has no setup steps, so it needs a starter pawn (isStarter) in play; mark one or fix the mode's expansions`);
  }
  for (const { at, head, fix, modes: reached } of references.values()) {
    errors[at] = `${head} is not in the play ${reached.length === 1 ? "set of mode" : "sets of modes"} ${reached.join(", ")}; ${fix}`;
  }
  return errors;
}

/** One validation manifest entry: `expansion` keys v1, `pack` keys v2. */
export interface ManifestEntry { expansion?: string; pack?: string; files: Array<{ path: string; sha256: string }> }
const LAYOUT_FILES = ["spec/data/block-layouts.json", "spec/schema/block-layout.schema.json"];

/** Every pack in registry-wide dependency order: each pack's closure in id order, each pack once. */
function registryOrder(registry: PackRegistry): Pack[] {
  const order: Pack[] = [];
  const done = new Set<string>();
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    let closure: Pack[];
    try { closure = packClosure(registry, pack.id); } catch { continue; }
    for (const member of closure) if (!done.has(member.id)) { done.add(member.id); order.push(member); }
  }
  return order;
}

/** A pack's declared data files and their schemas, repository-relative. */
const declaredPaths = (pack: Pack): string[] => PACK_COLLECTIONS.flatMap((collection) => {
  const file = pack.files[collection];
  return file ? [`spec/data/${pack.id}/${file.path}`, file.schema] : [];
});

/**
 * The validation manifest entries derived from the pack declarations, files deduplicated and sorted by path; an
 * entry is left out unless every file it lists exists (the missing file is reported by the structure phase).
 * - v2 (written by validate-spec since T-DATA-036): one entry keyed `pack` per pack in id order, listing its whole
 *   closure: pack.schema.json and, per closure pack, its pack.json, declared files and their schemas, plus the layout
 *   files when any closure pack declares blocks or extends one. The loaders verify the root's entry only.
 * - v1 (written by validate-spec in T-DATA-034/035 only): one entry keyed `expansion` per non-library pack in
 *   dependency order, listing the pack's own declared files and schemas, the files of the library packs in its
 *   closure, and the layout registry and its schema when the pack itself declares blocks. It reproduces the pre-pack
 *   manifest byte-for-byte; no tool writes it now (the loaders reject a v1 entry beside a pack.json), and it stays
 *   as the tested record of that derivation.
 */
export function manifestEntries(root: string, registry: PackRegistry, version: 1 | 2): ManifestEntry[] {
  const entries: ManifestEntry[] = [];
  const build = (key: "expansion" | "pack", id: string, paths: string[]): void => {
    const unique = [...new Set(paths)];
    if (!unique.every((path) => existsSync(join(root, path)))) return;
    const files = unique.sort((a, b) => a.localeCompare(b)).map((path) => ({ path, sha256: createHash("sha256").update(readFileSync(join(root, path))).digest("hex") }));
    entries.push(key === "expansion" ? { expansion: id, files } : { pack: id, files });
  };
  if (version === 1) {
    for (const pack of registryOrder(registry)) {
      if (pack.kind === "library") continue;
      const libraries = packClosure(registry, pack.id).filter((member) => member.kind === "library");
      build("expansion", pack.id, [...declaredPaths(pack), ...libraries.flatMap(declaredPaths), ...(pack.files.blocks ? LAYOUT_FILES : [])]);
    }
    return entries;
  }
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    let closure: Pack[];
    try { closure = packClosure(registry, pack.id); } catch { continue; }
    const blocks = closure.some((member) => member.files.blocks !== undefined || (member.patches ?? []).some((patch) => patch.collection === "blocks"));
    build("pack", pack.id, [PACK_SCHEMA_PATH, ...closure.flatMap((member) => [packJsonPath(member.id), ...declaredPaths(member)]), ...(blocks ? LAYOUT_FILES : [])]);
  }
  return entries;
}

/** The first dependency cycle reachable from `id`, ignoring unknown dependencies, rotated to start at its member
 *  with the lowest id (`owner`); `key` identifies the cycle whichever pack reached it. */
function dependencyCycle(registry: PackRegistry, id: string): { key: string; owner: string; path: string } | undefined {
  try {
    packLoadOrder(id, (dependency) => {
      const pack = registry.packs.get(dependency);
      return pack && { ...pack, dependsOn: pack.dependsOn.filter((next) => registry.packs.has(next)) };
    });
    return undefined;
  } catch (error) {
    const match = /^pack dependency cycle: (.+)$/.exec((error as Error).message);
    if (!match) return undefined;
    const members = match[1]!.split(" -> ").slice(0, -1);
    const owner = [...members].sort(compare)[0]!;
    const start = members.indexOf(owner);
    const rotated = [...members.slice(start), ...members.slice(0, start)];
    return { key: rotated.join(" -> "), owner, path: [...rotated, owner].join(" -> ") };
  }
}

function structureErrors(root: string, registry: PackRegistry, ctx: PackContext): string[] {
  const errors: string[] = [];
  const packs = [...registry.packs.values()].sort((a, b) => compare(a.id, b.id));
  const rulePrefixes = new Map<string, string>();
  const reportedCycles = new Set<string>();
  for (const pack of packs) {
    const where = packJsonPath(pack.id);
    const fail = (message: string): void => { errors.push(`${where}: ${message}`); };
    const kindName = `${pack.kind} pack ${pack.id}`;

    // Dependencies exist and are acyclic. An unknown dependency is reported only on the pack that declares it; a
    // cycle is reported once, on its member with the lowest id. The closure feeds the kind rules and is skipped
    // silently when it fails only because of an error reported elsewhere.
    for (const dependency of pack.dependsOn) if (!registry.packs.has(dependency)) fail(`pack ${pack.id} depends on unknown pack ${dependency}; fix dependsOn`);
    const cycle = dependencyCycle(registry, pack.id);
    if (cycle && !reportedCycles.has(cycle.key)) {
      reportedCycles.add(cycle.key);
      errors.push(`${packJsonPath(cycle.owner)}: pack dependency cycle: ${cycle.path}; fix dependsOn`);
    }
    let closure: Pack[] | undefined;
    try { closure = packClosure(registry, pack.id); }
    catch { closure = undefined; }
    const direct = pack.dependsOn.map((id) => registry.packs.get(id)).filter((dependency): dependency is Pack => dependency !== undefined);
    const closureKinds = new Set((closure ?? []).filter((member) => member.id !== pack.id).map((member) => member.kind));

    // Kind rules.
    const declared = PACK_COLLECTIONS.filter((collection) => pack.files[collection] !== undefined);
    const requireDefaultMode = (): void => { if (pack.defaultMode === undefined) fail(`${kindName} must declare defaultMode, a mode in its own mode or modes file`); };
    const requireProducts = (): void => { if (!pack.products?.length) fail(`${kindName} must list its spec/inventory.json product ids in products`); };
    const forbid = (field: "defaultMode" | "patches" | "products" | "rules"): void => { if (pack[field] !== undefined) fail(`${kindName} may not declare ${field}; remove it`); };
    const librariesOnly = (): void => {
      for (const dependency of direct) if (dependency.kind !== "library") fail(`${kindName} may depend only on library packs, not ${dependency.kind} pack ${dependency.id}; fix dependsOn`);
    };
    const needsBase = (): void => {
      if (closure && !closureKinds.has("base")) fail(`${kindName} must have a base pack in its dependsOn closure; fix dependsOn`);
    };
    switch (pack.kind) {
      case "library":
        librariesOnly();
        for (const collection of declared) if (collection !== "behaviours") fail(`${kindName} may declare only a behaviours file, not ${collection}; move it to a playable pack`);
        forbid("defaultMode"); forbid("patches"); forbid("products"); forbid("rules");
        break;
      case "base":
        librariesOnly();
        for (const collection of ["blocks", "pawns", "cards"] as const) if (pack.files[collection] === undefined) fail(`${kindName} must declare a ${collection} file under files`);
        requireDefaultMode(); requireProducts();
        break;
      case "expansion":
      case "promo":
        needsBase();
        if (closure && closureKinds.has("homebrew")) fail(`${kindName} may not depend on a homebrew pack; fix dependsOn`);
        if (pack.kind === "expansion") requireDefaultMode();
        requireProducts();
        break;
      case "homebrew":
        needsBase();
        requireDefaultMode(); forbid("products"); forbid("rules");
        break;
    }

    // defaultMode is declared by the pack itself.
    if (pack.defaultMode !== undefined) {
      const modes = [...fileRecordIds(root, pack, "mode"), ...fileRecordIds(root, pack, "modes")];
      if (!modes.includes(pack.defaultMode)) fail(`defaultMode "${pack.defaultMode}" is not a mode of pack ${pack.id}; declare it in the pack's mode or modes file or fix defaultMode`);
    }

    // Declared files exist; every JSON file in the directory is pack.json or declared.
    const declaredNames = new Set<string>();
    for (const collection of declared) {
      const file = pack.files[collection]!;
      declaredNames.add(file.path);
      if (!existsSync(join(root, "spec/data", pack.id, file.path))) fail(`declared ${collection} file spec/data/${pack.id}/${file.path} does not exist; create it or remove the declaration`);
    }
    for (const name of readdirSync(join(root, "spec/data", pack.id)).filter((file) => file.endsWith(".json")).sort(compare)) {
      if (name !== "pack.json" && !declaredNames.has(name)) errors.push(`spec/data/${pack.id}/${name} is not declared in ${where}; declare it under files or remove it`);
    }

    // Rule docs.
    if (pack.rules) {
      const other = rulePrefixes.get(pack.rules.prefix);
      if (other !== undefined) fail(`rules.prefix ${pack.rules.prefix} is already used by pack ${other}; choose another prefix`);
      else rulePrefixes.set(pack.rules.prefix, pack.id);
      if (!existsSync(join(root, "DOCS/rules", `${pack.id}.md`))) fail(`rules landing DOCS/rules/${pack.id}.md is missing; add it and register it in DOCS/registry.json`);
      for (const transcript of pack.rules.transcripts) {
        if (!transcript.startsWith(`DOCS/rules/transcripts/${pack.id}-`)) fail(`rules transcript ${transcript} must be named DOCS/rules/transcripts/${pack.id}-<rulebook|components>.<lang>.md`);
        else if (!existsSync(join(root, transcript))) fail(`rules transcript ${transcript} does not exist; add it or remove it from rules.transcripts`);
      }
    }

    // Knowledge, source catalog and ingest recipe identity.
    if (!ctx.taxonomyTags.has(`game:${pack.id}`)) fail(`spec/knowledge/taxonomy.json has no game:${pack.id} tag; add it`);
    const recipe = ctx.recipeGames.get(pack.id);
    if (pack.kind === "homebrew") {
      if (ctx.catalogGames.has(pack.id)) fail(`${kindName} may not be a game in DOCS/artifacts/source-catalog.json; homebrew has no printed sources`);
      if (recipe !== undefined) fail(`${kindName} may not have an ingest recipe (${recipe}); remove it`);
    } else {
      if (!ctx.catalogGames.has(pack.id)) fail(`${kindName} is not a game in DOCS/artifacts/source-catalog.json; catalog its source artifacts first`);
      if (recipe === undefined) fail(`${kindName} has no ingest recipe; add spec/ingest/${pack.id}.recipe.json with game "${pack.id}"`);
    }

    // Provenance: required for official packs; files and records match the declaration both ways.
    const provenancePath = packProvenancePath(root, pack);
    if (provenancePath !== null) {
      const provenance = readJsonAt(root, provenancePath);
      if (!isObject(provenance)) fail(`provenance ${provenancePath} is missing or not valid JSON; add it with status, files and records`);
      else {
        const files = isObject(provenance.files) ? provenance.files : {};
        const expected = new Set(declared.map((collection) => `data/${pack.id}/${pack.files[collection]!.path}`));
        for (const key of Object.keys(files).sort(compare)) if (!expected.has(key)) errors.push(`${provenancePath}: files lists ${key}, which ${where} does not declare; remove it or declare the file`);
        for (const key of [...expected].sort(compare)) if (!Object.hasOwn(files, key)) errors.push(`${provenancePath}: files has no entry for declared ${key}; add its provenance`);
        const owned = new Set<string>();
        for (const collection of declared) for (const id of fileRecordIds(root, pack, collection)) owned.add(`${COLLECTION_KIND[collection]}/${id}`);
        for (const patch of pack.patches ?? []) owned.add(`${COLLECTION_KIND[patch.collection]}/${patch.id}`);
        const records = isObject(provenance.records) ? provenance.records : {};
        for (const key of Object.keys(records).sort(compare)) if (!owned.has(key)) errors.push(`${provenancePath}: records key ${key} is not a record of pack ${pack.id}; fix the key or remove it`);
      }
    }
  }
  // Every catalog game and every recipe game is a pack.
  for (const game of [...ctx.catalogGames].sort(compare)) if (!registry.packs.has(game)) errors.push(`DOCS/artifacts/source-catalog.json: game ${game} is not a pack; add spec/data/${game}/pack.json`);
  for (const [game, path] of [...ctx.recipeGames].sort((a, b) => compare(a[0], b[0]))) if (!registry.packs.has(game)) errors.push(`${path}: game ${game} is not a pack; add spec/data/${game}/pack.json`);
  return errors;
}

/** One promotion target of an ingest recipe (tools/ingest-lib.ts IngestTarget). */
export interface RecipeTarget { path: string; collection: string; schema: string }
/** An ingest recipe's game, its repository-relative path and its profiles' promotion targets. */
export interface RecipeTargets { game: string; path: string; targets: readonly RecipeTarget[] }

/** Every promotion target must be the file pack <game> declares for its collection, so imported records are always
 *  validated, hashed and loaded (T-DATA-034). Each distinct target is checked once, however many profiles name it.
 *  A recipe whose game is not a pack is skipped (the structure phase reports it), and so is an undeclared target
 *  that does not exist yet. `undeclared` lists the existing undeclared targets, which the caller still
 *  schema-validates before their error stands. */
export function recipeTargetErrors(registry: PackRegistry, recipes: readonly RecipeTargets[], exists: (path: string) => boolean): { errors: string[]; undeclared: RecipeTarget[] } {
  const declared = new Map(packFiles(registry).map((file) => [`${file.pack}/${file.collection}`, file]));
  const errors: string[] = [];
  const undeclared: RecipeTarget[] = [];
  const seen = new Set<string>();
  for (const recipe of [...recipes].sort((a, b) => compare(a.game, b.game))) {
    if (!registry.packs.has(recipe.game)) continue;
    for (const target of recipe.targets) {
      const key = `${recipe.game}\u0000${target.collection}\u0000${target.path}\u0000${target.schema}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const file = declared.get(`${recipe.game}/${target.collection}`);
      if (file) {
        if (file.path !== target.path || file.schema !== target.schema) errors.push(`${recipe.path} target ${target.path} (${target.schema}) differs from the ${target.collection} file pack ${recipe.game} declares, ${file.path} (${file.schema}); make the recipe target and spec/data/${recipe.game}/pack.json agree`);
        continue;
      }
      if (!exists(target.path)) continue;
      undeclared.push(target);
      errors.push(`${recipe.path} target ${target.path} exists but pack ${recipe.game} does not declare its ${target.collection} file; declare it before importing records: bun tools/scaffold.ts pack-file ${recipe.game} ${target.collection} (see DOCS/work-queue.md#pack-file)`);
    }
  }
  return { errors, undeclared };
}

/** Reads a pack registry plus repository context and returns every registry and structure error. */
export function packStructureErrors(root: string): string[] {
  const registry = readPackRegistry(root);
  return [...registry.errors, ...packErrors(root, registry, packContext(root), "structure")];
}

/** The ids of the packs under `root`/spec/data that decode (the open game set: work-queue `game`, knowledge
 *  `expansion`, record `expansion`). */
export function packIds(root: string): ReadonlySet<string> {
  return new Set(readPackRegistry(root).packs.keys());
}
