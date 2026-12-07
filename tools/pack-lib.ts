// Content-pack registry and checks (ADR-0028, DOCS/content-packs.md). Every directory under spec/data/ is a pack
// declared by its pack.json; this module reads them with the same strict decode as the loaders
// (impl/ts/src/data/packs.ts) plus a schema-lib check, and reports the structural rules the schema subset cannot
// express. Pure apart from reading files under `root`, so tests run it on fixture repositories.
//
// T-DATA-031 lands the registry and the "structure" phase. T-DATA-032 opens the closed game enums and starts the
// "records" phase with the pack-identity rules that replace them (record `expansion` is the owning pack; mode
// `expansions` name packs in the owner's closure); T-DATA-034 completes the record phase and adds materialization.
// Every message names the file to change and how to fix it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodePack, PACK_COLLECTIONS, packLoadOrder, type Pack, type PackCollection, type PackKind } from "../impl/ts/src/data/packs.ts";
import { isObject, schemaErrors, type Schema } from "./schema-lib.ts";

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

/** Repository facts the pack checks compare against. */
export interface PackContext { catalogGames: ReadonlySet<string>; recipeGames: ReadonlyMap<string, string>; taxonomyTags: ReadonlySet<string> }

/** Reads the source catalog games, the ingest recipe games (game -> recipe path) and the knowledge taxonomy tags. */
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
  return {
    catalogGames: new Set(assets.map((asset) => asset.game).filter((game): game is string => typeof game === "string")),
    recipeGames,
    taxonomyTags: new Set(tags.map((tag) => tag.tag).filter((tag): tag is string => typeof tag === "string")),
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

/** Pack check phases: "structure" (T-DATA-031) and "records" (pack identity of records, T-DATA-032; completed in
 *  T-DATA-034, which also adds materialization). */
export type PackPhase = "structure" | "records";

/** Every violation of the pack rules for `phase`, sorted by pack id. */
export function packErrors(root: string, registry: PackRegistry, ctx: PackContext, phase: PackPhase = "structure"): string[] {
  return phase === "records" ? recordErrors(root, registry) : structureErrors(root, registry, ctx);
}

/** Pack identity of every declared record, the data-driven replacement for the closed game enums (T-DATA-032):
 *  a record's `expansion` names the pack that declares it, and a mode's `expansions` (its play set) names only the
 *  owning pack or non-library packs in its dependsOn closure. Schema, id and reference rules stay in validate-spec
 *  until T-DATA-034 moves them here. */
function recordErrors(root: string, registry: PackRegistry): string[] {
  const errors: string[] = [];
  for (const pack of [...registry.packs.values()].sort((a, b) => compare(a.id, b.id))) {
    let closure: ReadonlySet<string> | undefined;
    try { closure = new Set(packClosure(registry, pack.id).map((member) => member.id)); }
    catch { closure = undefined; } // reported by the structure phase
    for (const collection of PACK_COLLECTIONS) {
      const file = pack.files[collection];
      if (!file || collection === "behaviours") continue;
      const where = `spec/data/${pack.id}/${file.path}`;
      const kind = COLLECTION_KIND[collection];
      for (const record of fileRecords(root, pack, collection)) {
        const id = typeof record.id === "string" ? record.id : "(no id)";
        if (typeof record.expansion === "string" && record.expansion !== pack.id) {
          errors.push(registry.packs.has(record.expansion)
            ? `${where}: ${kind} ${id} has expansion "${record.expansion}", but pack ${pack.id} declares it; set expansion to "${pack.id}" or move the record to pack ${record.expansion}`
            : `${where}: ${kind} ${id} has expansion "${record.expansion}", which is not a pack; set expansion to "${pack.id}", the pack that declares it`);
        }
        if ((collection === "mode" || collection === "modes") && Array.isArray(record.expansions)) {
          for (const played of record.expansions) {
            if (typeof played !== "string") continue; // the mode schema reports it
            const target = registry.packs.get(played);
            if (target === undefined) errors.push(`${where}: mode ${id} plays "${played}", which is not a pack; list packs from spec/data/*/pack.json in expansions`);
            else if (target.kind === "library") errors.push(`${where}: mode ${id} plays library pack ${played}; a library is never in a play set, remove it from expansions`);
            else if (closure !== undefined && !closure.has(played)) errors.push(`${where}: mode ${id} plays pack ${played}, which is outside the dependsOn closure of pack ${pack.id}; add it to dependsOn in spec/data/${pack.id}/pack.json or remove it from expansions`);
          }
        }
      }
    }
  }
  return errors;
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
