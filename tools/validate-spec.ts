#!/usr/bin/env bun
import {modeBonusSupplyErrors} from "./validate-bonus.ts";

// Validates the tracked knowledge baseline without requiring ignored source PDFs.
// Full source checksum verification remains tools/verify-artifacts.ts.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {blockSourceErrors,controlCardSourceErrors,expandedSourceBlocks} from "./validate-blocks.ts";
import {parseBehaviours,type Behaviour} from "../impl/ts/src/data/behaviours.ts";
import { allowComment, collectionSchema, schemaErrors, type Schema } from "./schema-lib.ts";
import { loadRecipes, recipeErrors } from "./ingest-lib.ts";
import { packContext, packErrors, readPackRegistry } from "./pack-lib.ts";
import { BEHAVIOUR_SCHEMA_PATH, BEHAVIOURS_PATH, behaviourErrors, opsCatalogErrors, repoReader } from "./ops-lib.ts";

type Json = Record<string, unknown>;
const root = resolve(import.meta.dir, "..");
const failures: string[] = [];
const validationManifestPath = join(root, "spec/validation/manifest.json");

function fail(message: string): void { failures.push(message); }
function readJson(path: string): Json {
  try { return JSON.parse(readFileSync(path, "utf8")) as Json; }
  catch (error) { fail(`cannot parse ${path}: ${(error as Error).message}`); return {}; }
}
function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function strings(value: unknown): string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string") ? value : [];
}
function validId(value: unknown): value is string { return typeof value === "string" && /^[a-z0-9-]+$/.test(value); }
function isObject(value: unknown): value is Json { return typeof value === "object" && value !== null && !Array.isArray(value); }
function rel(path: string): string { return relative(root, path).replaceAll("\\", "/"); }

type ManifestEntry = { expansion: string; files: Array<{ path: string; sha256: string }> };

const schemaValidated = new Set<string>();
function validateFileAgainstSchema(path: string, schema: Schema, label: string): void {
  schemaValidated.add(rel(path));
  const data = readJson(path);
  for (const message of schemaErrors(data, schema)) fail(`${label}: ${message}`);
}

