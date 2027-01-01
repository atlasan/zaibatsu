// Shared ingestion helpers: ingest recipes (spec/ingest/<game>.recipe.json),
// the source catalog, vision candidate documents and promotion targets. Used by
// tools/promote.ts, tools/validate-spec.ts and the block editor so every tool
// resolves roles, paths and targets the same way. See DOCS/artifacts/ingestion.md.
//
// Identity: recipe game == content pack id == spec/data/<pack>/ directory == spec/provenance/<pack>.json name
// (ADR-0028). A recipe names where reviewed records go; the pack's pack.json declares which files exist for the
// loaders, so a target is promotable only once its pack declares the target's collection (declaredTarget).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { decodePack, type Pack, type PackCollection } from "../impl/ts/src/data/packs.ts";
import { isObject, schemaErrors, type Schema } from "./schema-lib.ts";

export const repoRoot = resolve(import.meta.dir, "..");

export interface IngestTarget { path: string; collection: string; schema: string }
export interface IngestProfile { role: string; kind: string; detector: string; sheetKind: string; analyzer?: "block" | "action-card"; target?: IngestTarget }
export interface IngestRecipe { game: string; core: string[]; profiles: IngestProfile[] }
export interface CatalogItem { id: string; path: string; game: string; role: string; authority?: string }

/** Catalog roles that are documents rather than printable components. */
export const DOCUMENT_ROLES = new Set(["readme", "rulebook", "release-archive", "updates"]);

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

export function recipeFiles(root = repoRoot): string[] {
  const dir = join(root, "spec/ingest");
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".recipe.json")).sort().map((name) => join(dir, name)) : [];
}

export function loadRecipes(root = repoRoot): IngestRecipe[] {
  return recipeFiles(root).map((path) => readJson<IngestRecipe>(path));
}

export function loadCatalog(root = repoRoot): CatalogItem[] {
  return readJson<{ assets: CatalogItem[] }>(join(root, "DOCS/artifacts/source-catalog.json")).assets;
}

/** The catalog item and recipe profile for a source artifact id. */
export function profileForArtifact(artifactId: string, root = repoRoot, recipes = loadRecipes(root), catalog = loadCatalog(root)): { item: CatalogItem; profile: IngestProfile } {
  const item = catalog.find((entry) => entry.id === artifactId);
  if (!item) throw new Error(`unknown source artifact ${artifactId}`);
  const recipe = recipes.find((entry) => entry.game === item.game);
  if (!recipe) throw new Error(`no ingest recipe for game ${item.game} (spec/ingest/${item.game}.recipe.json)`);
  const profile = recipe.profiles.find((entry) => entry.role === item.role);
  if (!profile) throw new Error(`${artifactId}: role ${item.role} has no profile in spec/ingest/${item.game}.recipe.json`);
  return { item, profile };
}

/** The asset group (source artifact id) of a cut asset id: `sp-en-blocks-a4-p01-c02` -> `sp-en-blocks-a4`. */
export function artifactOfAsset(assetId: string): string { return assetId.replace(/-p\d{2}-(?:c\d{2}|sheet)$/, ""); }

/** Where hexvision writes an artifact's candidates, plus the legacy location still read. */
export function visionCandidatePaths(artifactId: string, root = repoRoot): string[] {
  return [
    join(root, "tmp/artifacts/build", artifactId, "hexvision", `${artifactId}.vision.json`),
    join(root, "tools/hexvision/out", `${artifactId}.vision.json`),
  ];
}

let visionSchemaCache: Schema | null = null;
function visionSchema(root: string): Schema {
  if (root !== repoRoot) return readJson<Schema>(join(root, "spec/schema/vision-candidate.schema.json"));
  return visionSchemaCache ??= readJson<Schema>(join(root, "spec/schema/vision-candidate.schema.json"));
}

export function visionCandidateErrors(doc: unknown, root = repoRoot): string[] {
  return schemaErrors(doc, visionSchema(root));
}

export interface VisionTile { asset: string; [key: string]: unknown }
export interface VisionDocument { tool: "hexvision"; schemaVersion: 2; asset: string; kind: "block" | "action-card"; provisional: true; tiles: VisionTile[]; duplicateGroups?: string[][] }
export type LoadedVision = { path: string; doc: VisionDocument | null; errors: string[] };

/** The first existing candidate document for an artifact, validated against the schema; null when none exists. */
export function loadVisionCandidates(artifactId: string, root = repoRoot): LoadedVision | null {
  const path = visionCandidatePaths(artifactId, root).find(existsSync);
  if (!path) return null;
  let raw: unknown;
  try { raw = readJson<unknown>(path); } catch (error) { return { path, doc: null, errors: [`cannot parse: ${(error as Error).message}`] }; }
  const errors = visionCandidateErrors(raw, root);
  if (isObject(raw) && raw.asset !== artifactId) errors.push(`$.asset ${String(raw.asset)} does not match artifact ${artifactId}`);
  return { path, doc: errors.length ? null : raw as unknown as VisionDocument, errors };
}

