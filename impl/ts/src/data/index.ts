// Loads the language-neutral game content from spec/data into domain types.
// Mirrors impl/go/internal/data. See DOCS/architecture.md.

import { createHash } from "node:crypto";
import { existsSync, statSync, readFileSync } from "node:fs";
import { dirname, join, resolve, basename } from "node:path";
import type {
  GameData,
  Block,
  Pawn,
  ActionCard,
  Mode,
  ControlCard,
  Threat,
  MissionCard,
} from "../domain/types.ts";
import { resolveBlockLayouts, type BlockLayout } from "../domain/layout.ts";
import { checkEffectEntry } from "../domain/effect-node.ts";
import { BEHAVIOURS_FILE, behaviourLibrary, expandRecordRefs, parseBehaviours, type BehaviourLibrary } from "./behaviours.ts";
import { composePacks, decodePack, packLoadOrder, PACK_COLLECTIONS, type Composition, type Pack, type PackCollection, type PackRecords } from "./packs.ts";

// ---------------------------------------------------------------------------------------------------------------
// Validation manifest gate and pack source (ADR-0028, T-DATA-035). Every loader entry point opens a pack source for
// its load root: the manifest entry of the root is verified file by file (hash), and every later read goes through
// the entry's listed set, so a loader never reads a file validate-spec has not validated. The manifest version picks
// the descriptor: v2 entries are keyed by pack and list the root's whole dependency closure, whose pack.json files
// resolve the load order; a v1 entry is keyed by expansion and is read through a synthesized legacy descriptor (only
// the frozen provisional-v1 corpus; tools/validate-spec.ts writes v2 for canonical data since T-DATA-036). Both run
// the same pipeline. Mirrors impl/go/internal/data/manifest.go.

type ManifestEntry = { pack?: string; expansion?: string; files: Array<{ path: string; sha256: string }> };
type ValidationManifest = { manifestVersion: number; entries: ManifestEntry[] };

const HINT = "run `bun tools/validate-spec.ts` from the repo root";

/** The files a synthesized v1 descriptor declares, by collection, when they exist. */
const LEGACY_FILES: ReadonlyArray<readonly [PackCollection, string]> = [
  ["blocks", "blocks.json"],
  ["pawns", "pawns.json"],
  ["cards", "action-cards.json"],
  ["mode", "mode.json"],
  ["controlCards", "control-cards.json"],
  ["threats", "threats.json"],
  ["missions", "missions.json"],
  ["modes", "modes.json"],
];

/** One file a pack source reads: its manifest path (repository-relative) and its path on disk, which messages name. */
interface SourcePath { rel: string; full: string }

/** Where an emitted record was authored: its file (or the pack.json of an extend) and its path in that file, the
 *  prefix of behaviour-expansion sites. */
interface RecordOrigin { path: string; site: string; pack: string }

/**
 * Walks up from a starting directory to locate the repo's spec/data directory,
 * so tests and the demo work regardless of where they run. Mirrors
 * FindSpecDir in data.go (which walks from cwd); here we start from this
 * module's directory for cwd-independence, then fall back to cwd.
 */