function buildValidationManifestEntry(expansion: string, files: string[]): ManifestEntry {
  return {
    expansion,
    files: files
      .map((path) => ({ path: rel(path), sha256: sha256File(path) }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  };
}

function writeValidationManifest(entries: ManifestEntry[]): void {
  mkdirSync(join(root, "spec/validation"), { recursive: true });
  writeFileSync(validationManifestPath, `${JSON.stringify({
    manifestVersion: 1,
    generatedBy: "tools/validate-spec.ts",
    entries,
  }, null, 2)}\n`);
}

const artifactCatalog = readJson(join(root, "DOCS/artifacts/source-catalog.json"));
const artifactIds = new Set(strings((artifactCatalog.assets as Json[] | undefined)?.map((asset) => asset.id)));
const assetManifest = readJson(join(root, "spec/assets/manifest.json"));
const assetIds = new Set(strings((assetManifest.assets as Json[] | undefined)?.map((asset) => asset.assetId)));
const knowledgeTaxonomy = readJson(join(root, "spec/knowledge/taxonomy.json"));
const knowledgeCatalog = readJson(join(root, "spec/knowledge/catalog.json"));
const knowledgeRelations = readJson(join(root, "spec/knowledge/relations.json"));
const blockSchema = readJson(join(root, "spec/schema/block.schema.json"));
const pawnSchema = readJson(join(root, "spec/schema/pawn.schema.json"));
const actionCardSchema = readJson(join(root, "spec/schema/action-card.schema.json"));
const modeSchema = readJson(join(root, "spec/schema/mode.schema.json"));
const controlCardSchema = readJson(join(root, "spec/schema/control-card.schema.json"));
const threatSchema = readJson(join(root, "spec/schema/threat.schema.json"));
const missionCardSchema = readJson(join(root, "spec/schema/mission-card.schema.json"));
const behaviourSchema = readJson(join(root, BEHAVIOUR_SCHEMA_PATH));
const inventory = readJson(join(root, "spec/inventory.json"));
const transcriptPaths = [
  "DOCS/rules/transcripts/README.md",
  "DOCS/rules/transcripts/speedrunners-rulebook.en.md",
  "DOCS/rules/transcripts/speedrunners-rulebook.es.md",
  "DOCS/rules/transcripts/shadowraiders-rulebook.en.md",
  "DOCS/rules/transcripts/shadowraiders-rulebook.es.md",
  "DOCS/rules/transcripts/speedrunners-components.en.md",
  "DOCS/rules/transcripts/speedrunners-components.es.md",
  "DOCS/rules/transcripts/shadowraiders-components.en.md",
  "DOCS/rules/transcripts/shadowraiders-components.es.md",
];
for (const path of transcriptPaths) {
  if (!existsSync(join(root, path))) fail(`missing tracked transcript ${path}`);
}
for (const message of recipeErrors(root)) fail(`ingest recipe: ${message}`);
// Content packs (ADR-0028): every spec/data/<id>/ directory is a pack; registry and structure checks (T-DATA-031),
// then the record pack-identity rules that replace the closed game enums (T-DATA-032).
const packRegistry = readPackRegistry(root);
const packCtx = packContext(root);
for (const message of [...packRegistry.errors, ...packErrors(root, packRegistry, packCtx, "structure"), ...packErrors(root, packRegistry, packCtx, "records")]) fail(message);
const blockLayoutData = readJson(join(root, "spec/data/block-layouts.json"));
validateFileAgainstSchema(join(root, "spec/data/block-layouts.json"), allowComment(readJson(join(root, "spec/schema/block-layout.schema.json"))), "block-layouts.json");
// Layout registry: every block layout is self-consistent data the engines read directly.
const declaredLayoutIds = new Set<string>();
for (const layout of (blockLayoutData.layouts as Json[] | undefined) ?? []) {
  const id = String(layout.id);
  if (declaredLayoutIds.has(id)) fail(`block layout ${id} is declared twice`);
  declaredLayoutIds.add(id);
  const zones = Array.isArray(layout.zones) ? layout.zones as Json[] : [];
  const zoneIdsInLayout = new Set(zones.map((zone) => String(zone.id)));
  if (zoneIdsInLayout.size !== zones.length) fail(`block layout ${id} has duplicate zone ids`);
  if (layout.smallHexCount !== zones.length) fail(`block layout ${id} smallHexCount must equal its zone count`);
  const edges = Array.isArray(layout.edges) ? layout.edges as Json[] : [];
  edges.forEach((edge, index) => {
    if (edge.id !== `e${index + 1}`) fail(`block layout ${id} entrances must be listed clockwise as e1..e6 (found ${String(edge.id)} at position ${index + 1})`);
    if (!zoneIdsInLayout.has(String(edge.zoneId))) fail(`block layout ${id} entrance ${String(edge.id)} maps to undeclared zone ${String(edge.zoneId)}`);
  });
  for (const zone of zones) {
    for (const other of strings(zone.touches)) {
      const target = zones.find((candidate) => candidate.id === other);
      if (!target || other === zone.id || !strings(target.touches).includes(String(zone.id))) fail(`block layout ${id} zone ${String(zone.id)} touch ${other} must name another declared zone that touches it back`);
    }
  }
}
const standardBlockLayout = (blockLayoutData.layouts as Json[] | undefined)?.find((layout) => layout.id === "standard-seven-zone-2-3-2-pointy");
const standardZoneIds = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "h7"]);
if (!standardBlockLayout || standardBlockLayout.smallHexCount !== 7 || !Array.isArray(standardBlockLayout.zones) || standardBlockLayout.zones.length !== 7 || !Array.isArray(standardBlockLayout.corners) || standardBlockLayout.corners.length !== 6 || !Array.isArray(standardBlockLayout.edges) || standardBlockLayout.edges.length !== 6) {
  fail("block-layouts.json must declare calibrated seven-zone block geometry");
} else {
  const zones = standardBlockLayout.zones as Json[];
  const ids = new Set(zones.map((zone) => String(zone.id)));
  if (ids.size !== 7 || [...standardZoneIds].some((id) => !ids.has(id)) || zones.some((zone) => !Number.isFinite(zone.x) || !Number.isFinite(zone.y) || !Array.isArray(zone.touches))) fail("standard seven-zone layout must contain exact named zones with coordinates and adjacency");
  const entranceZoneIds = (standardBlockLayout.edges as Json[]).map((edge) => String(edge.zoneId));
  if (JSON.stringify(entranceZoneIds) !== JSON.stringify(["h3", "h4", "h5", "h6", "h7", "h2"])) fail("each clockwise entrance must map to its matching standardized ring hex");
  const shape = standardBlockLayout.zoneShape as Json | undefined;
  const width = shape?.width as number | undefined; const height = shape?.height as number | undefined;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width! <= 0 || height! <= 0) fail("standard seven-zone layout must declare positive zone dimensions");
  else {
    const minX = Math.min(...zones.map((zone) => (zone.x as number) - width! / 2)); const maxX = Math.max(...zones.map((zone) => (zone.x as number) + width! / 2));
    const minY = Math.min(...zones.map((zone) => (zone.y as number) - height! / 2)); const maxY = Math.max(...zones.map((zone) => (zone.y as number) + height! / 2));
    if (Math.abs(Number((zones.find((z) => z.id === "h2")?.x)) - 33.3333) > .01 || Math.abs(Number((zones.find((z) => z.id === "h3")?.x)) - 66.6667) > .01 || Math.abs(Number((zones.find((z) => z.id === "h7")?.x)) - 16.6667) > .01 || Math.abs(Number((zones.find((z) => z.id === "h4")?.x)) - 83.3333) > .01) fail("seven placement hexes must use the source-aligned 2-3-2 point-up anchors");
  }
}
const externalCatalog = readJson(join(root, "DOCS/artifacts/external-sources.json"));
const externalIds = new Set<string>();
for (const source of (externalCatalog.sources as Json[] | undefined) ?? []) {
  if (!validId(source.id) || externalIds.has(source.id)) {
    fail(`invalid or duplicate external source id ${String(source.id)}`);
    continue;
  }
  externalIds.add(source.id);
  if (typeof source.url !== "string" || !source.url.startsWith("https://")
    || !["primary", "supporting"].includes(String(source.authority))) {
    fail(`invalid external source metadata for ${String(source.id)}`);
  }
  if (source.id.startsWith("bgg-") && source.purpose !== "listing-metadata-only") {
    fail(`BoardGameGeek source ${source.id} must remain listing metadata only`);
  }

}
for(const file of ["spec/data/speedrunners/mode.json","spec/data/speedrunners/modes.json"]) {const loaded=readJson(join(root,file)),modes=(loaded.modes as Json[]|undefined)??[loaded];for(const mode of modes)for(const error of modeBonusSupplyErrors(mode,inventory.products as Json[]))fail(error);}
if (inventory.inventoryVersion !== 1) fail("spec/inventory.json must declare inventoryVersion 1");
const rights = inventory.rights as Json | undefined;
const rightsEvidence = rights?.evidence as Json | undefined;
if (!rights || !validId(rightsEvidence?.artifactId) || !artifactIds.has(rightsEvidence.artifactId)) {
  fail("inventory rights evidence must reference a cataloged artifact");
}