/** Every recipe profile that promotes into `targetPath`, with its game. */
export function targetsForPath(targetPath: string, recipes = loadRecipes()): Array<{ game: string; profile: IngestProfile & { target: IngestTarget } }> {
  return recipes.flatMap((recipe) => recipe.profiles.filter((profile): profile is IngestProfile & { target: IngestTarget } => profile.target?.path === targetPath).map((profile) => ({ game: recipe.game, profile })));
}

/** The promotion target for a game's records of an asset kind (e.g. "block"), if a recipe declares one. */
export function targetFor(game: string, kind: string, recipes = loadRecipes()): IngestTarget | null {
  return recipes.find((recipe) => recipe.game === game)?.profiles.find((profile) => profile.kind === kind && profile.target)?.target ?? null;
}

/** Content pack `game` (spec/data/<game>/pack.json, decoded strictly as the loaders do), or null when it has none or
 *  it does not decode (validate-spec reports why). */
export function readPack(root: string, game: unknown): Pack | null {
  if (typeof game !== "string" || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(game)) return null;
  const path = join(root, "spec/data", game, "pack.json");
  if (!existsSync(path)) return null;
  try { return decodePack(game, readFileSync(path, "utf8")); } catch { return null; }
}

/** The file pack `game` declares for `collection`, as a promotion target, or null when the pack does not declare that
 *  collection (or is not a pack). Records may be promoted only into a declared file (tools/promote.ts apply). */
export function declaredTarget(root: string, game: string, collection: string): IngestTarget | null {
  const file = readPack(root, game)?.files[collection as PackCollection];
  return file ? { path: `spec/data/${game}/${file.path}`, collection, schema: file.schema } : null;
}

/** Structural and cross-file problems in the ingest recipes (used by validate-spec). A recipe's game must be a
 *  content pack: recipe game == pack id == data directory == provenance name. */
export function recipeErrors(root = repoRoot): string[] {
  const errors: string[] = [];
  const schema = readJson<Schema>(join(root, "spec/schema/ingest-recipe.schema.json"));
  const catalog = loadCatalog(root);
  const games = new Set<string>();
  for (const path of recipeFiles(root)) {
    const label = path.slice(root.length + 1).replaceAll("\\", "/");
    const recipe = readJson<IngestRecipe>(path);
    for (const message of schemaErrors(recipe, schema)) errors.push(`${label}: ${message}`);
    if (!Array.isArray(recipe.profiles) || !Array.isArray(recipe.core)) continue;
    if (`${recipe.game}.recipe.json` !== path.split(/[\\/]/).at(-1)) errors.push(`${label}: game ${recipe.game} must match the file name`);
    // Only an absent pack.json is reported here; a pack.json that does not decode is reported by validate-spec's pack
    // structure phase, and a missing or malformed game by the schema check above.
    if (typeof recipe.game === "string" && /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(recipe.game) && !existsSync(join(root, "spec/data", recipe.game, "pack.json"))) errors.push(`${label}: game ${recipe.game} is not a content pack; add spec/data/${recipe.game}/pack.json (bun tools/scaffold.ts pack ${recipe.game} --kind <kind>)`);
    games.add(recipe.game);
    const roles = new Set<string>();
    for (const profile of recipe.profiles) {
      if (roles.has(profile.role)) errors.push(`${label}: duplicate profile for role ${profile.role}`);
      roles.add(profile.role);
      if (profile.target && !existsSync(join(root, profile.target.schema))) errors.push(`${label}: ${profile.role} target schema ${profile.target.schema} does not exist`);
      if (profile.target && !profile.target.path.startsWith(`spec/data/${recipe.game}/`)) errors.push(`${label}: ${profile.role} target ${profile.target.path} must live under spec/data/${recipe.game}/`);
      // Control cards have no detector: their target only says where hand-read records go.
      if (profile.target && !profile.analyzer && profile.kind !== "control-card") errors.push(`${label}: ${profile.role} declares a promotion target without an analyzer`);
    }
    for (const item of catalog.filter((entry) => entry.game === recipe.game && !DOCUMENT_ROLES.has(entry.role))) {
      if (!roles.has(item.role)) errors.push(`${label}: catalogued artifact ${item.id} has role ${item.role} without a profile`);
    }
    for (const id of recipe.core) {
      const item = catalog.find((entry) => entry.id === id);
      if (!item) errors.push(`${label}: core artifact ${id} is not in the source catalog`);
      else if (item.game !== recipe.game) errors.push(`${label}: core artifact ${id} belongs to ${item.game}`);
      else if (!roles.has(item.role)) errors.push(`${label}: core artifact ${id} has no profile for role ${item.role}`);
    }
  }
  for (const game of new Set(catalog.map((entry) => entry.game))) {
    if (!games.has(game)) errors.push(`spec/ingest: no recipe for catalog game ${game}`);
  }
  return errors;
}