export function findSpecDir(start?: string): string {
  const starts = [start, import.meta.dir, process.cwd()].filter(
    (s): s is string => typeof s === "string",
  );
  for (const s of starts) {
    let dir = s;
    for (;;) {
      const candidate = join(dir, "spec", "data");
      if (existsSync(candidate) && statSync(candidate).isDirectory()) {
        return candidate;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error("could not locate spec/data above module or working directory");
}

function readJson<T>(path: string): T {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (err) {
    throw new Error(`read/parse ${path}: ${(err as Error).message}`);
  }
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function repoRootFromSpecDataDir(specDataDir: string): string {
  return dirname(dirname(resolve(specDataDir)));
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const recordId = (tree: unknown): string => (isRecord(tree) && typeof tree.id === "string" ? tree.id : "");

/** Decodes one declared file's text as raw record trees: the mode file is its one tree; any other file is the list
 *  under its collection key (absent: empty). JSON.parse rejects trailing data, as Go's decodeRawTree does. */
function decodeCollection(text: string, full: string, collection: PackCollection): unknown[] {
  let tree: unknown;
  try { tree = JSON.parse(text); } catch (error) { throw new Error(`parse ${full}: ${(error as Error).message}`); }
  if (collection === "mode") return [tree];
  if (!isRecord(tree)) throw new Error(`parse ${full}: the file must be a JSON object`);
  const value = tree[collection];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`parse ${full}: "${collection}" must be a list of records`);
  return value;
}

/** Reads the files of one load root through its verified manifest entry. */
class PackSource {
  readonly repoRoot: string;
  /** specDataDir relative to repoRoot (normally spec/data). */
  readonly specRel: string;
  version = 0;
  readonly listed = new Set<string>();
  /** Each resolved pack's declared files by collection (filled by resolve). */
  readonly paths = new Map<string, Map<PackCollection, SourcePath>>();

  /** Verifies the manifest entry of root: the manifest exists and has version 1 or 2, an entry names the root (pack
   *  for v2, expansion for v1), and every listed file exists with its recorded hash. A v1 entry whose root directory
   *  holds a pack.json is rejected (T-DATA-036), so canonical data can never silently fall back to the legacy
   *  descriptor. */
  constructor(readonly specDataDir: string, readonly root: string) {
    this.repoRoot = repoRootFromSpecDataDir(specDataDir);
    const clean = resolve(specDataDir);
    this.specRel = `${basename(dirname(clean))}/${basename(clean)}`;
    const manifestPath = join(this.repoRoot, "spec", "validation", "manifest.json");
    if (!existsSync(manifestPath)) throw new Error(`spec validation manifest is missing at ${manifestPath}; ${HINT}`);
    const manifest = readJson<ValidationManifest>(manifestPath);
    if (manifest.manifestVersion !== 1 && manifest.manifestVersion !== 2) {
      throw new Error(`unsupported spec validation manifest version ${String(manifest.manifestVersion)}; ${HINT}`);
    }
    this.version = manifest.manifestVersion;
    const entry = manifest.entries.find((item) => (this.version === 2 ? item.pack : item.expansion) === root);
    if (!entry) throw new Error(`spec validation manifest has no entry for ${this.version === 2 ? "pack" : "expansion"} ${root}; ${HINT}`);
    for (const file of entry.files) {
      const path = join(this.repoRoot, ...file.path.split("/"));
      if (!existsSync(path)) throw new Error(`validated spec file is missing: ${file.path}; ${HINT}`);
      const actual = sha256File(path);
      if (actual !== file.sha256) {
        throw new Error(`spec validation manifest is stale for ${file.path}; expected ${file.sha256}, found ${actual}; ${HINT}`);
      }
      this.listed.add(file.path);
    }
    if (this.version === 1 && existsSync(join(specDataDir, root, "pack.json"))) {
      throw new Error(`spec validation manifest v1 cannot validate ${this.specRel}/${root}/pack.json; ${HINT}`);
    }
  }

  /** The source path of a file under the spec/data directory, given as path parts. */
  path(...parts: string[]): SourcePath {
    return { rel: [this.specRel, ...parts].join("/"), full: join(this.specDataDir, ...parts) };
  }

  /** A file's text; fails closed for a file the root's manifest entry does not list. */
  read(path: SourcePath): string {
    if (!this.listed.has(path.rel)) throw new Error(`pack ${this.root}: ${path.rel} is not listed in its validation manifest entry; ${HINT}`);
    try { return readFileSync(path.full, "utf8"); } catch (error) { throw new Error(`read ${path.full}: ${(error as Error).message}`); }
  }

  /** The load order of the root. v2 reads every closure pack.json through the guard (a dependency whose pack.json
   *  does not exist is an unknown pack) and rejects a library root; v1 synthesizes the legacy descriptor: the root
   *  alone, declaring each legacy file of its directory that exists. The shared behaviours library, when it exists
   *  (the frozen corpus has none), is read as the root's behaviours source but left out of the descriptor's files,
   *  whose paths name files inside spec/data/<root>/ and so cannot name spec/data/shared/. */
  resolve(): Pack[] {
    if (this.version === 1) {
      const pack: Pack = { packVersion: 1, id: this.root, name: this.root, kind: "base", dependsOn: [], files: {}, legacy: true };
      const paths = new Map<PackCollection, SourcePath>();
      const library = this.path(...BEHAVIOURS_FILE.split("/"));
      if (existsSync(library.full)) paths.set("behaviours", library);
      for (const [collection, name] of LEGACY_FILES) {
        const path = this.path(this.root, name);
        if (!existsSync(path.full)) continue;
        pack.files[collection] = { path: name, schema: "" };
        paths.set(collection, path);
      }
      this.paths.set(this.root, paths);
      return [pack];
    }
    const decoded = new Map<string, Pack>();
    let readError: Error | undefined;
    const lookup = (id: string): Pack | undefined => {
      const known = decoded.get(id);
      if (known) return known;
      const stop: Pack = { packVersion: 1, id, name: id, kind: "base", dependsOn: [], files: {} };
      if (readError) return stop; // stop the walk; the first read error is thrown
      const descriptor = this.path(id, "pack.json");
      if (!existsSync(descriptor.full)) return undefined;
      try {
        const pack = decodePack(id, this.read(descriptor));
        decoded.set(id, pack);
        return pack;
      } catch (error) {
        readError = error as Error;
        return stop;
      }
    };
    let order: Pack[] = [];
    let walkError: unknown;
    try { order = packLoadOrder(this.root, lookup); } catch (error) { walkError = error; }
    if (readError) throw readError;
    if (walkError) throw walkError;
    const root = order[order.length - 1]!;
    if (root.kind === "library") throw new Error(`pack ${root.id} is a library and cannot be loaded as a game`);
    for (const pack of order) {
      const paths = new Map<PackCollection, SourcePath>();
      for (const collection of PACK_COLLECTIONS) {
        const file = pack.files[collection];
        if (file) paths.set(collection, this.path(pack.id, file.path));
      }
      this.paths.set(pack.id, paths);
    }
    return order;
  }

  /** Reads one declared file through the guard as raw record trees (decodeCollection). */
  readCollection(path: SourcePath, collection: PackCollection): unknown[] {
    return decodeCollection(this.read(path), path.full, collection);
  }

  /** Reads every declared file of the load order as raw trees, and parses each behaviours file strictly
   *  (parseBehaviours keeps its in-file duplicate message and the parse <path> prefix). `libraries` holds the parsed
   *  behaviours per pack in load order. */
  records(packs: readonly Pack[]): { records: Map<string, PackRecords>; libraries: BehaviourLibrary[] } {
    const records = new Map<string, PackRecords>();
    const libraries: BehaviourLibrary[] = [];
    for (const pack of packs) {
      const own: PackRecords = {};
      for (const collection of PACK_COLLECTIONS) {
        const path = this.paths.get(pack.id)?.get(collection);
        if (!path) continue;
        const text = this.read(path);
        if (collection === "behaviours") {
          let parsed: unknown;
          try { parsed = JSON.parse(text); } catch (error) { throw new Error(`parse ${path.full}: ${(error as Error).message}`); }
          try { libraries.push(parseBehaviours(parsed)); } catch (error) { throw new Error(`parse ${path.full}: ${(error as Error).message}`); }
        }
        own[collection] = decodeCollection(text, path.full, collection);
      }
      records.set(pack.id, own);
    }
    return { records, libraries };
  }

  /** The origin of every emitted record of a collection, in emission order (composePacks step 5): for each play pack,
   *  its file records, then its extend results in patch order. */
  origins(packs: readonly Pack[], records: ReadonlyMap<string, PackRecords>, comp: Composition, collection: PackCollection): RecordOrigin[] {
    const byId = new Map(packs.map((pack) => [pack.id, pack] as const));
    const out: RecordOrigin[] = [];
    for (const id of comp.playPacks) {
      const path = this.paths.get(id)?.get(collection);
      if (path) (records.get(id)?.[collection] ?? []).forEach((_, index) => out.push({ path: path.full, site: `${collection}[${index}]`, pack: id }));
      const descriptor = this.path(id, "pack.json");
      (byId.get(id)?.patches ?? []).forEach((patch, index) => {
        if (patch.collection === collection) out.push({ path: descriptor.full, site: `patches[${index}].set`, pack: id });
      });
    }
    return out;
  }

  /** Reads block-layouts.json beside the pack directories through the guard. A v1 corpus that does not carry its own
   *  copy (spec/fixtures) uses the canonical spec/data layouts; a v2 source must carry it. */
  layouts(): BlockLayout[] {
    const path = this.path("block-layouts.json");
    let layouts: BlockLayout[];
    if (existsSync(path.full)) {
      const text = this.read(path);
      try { layouts = (JSON.parse(text) as { layouts?: BlockLayout[] }).layouts ?? []; } catch (error) { throw new Error(`parse ${path.full}: ${(error as Error).message}`); }
    } else if (this.version === 1) {
      path.full = join(findSpecDir(), "block-layouts.json");
      layouts = readJson<{ layouts?: BlockLayout[] }>(path.full).layouts ?? [];
    } else {
      throw new Error(`pack ${this.root}: ${path.rel} is missing`);
    }
    if (!layouts.length) throw new Error(`${path.full} declares no block layouts`);
    return layouts;
  }
}

/**
 * The load order the loaders use for root under the spec/data directory: the v2 dependency closure, or the
 * synthesized legacy descriptor for a v1 manifest. Exported for tests and diagnostics. Mirrors Go ResolvePacks.
 */
export function resolvePacks(specDataDir: string, root: string): Pack[] {
  return new PackSource(specDataDir, root).resolve();
}

/** Expands the behaviour references of blocks and cards (each at its origin's site); errors name the origin file. */
function expandRecords(records: unknown[], origins: RecordOrigin[], collection: PackCollection, library: BehaviourLibrary): unknown[] {
  if (origins.length !== records.length) throw new Error(`compose ${collection}: ${records.length} records but ${origins.length} origins`);
  return records.map((record, index) => {
    const origin = origins[index]!;
    try {
      return expandRecordRefs(collection, record, library, origin.site);
    } catch (error) {
      throw new Error(`expand ${origin.path}: ${(error as Error).message}`);
    }
  });
}

/**
 * Loads the game data of a load root pack from the given spec/data directory, in the given mode (default: the root's
 * default mode). It is the one pack pipeline (ADR-0028, T-DATA-035): verify the root's manifest entry, resolve the load
 * order (the v2 dependency closure, or the legacy descriptor of a v1 manifest), read every declared file through the
 * manifest guard, compose the selected mode's play set, expand behaviour references on the raw trees, resolve block
 * layouts and validate. Mirrors Go Load.
 */
export function loadGameData(specDataDir: string, pack: string, modeId?: string): GameData {
  const source = new PackSource(specDataDir, pack);
  const packs = source.resolve();
  const { records, libraries } = source.records(packs);
  const comp = composePacks(packs, records, modeId);
  // The play set must declare the collections an executable game needs; say which packs it plays.
  for (const collection of ["blocks", "pawns", "cards"] as const) {
    if (comp.collections[collection].length === 0) {
      throw new Error(`mode "${recordId(comp.mode)}" plays packs ${comp.playPacks.join(", ")} but none declares ${collection}`);
    }
  }
  // Behaviours are expanded on the raw trees and not kept: GameData never holds a {use} reference.
  const library = behaviourLibrary(libraries);
  const mode = comp.mode as Mode;
  const collection = <T>(name: "blocks" | "pawns" | "cards" | "controlCards" | "threats" | "missions"): T[] => {
    const origins = source.origins(packs, records, comp, name);
    for (const [pack, parts] of Object.entries(mode.components ?? {})) for (const id of parts[name] ?? []) {
      if (!comp.collections[name].some((record, i) => origins[i]!.pack === pack && recordId(record) === id)) throw new Error(`mode "${mode.id}" lists unknown ${name} component ${pack}/${id}`);
    }
    const lent = (id: string, index: number) => { const parts = mode.components?.[origins[index]!.pack]; return !parts || (parts[name] ?? []).includes(id); };
    return (expandRecords(comp.collections[name], origins, name, library) as Array<{ id: string }>).filter((record, index) => lent(record.id, index)) as T[];
  };
  const blocks = playedCores(collection<Block>("blocks"), mode);
  const pawns = collection<Pawn>("pawns");
  const cards = collection<ActionCard>("cards");
  const controlCards = collection<ControlCard>("controlCards");
  const threats = collection<Threat>("threats");
  const missions = collection<MissionCard>("missions");
  const modes = comp.modes.length ? (comp.modes as Mode[]) : [mode];
  const layouts = source.layouts();
  // Check each block against its declared layout and fill the derived
  // cross-edge boundary map from that layout's entrance mapping.
  resolveBlockLayouts(blocks, layouts);
  const data: GameData = { blocks, pawns, cards, mode, controlCards, threats, missions, modes, layouts };
  validate(data);
  return data;
}

/** Locates spec/data and loads the given pack. */
export function loadDefault(pack: string): GameData {
  return loadGameData(findSpecDir(), pack);
}

/** Frozen provisional corpus for legacy regression scenarios, never official play. Its v1 manifest loads through the
 *  synthesized legacy descriptor, so the play set is the root alone. */
export function loadRegression(expansion: string, modeId?: string): GameData {
  const data = loadGameData(join(findSpecDir(), "../fixtures/provisional-v1/spec/data"), expansion);
  if (!modeId) return {...data,regressionFixture:"provisional-v1",mode:{...data.mode,provisional:true}};
  const mode = [data.mode, ...(data.modes ?? [])].find((entry) => entry.id === modeId);
  if (!mode) throw new Error(`unknown regression mode "${modeId}"`);
  return { ...data, regressionFixture:"provisional-v1", mode: {...mode,provisional:true} };
}

/** The threats available to a load root: the threats files of its whole closure (availability, not play), in load
 *  order. `regression` reads the frozen provisional-v1 corpus. */
export function loadThreats(pack: string, regression = false): Threat[] {
  const dir = regression ? join(findSpecDir(), "../fixtures/provisional-v1/spec/data") : findSpecDir();
  return loadThreatsFrom(dir, pack);
}

/** loadThreats for a given spec/data directory. Threat ids are unique across the closure; a closure in which no pack
 *  declares threats is an error. Mirrors Go LoadThreatsFrom. */
export function loadThreatsFrom(specDataDir: string, pack: string): Threat[] {
  const source = new PackSource(specDataDir, pack);
  const packs = source.resolve();
  const threats: unknown[] = [];
  const owners = new Map<string, number>();
  let declared = false;
  packs.forEach((member, at) => {
    const path = source.paths.get(member.id)?.get("threats");
    if (!path) return;
    declared = true;
    source.readCollection(path, "threats").forEach((tree, index) => {
      const id = recordId(tree);
      if (!id) throw new Error(`pack ${member.id} threats record ${index} has no id`);
      const prior = owners.get(id);
      if (prior !== undefined) {
        throw new Error(prior === at ? `duplicate threats id "${id}" in pack ${member.id}` : `duplicate threats id "${id}" in packs ${packs[prior]!.id} and ${member.id}`);
      }
      owners.set(id, at);
      threats.push(tree);
    });
  });
  if (!declared) throw new Error(`pack ${pack} declares no threats in its packs`);
  return threats as Threat[];
}

/** Selects a validated mode of a load root and recomposes its play set: the mode's expansions decide which packs'
 *  records are in play. The official default stays the root's defaultMode. */
export function loadMode(pack: string, modeId: string): GameData {
  if (!modeId) throw new Error(`unknown mode "${modeId}"`);
  return loadGameData(findSpecDir(), pack, modeId);
}

/** Keeps the Central Cores a mode names; a mode that names none plays every Core of its packs. */
function playedCores(blocks: Block[], mode: Mode): Block[] {
  const named = mode.centralCores;
  return named ? blocks.filter((block) => !block.isCentralCore || named.includes(block.id)) : blocks;
}

/** Light structural checks the loader guarantees to the engine. */
function validate(data: GameData): void {
  // Go's typed decode rejects malformed effect vocabulary nodes and unexpanded {use} references
  // (domain.DecodeEffectNode); the raw-JSON TS loader applies the same checks (T-DATA-011).
  for (const block of data.blocks) for (const effect of [block.effects?.inCybernet, block.effects?.underControl]) checkEffectEntry(effect);
  for (const card of data.cards) for (const effect of card.effects ?? []) checkEffectEntry(effect);
  if (data.blocks.length === 0) throw new Error("no blocks loaded");
  const cores = data.blocks.filter((b) => b.isCentralCore).length, wanted = data.mode.centralCores?.length ?? 1;
  if (cores !== wanted) {
    throw new Error(wanted === 1 ? `expected exactly one Central Core block, found ${cores}` : `expected ${wanted} Central Core blocks, found ${cores}`);
  }
  if (data.pawns.filter((p) => p.isStarter).length === 0) {
    throw new Error("no starter pawns found");
  }
  if (data.cards.length === 0) throw new Error("no action cards loaded");
  if (!data.mode.id) throw new Error("mode has no id");
}