const productIds = new Set<string>();
for (const product of (inventory.products as Json[] | undefined) ?? []) {
  if (!validId(product.id) || productIds.has(product.id)) fail(`invalid or duplicate product id ${String(product.id)}`);
  if (typeof product.id === "string") productIds.add(product.id);
  for (const id of [...strings(product.primaryArtifacts), ...strings(product.crossCheckArtifacts)]) {
    if (!artifactIds.has(id)) fail(`product ${String(product.id)} references unknown artifact ${id}`);
  }
  const components = product.components as Json[] | undefined;
  if (!Array.isArray(components) || components.length === 0) fail(`product ${String(product.id)} has no components`);
  for (const component of components ?? []) {
    if (typeof component.kind !== "string" || !Number.isInteger(component.count) || (component.count as number) < 1) {
      fail(`invalid component in ${String(product.id)}`);
    }
    const evidence = component.evidence as Json | undefined;
    if (!validId(evidence?.artifactId) || !artifactIds.has(evidence.artifactId) || typeof evidence.locator !== "string") {
      fail(`component ${String(component.kind)} in ${String(product.id)} lacks cataloged evidence`);
    }
  }
}

const modeIds = new Set<string>();
for (const mode of (inventory.modes as Json[] | undefined) ?? []) {
  if (!validId(mode.id) || modeIds.has(mode.id)) fail(`invalid or duplicate mode id ${String(mode.id)}`);
  if (typeof mode.id === "string") modeIds.add(mode.id);
  const players = mode.players as Json | undefined;
  if (!Number.isInteger(players?.min) || !Number.isInteger(players?.max) || (players?.min as number) > (players?.max as number)) {
    fail(`invalid player range for mode ${String(mode.id)}`);
  }
  const evidence = mode.evidence as Json | undefined;
  if (!validId(evidence?.artifactId) || !artifactIds.has(evidence.artifactId) || typeof evidence.locator !== "string") {
    fail(`mode ${String(mode.id)} lacks cataloged evidence`);
  }
}

