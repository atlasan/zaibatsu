// Content packs as the editor sees them (T-DATA-040, ADR-0028, DOCS/content-packs.md). The editor never guesses a
// pack from an asset-id prefix or a path convention: an asset's pack is its artifact's source-catalog game, and a
// draft's promotion target is the file its pack declares in pack.json. Pure apart from reading files under `root`,
// so tests run it on fixture repositories; server.ts serves the results at GET /api/packs and on every asset.
import { declaredTarget, loadCatalog, loadRecipes, targetFor, type IngestRecipe } from "../ingest-lib.ts";
import { packClosure, readPackRegistry, type PackRegistry } from "../pack-lib.ts";
import type { PackKind } from "../../impl/ts/src/data/packs.ts";
import type { AssetRecord } from "./model";

/** The editor resource kinds and the pack collection each one promotes into. */
export type EditorResource = "block" | "action-card";
const RESOURCE_COLLECTION: Readonly<Record<EditorResource, "blocks" | "cards">> = { block: "blocks", "action-card": "cards" };

/** Where an exported patch for a pack goes. `declared` is false while the pack has not declared the collection yet
 *  and only its ingest recipe names a target: the editor still exports for review, but tools/promote.ts refuses the
 *  patch until the pack declares the file. */
export interface EditorTarget { path: string; declared: boolean }
export interface EditorPack {
  id: string; name: string; kind: PackKind; rulesPrefix: string | null;
  targets: { block?: EditorTarget; actionCard?: EditorTarget };
}

/** The promotion target of a pack's records of one resource kind: the file the pack declares for the collection,
 *  else the recipe target of an undeclared collection, else null. A declared file the recipe disagrees with is an
 *  error, because tools/promote.ts would refuse every patch for it. */
export function promotionTarget(root: string, game: string, resource: EditorResource, recipes: readonly IngestRecipe[] = loadRecipes(root)): EditorTarget | null {
  const collection = RESOURCE_COLLECTION[resource];
  const declared = declaredTarget(root, game, collection);
  const recipe = targetFor(game, resource, [...recipes]);
  if (declared) {
    if (recipe && (recipe.path !== declared.path || recipe.schema !== declared.schema)) throw new Error(`spec/ingest/${game}.recipe.json promotes ${resource} records into ${recipe.path} (${recipe.schema}), but pack ${game} declares ${declared.path} (${declared.schema}); make the recipe target and spec/data/${game}/pack.json agree`);
    return { path: declared.path, declared: true };
  }
  return recipe ? { path: recipe.path, declared: false } : null;
}

/** The note an export carries when its target is not declared yet, or null. */
export function undeclaredTargetNote(game: string, resource: EditorResource, target: EditorTarget): string | null {
  if (target.declared) return null;
  const collection = RESOURCE_COLLECTION[resource];
  return `pack ${game} does not declare its ${collection} file yet, so tools/promote.ts will refuse this patch; declare it first: bun tools/scaffold.ts pack-file ${game} ${collection} (queue item pack-file:${game}/${collection})`;
}

/** Every pack in dependency load order (each pack's closure in id order, each pack once), with its editor targets.
 *  A registry error fails the call: the editor does not author against packs validate-spec would reject. */
export function editorPacks(root: string, registry: PackRegistry = readPackRegistry(root)): EditorPack[] {
  if (registry.errors.length) throw new Error(`spec/data packs have errors; run bun tools/packs.ts check:\n${registry.errors.join("\n")}`);
  const recipes = loadRecipes(root);
  const order: string[] = [];
  for (const id of [...registry.packs.keys()].sort()) for (const pack of packClosure(registry, id)) if (!order.includes(pack.id)) order.push(pack.id);
  return order.map((id) => {
    const pack = registry.packs.get(id)!;
    const block = promotionTarget(root, id, "block", recipes);
    const actionCard = promotionTarget(root, id, "action-card", recipes);
    return { id, name: pack.name, kind: pack.kind, rulesPrefix: pack.rules?.prefix ?? null, targets: { ...(block ? { block } : {}), ...(actionCard ? { actionCard } : {}) } };
  });
}

/** Source-catalog game by artifact id. */
export function catalogGames(root: string): Map<string, string> {
  return new Map(loadCatalog(root).map((item) => [item.id, item.game]));
}

/** The content pack of a source asset: its artifact's source-catalog game, which must be a pack. There is no
 *  asset-id prefix fallback; an uncatalogued artifact fails loudly. */
export function assetGame(asset: Pick<AssetRecord, "assetId" | "artifactId">, games: ReadonlyMap<string, string>, packIds: ReadonlySet<string>): string {
  const game = games.get(asset.artifactId);
  if (!game) throw new Error(`Asset ${asset.assetId}: artifact ${asset.artifactId} is not in DOCS/artifacts/source-catalog.json; catalog the artifact before transcribing its records.`);
  if (!packIds.has(game)) throw new Error(`Asset ${asset.assetId}: catalog game ${game} is not a content pack; add spec/data/${game}/pack.json (bun tools/scaffold.ts pack ${game} --kind <kind>).`);
  return game;
}