// The editor example is non-canonical, but must use the source-backed seven-zone model.
const editorSession = readJson(join(root, "spec/editor/block-editor-session.example.json"));
const zoneIds = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "h7"]);
if (editorSession.sessionVersion !== 4 || editorSession.assetManifestPath !== "spec/assets/manifest.json") fail("block editor example must declare sessionVersion 4 and the canonical asset manifest");
for (const document of (editorSession.documents as Json[] | undefined) ?? []) {
  const source = document.source as Json | undefined; const block = document.block as Json | undefined; const provenance = document.provenance as Json | undefined;
  if (document.resourceType !== "block" || !validId(document.id) || !assetIds.has(String(source?.assetId))) fail(`block editor document ${String(document.id)} has an invalid source asset`);
  if (block?.layoutId !== "standard-seven-zone-2-3-2-pointy") fail(`block editor document ${String(document.id)} must use the standard seven-zone layout`);
  if (!Array.isArray(block?.edges) || block.edges.length !== 6 || !Array.isArray(block?.boundarySpaces) || block.boundarySpaces.length !== 6 || !Array.isArray(block?.bonusCorners) || block.bonusCorners.length !== 6) fail(`block editor document ${String(document.id)} must define six edges, boundary lists, and corners`);
  const owners = new Set<string>(); const spaces = (block?.spaces as Json[] | undefined) ?? []; const spaceIds = new Set(spaces.map((space) => String(space.id)));
  for (const space of spaces) {
    const selected = space.zoneIds as Json[] | undefined; const capacity = space.capacity;
    if (!validId(space.id) || !Array.isArray(selected) || !selected.length || new Set(selected.map(String)).size !== selected.length || selected.some((id) => !zoneIds.has(String(id)))) fail(`block editor document ${String(document.id)} has invalid selected zones`);
    for (const id of selected ?? []) { if (owners.has(String(id))) fail(`block editor document ${String(document.id)} has duplicate zone ownership ${String(id)}`); owners.add(String(id)); }
    if (!(capacity === "unlimited" || (Number.isInteger(capacity) && (capacity as number) > 0))) fail(`block editor document ${String(document.id)} has invalid explicit capacity`);
    if (space.displayShape !== undefined && !["auto", "circle", "capsule", "compound"].includes(String(space.displayShape))) fail(`block editor document ${String(document.id)} has invalid display shape`);
    if (!Array.isArray(space.neighbors) || space.neighbors.some((id) => !spaceIds.has(String(id)))) fail(`block editor document ${String(document.id)} has invalid inferred neighbours`);
  }
  if (typeof source?.assetId === "string" && !strings(block?.assetRefs).includes(source.assetId)) fail(`block editor document ${String(document.id)} must retain its selected asset reference`);
  if (!artifactIds.has(String(provenance?.primaryArtifactId)) || !Number.isInteger(provenance?.page) || typeof provenance?.locator !== "string") fail(`block editor document ${String(document.id)} lacks primary provenance`);
}
// Prevent the runtime seed from being misrepresented as source-verified content.
for (const expansion of ["speedrunners", "shadowraiders"]) {
  const dataDir = join(root, "spec/data", expansion);
  if (!existsSync(dataDir)) { fail(`missing data directory for ${expansion}`); continue; }
  for (const name of readdirSync(dataDir).filter((file) => file.endsWith(".json"))) {
    const content = readJson(join(dataDir, name));
    const groups = ["blocks", "pawns", "cards", "controlCards", "threats", "missions"];
    for (const group of groups) {
      const records = content[group];
      if (!Array.isArray(records)) continue;
      const ids = new Set<string>();
      for (const record of records as Json[]) {
        if (!validId(record.id) || ids.has(record.id)) fail(`${expansion}/${name} has invalid or duplicate record id ${String(record.id)}`);
        if (group === "blocks" && !declaredLayoutIds.has(String(record.layoutId ?? "standard-seven-zone-2-3-2-pointy"))) fail(`${expansion}/${name} block ${String(record.id)} must use a layout declared in spec/data/block-layouts.json`);
        if (group === "cards" && isObject(record.attach) && (record.attach.class !== undefined || record.attach.forbiddenClasses !== undefined) && !["pawn","enemy"].includes(String(record.attach.as))) fail(`${expansion}/${name} card ${String(record.id)} target-class restrictions require a pawn or enemy attachment`);
        if(group==="cards" && isObject(record.attach) && record.attach.delete!==undefined) {
          const attach=record.attach;
          if(!["pawn","enemy"].includes(String(attach.as)) || strings(attach.grants).includes("delete") || (Array.isArray(attach.abilityUses) && attach.abilityUses.some(use=>isObject(use) && use.ability==="delete"))) fail(`${expansion}/${name} card ${String(record.id)} has incompatible printed Delete fields`);
        }
        if(group==="cards") {
          const attach=isObject(record.attach)?record.attach:undefined;
          if(attach?.controllerHand!==undefined && !["pawn","enemy"].includes(String(attach.as))) fail(`${expansion}/${name} card ${String(record.id)} hand visibility requires a pawn attachment`);
          if(attach?.forbiddenDestinations!==undefined && !["pawn","enemy"].includes(String(attach.as))) fail(`${expansion}/${name} card ${String(record.id)} movement restrictions require a pawn attachment`);
          const effects=Array.isArray(record.effects)?record.effects.filter(isObject):[];
          if(effects.some(effect=>effect.kind==="gain-target-control") && (attach?.as!=="enemy" || (attach.cost!==undefined && attach.cost!==0) || effects.filter(effect=>effect.trigger==="on-attach").length!==1)) fail(`${expansion}/${name} card ${String(record.id)} has unsupported attachment control timing/target/cost`);
        }
        if (typeof record.id === "string") ids.add(record.id);
      }
    }
  }
}

// The shared behaviours library (T-DATA-012) follows the same id rule as the expansion collections.
{
  const ids = new Set<string>();
  for (const record of (readJson(join(root, BEHAVIOURS_PATH)).behaviours as Json[] | undefined) ?? []) {
    if (!validId(record.id) || ids.has(record.id)) fail(`shared/behaviours.json has invalid or duplicate record id ${String(record.id)}`);
    if (typeof record.id === "string") ids.add(record.id);
  }
}

validateFileAgainstSchema(join(root, BEHAVIOURS_PATH), collectionSchema("behaviours", behaviourSchema), "shared/behaviours.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/blocks.json"), collectionSchema("blocks", blockSchema), "speedrunners/blocks.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/pawns.json"), collectionSchema("pawns", pawnSchema), "speedrunners/pawns.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/action-cards.json"), collectionSchema("cards", actionCardSchema), "speedrunners/action-cards.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/control-cards.json"), collectionSchema("controlCards", controlCardSchema), "speedrunners/control-cards.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/mode.json"), allowComment(modeSchema), "speedrunners/mode.json");
validateFileAgainstSchema(join(root, "spec/data/speedrunners/modes.json"), collectionSchema("modes", modeSchema), "speedrunners/modes.json");
validateFileAgainstSchema(join(root, "spec/data/shadowraiders/control-cards.json"), collectionSchema("controlCards", controlCardSchema), "shadowraiders/control-cards.json");
validateFileAgainstSchema(join(root, "spec/data/shadowraiders/modes.json"), collectionSchema("modes", modeSchema), "shadowraiders/modes.json");
validateFileAgainstSchema(join(root, "spec/data/shadowraiders/threats.json"), collectionSchema("threats", threatSchema), "shadowraiders/threats.json");
validateFileAgainstSchema(join(root, "spec/data/shadowraiders/missions.json"), collectionSchema("missions", missionCardSchema), "shadowraiders/missions.json");
// Source rules run on the blocks as the loaders see them: {use} references expanded (T-DATA-012).
const sourceBehaviours=(()=>{try{return parseBehaviours(readJson(join(root,BEHAVIOURS_PATH)));}catch{return new Map<string,Behaviour>();}})(); // behaviourErrors reports a malformed library
const sourceBlocks=expandedSourceBlocks((readJson(join(root,"spec/data/speedrunners/blocks.json")).blocks as Json[])??[],sourceBehaviours);
for(const error of sourceBlocks.errors) fail(`speedrunners/blocks.json: ${error}`);
for(const error of blockSourceErrors(sourceBlocks.blocks,(readJson(join(root,"spec/data/speedrunners/pawns.json")).pawns as Json[])??[],(readJson(join(root,"spec/data/speedrunners/control-cards.json")).controlCards as Json[])??[])) fail(error);
for(const error of controlCardSourceErrors((readJson(join(root,"spec/data/speedrunners/pawns.json")).pawns as Json[])??[],(readJson(join(root,"spec/data/speedrunners/control-cards.json")).controlCards as Json[])??[])) fail(error);
for (const error of opsCatalogErrors(root)) fail(error);
for (const error of behaviourErrors(repoReader(root))) fail(error);

// The knowledge layer is the canonical cross-reference index across sources, assets, data, and docs.
if (knowledgeTaxonomy.taxonomyVersion !== 1) fail("spec/knowledge/taxonomy.json must declare taxonomyVersion 1");
const allowedKnowledgeTags = new Set<string>();
for (const tag of (knowledgeTaxonomy.tags as Json[] | undefined) ?? []) {
  if (typeof tag.tag !== "string" || !/^[a-z][a-z0-9-]*:[a-z0-9-]+$/.test(tag.tag) || typeof tag.description !== "string" || !tag.description.trim()) {
    fail(`invalid knowledge tag ${String(tag.tag)}`);
    continue;
  }
  if (allowedKnowledgeTags.has(tag.tag)) fail(`duplicate knowledge tag ${tag.tag}`);
  allowedKnowledgeTags.add(tag.tag);
}
const allowedRelationTypes = new Set<string>();
for (const relationType of (knowledgeTaxonomy.relationTypes as Json[] | undefined) ?? []) {
  if (typeof relationType.type !== "string" || !/^[a-z][a-z0-9-]*$/.test(relationType.type) || typeof relationType.description !== "string" || !relationType.description.trim()) {
    fail(`invalid knowledge relation type ${String(relationType.type)}`);
    continue;
  }
  if (allowedRelationTypes.has(relationType.type)) fail(`duplicate knowledge relation type ${relationType.type}`);
  allowedRelationTypes.add(relationType.type);
}

if (knowledgeCatalog.catalogVersion !== 1) fail("spec/knowledge/catalog.json must declare catalogVersion 1");
const knowledgeEntries = new Map<string, Json>();
for (const entry of (knowledgeCatalog.entries as Json[] | undefined) ?? []) {
  if (typeof entry.entryId !== "string" || !/^[a-z0-9./-]+$/.test(entry.entryId)) { fail(`invalid knowledge entry id ${String(entry.entryId)}`); continue; }
  if (knowledgeEntries.has(entry.entryId)) { fail(`duplicate knowledge entry id ${entry.entryId}`); continue; }
  knowledgeEntries.set(entry.entryId, entry);
  if (typeof entry.kind !== "string" || !/^[a-z][a-z0-9-]*$/.test(entry.kind)) fail(`invalid knowledge entry kind for ${entry.entryId}`);
  if (typeof entry.localId !== "string" || !/^[a-z0-9./-]+$/.test(entry.localId)) fail(`invalid knowledge localId for ${entry.entryId}`);
  if (typeof entry.title !== "string" || !entry.title.trim()) fail(`knowledge entry ${entry.entryId} needs a title`);
  if (!["provisional", "cataloged", "verified", "implemented"].includes(String(entry.status))) fail(`knowledge entry ${entry.entryId} has invalid status ${String(entry.status)}`);
  if (entry.expansion !== undefined && !packRegistry.packs.has(String(entry.expansion))) fail(`knowledge entry ${entry.entryId} has invalid expansion ${String(entry.expansion)}; it must be a pack id under spec/data/`);
  const tags = entry.tags as Json[] | undefined;
  if (!Array.isArray(tags) || tags.length === 0) fail(`knowledge entry ${entry.entryId} must declare tags`);
  const tagSet = new Set<string>();
  for (const tag of tags ?? []) {
    if (typeof tag !== "string" || !allowedKnowledgeTags.has(tag)) fail(`knowledge entry ${entry.entryId} references unknown tag ${String(tag)}`);
    else if (tagSet.has(tag)) fail(`knowledge entry ${entry.entryId} duplicates tag ${tag}`);
    else tagSet.add(tag);
  }
  if (typeof entry.kind === "string" && !tagSet.has(`resource:${entry.kind}`)) fail(`knowledge entry ${entry.entryId} must include resource:${entry.kind}`);
  if (typeof entry.status === "string" && !tagSet.has(`status:${entry.status}`)) fail(`knowledge entry ${entry.entryId} must include status:${entry.status}`);
  if (typeof entry.expansion === "string" && !tagSet.has(`game:${entry.expansion}`)) fail(`knowledge entry ${entry.entryId} must include game:${entry.expansion}`);
  const refs = entry.refs as Json | undefined;
  if (!refs) { fail(`knowledge entry ${entry.entryId} is missing refs`); continue; }
  for (const path of strings(refs.filePaths)) {
    if (!existsSync(join(root, path))) fail(`knowledge entry ${entry.entryId} references missing file path ${path}`);
  }
  for (const path of strings(refs.docPaths)) {
    if (!existsSync(join(root, path))) fail(`knowledge entry ${entry.entryId} references missing doc path ${path}`);
  }
  for (const assetId of strings(refs.assetIds)) {
    if (!assetIds.has(assetId)) fail(`knowledge entry ${entry.entryId} references unknown asset ${assetId}`);
  }
  for (const sourceId of strings(refs.sourceIds)) {
    if (!artifactIds.has(sourceId)) fail(`knowledge entry ${entry.entryId} references unknown source ${sourceId}`);
  }
}

if (knowledgeRelations.catalogVersion !== 1) fail("spec/knowledge/relations.json must declare catalogVersion 1");
for (const relation of (knowledgeRelations.relations as Json[] | undefined) ?? []) {
  if (typeof relation.type !== "string" || !allowedRelationTypes.has(relation.type)) fail(`invalid knowledge relation type ${String(relation.type)}`);
  if (typeof relation.from !== "string" || !knowledgeEntries.has(relation.from)) fail(`knowledge relation references unknown from entry ${String(relation.from)}`);
  if (typeof relation.to !== "string" || !knowledgeEntries.has(relation.to)) fail(`knowledge relation references unknown to entry ${String(relation.to)}`);
  if (relation.locator !== undefined && (typeof relation.locator !== "string" || !relation.locator.trim())) fail(`knowledge relation ${String(relation.type)} must use a non-empty locator`);
  if (relation.note !== undefined && (typeof relation.note !== "string" || !relation.note.trim())) fail(`knowledge relation ${String(relation.type)} must use a non-empty note`);
}

for (const asset of (assetManifest.assets as Json[] | undefined) ?? []) {
  if (typeof asset.gameplayRef !== "string") continue;
  const target = knowledgeEntries.get(asset.gameplayRef);
  if (!target) { fail(`asset ${String(asset.assetId)} gameplayRef points to unknown knowledge entry ${asset.gameplayRef}`); continue; }
  if (target.status !== "verified") fail(`asset ${String(asset.assetId)} gameplayRef must point to a verified knowledge entry`);
}

const validationManifestEntries: ManifestEntry[] = [];
const speedrunnersLoaderFiles = [
  join(root, "spec/data/speedrunners/control-cards.json"),
  join(root, "spec/schema/control-card.schema.json"),
  join(root, "spec/data/speedrunners/modes.json"),
  join(root, "spec/data/speedrunners/blocks.json"),
  join(root, "spec/data/speedrunners/pawns.json"),
  join(root, "spec/data/speedrunners/action-cards.json"),
  join(root, "spec/data/speedrunners/mode.json"),
  join(root, "spec/data/block-layouts.json"),
  join(root, "spec/schema/block-layout.schema.json"),
  join(root, "spec/schema/block.schema.json"),
  join(root, "spec/schema/pawn.schema.json"),
  join(root, "spec/schema/action-card.schema.json"),
  join(root, "spec/schema/mode.schema.json"),
  // Both loaders read the shared behaviours library for every expansion (T-DATA-012).
  join(root, BEHAVIOURS_PATH),
  join(root, BEHAVIOUR_SCHEMA_PATH),
];
if (speedrunnersLoaderFiles.every((path) => existsSync(path))) {
  validationManifestEntries.push(buildValidationManifestEntry("speedrunners", speedrunnersLoaderFiles));
}

validationManifestEntries.push(buildValidationManifestEntry("shadowraiders", [
  join(root,"spec/data/shadowraiders/threats.json"),join(root,"spec/data/shadowraiders/missions.json"),join(root,"spec/data/shadowraiders/control-cards.json"),join(root,"spec/data/shadowraiders/modes.json"),
  join(root,"spec/schema/threat.schema.json"),join(root,"spec/schema/mission-card.schema.json"),join(root,"spec/schema/control-card.schema.json"),join(root,"spec/schema/mode.schema.json"),
  join(root,BEHAVIOURS_PATH),join(root,BEHAVIOUR_SCHEMA_PATH)
]));
// Every promotion target declared by an ingest recipe is held to its declared schema once the file exists, and
// must be wired into the validation manifest (and therefore the loaders) so imported records are never dead data.
const manifestPaths = new Set(validationManifestEntries.flatMap((entry) => entry.files.map((file) => file.path)));
const recipeTargets = new Map(loadRecipes(root).flatMap((recipe) => recipe.profiles.flatMap((profile) => profile.target ? [[profile.target.path, profile.target] as const] : [])));
for (const target of [...recipeTargets.values()].sort((a, b) => a.path.localeCompare(b.path))) {
  if (!existsSync(join(root, target.path))) continue;
  if (!schemaValidated.has(target.path)) validateFileAgainstSchema(join(root, target.path), collectionSchema(target.collection, readJson(join(root, target.schema)) as Schema), target.path);
  if (!manifestPaths.has(target.path)) fail(`recipe target ${target.path} exists but is not in the validation manifest or either loader; wire it into tools/validate-spec.ts, both loaders and DOCS/domain-model.md before importing records (see DOCS/work-queue.md#import-record)`);
}

if (failures.length) {
  for (const message of failures) console.error(`error: ${message}`);
  process.exit(1);
}
writeValidationManifest(validationManifestEntries);
console.log(`spec validation passed: ${productIds.size} products, ${modeIds.size} modes, ${artifactIds.size} local source artifacts, ${knowledgeEntries.size} knowledge entries; wrote ${rel(validationManifestPath)}`);
