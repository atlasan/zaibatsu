#!/usr/bin/env bun
// Promotion gate between review-only vision candidates / editor patches and
// canonical spec/data. Three commands:
//
//   bun tools/promote.ts check [artifactId...]      validate vision candidate documents against their schema
//   bun tools/promote.ts drift [--game g] [--json] [--strict]
//                                                   compare canonical records with their vision candidates
//   bun tools/promote.ts apply <patch.json> [--dry-run]
//                                                   apply a reviewed block-editor patch to its recipe target
//
// Drift is a report: candidates are evidence, never authority. --strict fails
// only for non-provisional records. Apply fails closed on a stale base hash, a
// target no recipe declares, a target its content pack does not declare
// (T-DATA-039), a schema violation, a duplicate id or a leftover
// tools/scaffold.ts placeholder. See
// DOCS/artifacts/ingestion.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  artifactOfAsset, declaredTarget, loadCatalog, loadRecipes, loadVisionCandidates, profileForArtifact, readPack, repoRoot, targetsForPath,
  type IngestProfile, type VisionTile,
} from "./ingest-lib.ts";
import { packProvenancePath } from "./pack-lib.ts";
import { isObject, schemaErrors, type Json, type Schema } from "./schema-lib.ts";

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const writeJson = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const sha256 = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

export interface Finding { field: string; expected: unknown; detected: unknown }

function flagMismatches(expected: unknown, detected: unknown): number[] | null {
  if (!Array.isArray(expected) || !Array.isArray(detected) || expected.length !== detected.length) return null;
  return expected.flatMap((value, index) => Boolean(value) === Boolean(detected[index]) ? [] : [index]);
}

/** Differences between a canonical block record and its block vision tile. */
export function blockDrift(record: Json, tile: VisionTile): Finding[] {
  const findings: Finding[] = [];
  for (const [field, detectedField] of [["edges", "edges"], ["bonusCorners", "bonusCorners"]] as const) {
    const mismatched = flagMismatches(record[field], tile[detectedField]);
    if (mismatched === null || mismatched.length) findings.push({ field, expected: record[field], detected: tile[detectedField] });
  }
  const spaces = Array.isArray(record.spaces) ? record.spaces as Json[] : [];
  const expectedZones = new Set(spaces.flatMap((space) => Array.isArray(space.zoneIds) ? space.zoneIds as string[] : []));
  const detectedSpaces = Array.isArray(tile.spaces) ? tile.spaces as Json[] : [];
  const detectedZones = new Set(detectedSpaces.flatMap((space) => Array.isArray(space.suggestedZoneIds) ? space.suggestedZoneIds as string[] : []));
  const missing = [...expectedZones].filter((zone) => !detectedZones.has(zone)).sort();
  const extra = [...detectedZones].filter((zone) => !expectedZones.has(zone)).sort();
  if (missing.length || extra.length) findings.push({ field: "zones", expected: [...expectedZones].sort(), detected: [...detectedZones].sort() });
  return findings;
}

/** Differences between a canonical action-card record and its card vision tile. OCR-dependent fields are skipped when OCR produced no text. */
export function cardDrift(record: Json, tile: VisionTile): Finding[] {
  const findings: Finding[] = [];
  const text = String(tile.printedTextCandidate ?? "").toLowerCase();
  const proposals = isObject(tile.proposals) ? tile.proposals : {};
  if (!text.trim()) return findings;
  const words = String(record.name ?? "").split(/\s+/).filter((word) => word.length > 3);
  if (words.length && !words.some((word) => text.includes(word.toLowerCase()))) findings.push({ field: "name", expected: record.name, detected: proposals.titleCandidate ?? proposals.nameCandidate ?? "" });
  const expectedActivates = Array.isArray(record.activates) ? record.activates as string[] : [];
  const detectedActivates = new Set(Array.isArray(proposals.activates) ? proposals.activates as string[] : []);
  if (expectedActivates.some((ability) => !detectedActivates.has(ability))) findings.push({ field: "activates", expected: expectedActivates, detected: [...detectedActivates] });
  return findings;
}

const DRIFT: Record<string, (record: Json, tile: VisionTile) => Finding[]> = { block: blockDrift, "action-card": cardDrift };

export interface RecordDrift { id: string; provisional: boolean; assetId: string; findings: Finding[] }
export interface ArtifactDrift {
  artifactId: string; game: string; analyzer: string; candidates: string | null; errors: string[];
  records: RecordDrift[];
  /** Candidate tiles no canonical record references yet: the remaining import work. */
  unclaimed: string[];
  /** Asset refs of canonical records with no candidate tile. */
  missing: string[];
}

/** Compare every recipe target's canonical records with the vision candidates of the same artifacts. */
export function driftReport(root = repoRoot, games?: string[]): ArtifactDrift[] {
  const recipes = loadRecipes(root);
  const catalog = loadCatalog(root);
  const report: ArtifactDrift[] = [];
  for (const item of catalog) {
    if (games && !games.includes(item.game)) continue;
    let profile: IngestProfile;
    try { profile = profileForArtifact(item.id, root, recipes, catalog).profile; } catch { continue; }
    if (!profile.analyzer || !profile.target) continue;
    const loaded = loadVisionCandidates(item.id, root);
    const targetPath = join(root, profile.target.path);
    const records = existsSync(targetPath) ? (readJson<Json>(targetPath)[profile.target.collection] as Json[] | undefined) ?? [] : [];
    const refs = records.flatMap((record) => (Array.isArray(record.assetRefs) ? record.assetRefs as string[] : [])
      .filter((assetId) => artifactOfAsset(assetId) === item.id).map((assetId) => ({ record, assetId })));
    const entry: ArtifactDrift = { artifactId: item.id, game: item.game, analyzer: profile.analyzer, candidates: loaded?.path ?? null, errors: loaded?.errors ?? [], records: [], unclaimed: [], missing: [] };
    if (loaded?.doc) {
      if (loaded.doc.kind !== profile.analyzer) entry.errors.push(`candidate kind ${loaded.doc.kind} does not match recipe analyzer ${profile.analyzer}`);
      const tiles = new Map(loaded.doc.tiles.map((tile) => [tile.asset, tile]));
      const claimed = new Set(refs.map((ref) => ref.assetId));
      for (const { record, assetId } of refs) {
        const tile = tiles.get(assetId);
        if (!tile) { entry.missing.push(assetId); continue; }
        entry.records.push({ id: String(record.id), provisional: record.provisional === true, assetId, findings: DRIFT[profile.analyzer]!(record, tile) });
      }
      entry.unclaimed = [...tiles.keys()].filter((assetId) => !claimed.has(assetId)).sort();
    }
    if (loaded || refs.length) report.push(entry);
  }
  return report;
}

export function strictDriftFailures(report: ArtifactDrift[]): string[] {
  return report.flatMap((artifact) => [
    ...artifact.errors.map((error) => `${artifact.artifactId}: ${error}`),
    ...artifact.records.filter((record) => !record.provisional && record.findings.length)
      .map((record) => `${artifact.artifactId}: verified ${record.id} (${record.assetId}) drifts on ${record.findings.map((finding) => finding.field).join(", ")}`),
  ]);
}

export interface PatchOperation { op: string; path: string; value: Json; sourceAssetId: string; provenance?: { primaryArtifactId: string; page: number; locator: string; notes?: string }; knowledge?: unknown }
export interface EditorPatch { format: string; resourceType: string; targetPath: string; baseDataSha256: string | null; targetAbsent?: boolean; operations: PatchOperation[] }
/** `provenancePath` is null when the owning pack keeps no provenance (a homebrew pack without spec/provenance/<pack>.json). */
export interface ApplyResult { targetPath: string; added: string[]; provenancePath: string | null; provenanceAdded: string[]; knowledgeHintsSkipped: number; created: boolean; notes: string[] }

export const PATCH_FORMATS: Record<string, string> = { "zaibatsu-editor-patch/v4": "block", "zaibatsu-editor-patch/v2": "action-card" };

/** Marks a value tools/scaffold.ts left for a reviewer to fill in; apply rejects any record still carrying one. */
export const SCAFFOLD_PLACEHOLDER = "TODO(scaffold)";

/** JSON paths of string values that still start with the scaffold placeholder. */
export function placeholderPaths(value: unknown, path = "$"): string[] {
  if (typeof value === "string") return value.startsWith(SCAFFOLD_PLACEHOLDER) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => placeholderPaths(item, `${path}[${index}]`));
  return isObject(value) ? Object.entries(value).flatMap(([key, item]) => placeholderPaths(item, `${path}.${key}`)) : [];
}

/** Validate and apply an editor patch. Throws with every problem found; writes nothing unless all checks pass and dryRun is false. */
export function applyPatch(patch: EditorPatch, options: { root?: string; dryRun?: boolean } = {}): ApplyResult {
  const root = options.root ?? repoRoot;
  const problems: string[] = [];
  const kind = PATCH_FORMATS[patch.format];
  if (!kind) throw new Error(`unsupported patch format ${String(patch.format)}; expected one of ${Object.keys(PATCH_FORMATS).join(", ")}`);
  if (patch.resourceType !== kind) throw new Error(`${patch.format} patches carry ${kind} records, not ${patch.resourceType}`);
  const targets = targetsForPath(patch.targetPath, loadRecipes(root)).filter(({ profile }) => profile.kind === kind);
  if (!targets.length) throw new Error(`${patch.targetPath} is not a ${kind} promotion target declared in spec/ingest/*.recipe.json`);
  const { game, profile } = targets[0]!;
  const { collection } = profile.target;
  // Fail closed: only a file the owning content pack declares is validated, hashed and loaded (ADR-0028).
  const declared = declaredTarget(root, game, collection);
  if (!declared) throw new Error(`pack ${game} does not declare its ${collection} file, so records promoted into ${patch.targetPath} would be dead data; declare it first: bun tools/scaffold.ts pack-file ${game} ${collection}`);
  if (declared.path !== patch.targetPath || declared.schema !== profile.target.schema) throw new Error(`${patch.targetPath} (${profile.target.schema}) is not the ${collection} file pack ${game} declares, ${declared.path} (${declared.schema}); make the recipe target and spec/data/${game}/pack.json agree`);
  const pack = readPack(root, game)!;
  const targetFile = join(root, patch.targetPath);
  const exists = existsSync(targetFile);
  const base = exists ? sha256(readFileSync(targetFile)) : null;
  const expectedBase = patch.baseDataSha256 || null;
  if (base !== expectedBase) problems.push(exists
    ? `${patch.targetPath} changed since the patch was exported (base ${expectedBase ?? "absent"}, now ${base}); re-export from the editor`
    : `${patch.targetPath} does not exist but the patch expects base ${expectedBase}`);
  const data: Json = exists ? readJson<Json>(targetFile) : { $comment: `Promoted ${kind} records for ${game}. See DOCS/artifacts/ingestion.md.`, [collection]: [] };
  const records = Array.isArray(data[collection]) ? data[collection] as Json[] : [];
  const ids = new Set(records.map((record) => String(record.id)));
  const itemSchema = readJson<Schema>(join(root, profile.target.schema));
  const assetIds = new Set(readJson<{ assets: Array<{ assetId: string }> }>(join(root, "spec/assets/manifest.json")).assets.map((asset) => asset.assetId));
  const provenanceRel = packProvenancePath(root, pack);
  const provenancePath = provenanceRel === null ? null : join(root, provenanceRel);
  const notes = provenanceRel === null && (patch.operations ?? []).some((op) => op.provenance) ? [`pack ${game} is ${pack.kind} without spec/provenance/${game}.json; provenance is not recorded`] : [];
  const provenance = provenancePath !== null && existsSync(provenancePath) ? readJson<Json>(provenancePath) : null;
  const provenanceRecords = provenance && isObject(provenance.records) ? provenance.records : null;
  const added: string[] = [];
  const provenanceAdded: string[] = [];
  let knowledgeHintsSkipped = 0;
  if (!Array.isArray(patch.operations) || !patch.operations.length) problems.push("patch has no operations");
  for (const [index, op] of (patch.operations ?? []).entries()) {
    const label = `operation ${index}`;
    if (op.op !== "add" || op.path !== `/${collection}/-`) { problems.push(`${label}: only "add" to /${collection}/- is supported`); continue; }
    const id = String(op.value?.id);
    for (const message of schemaErrors(op.value, itemSchema)) problems.push(`${label} (${id}): ${message}`);
    for (const placeholder of placeholderPaths(op.value)) problems.push(`${label} (${id}): ${placeholder} still holds a ${SCAFFOLD_PLACEHOLDER} placeholder`);
    if (ids.has(id)) problems.push(`${label}: ${collection} already contains id ${id}`);
    ids.add(id);
    if (!assetIds.has(op.sourceAssetId)) problems.push(`${label}: source asset ${op.sourceAssetId} is not in spec/assets/manifest.json`);
    const refs = Array.isArray(op.value?.assetRefs) ? op.value.assetRefs as string[] : [];
    if (!refs.includes(op.sourceAssetId)) problems.push(`${label}: ${id}.assetRefs must include its source asset ${op.sourceAssetId}`);
    if (op.value?.expansion !== undefined && op.value.expansion !== game) problems.push(`${label}: ${id} expansion ${String(op.value.expansion)} does not match the owning pack ${game}`);
    if (op.knowledge) knowledgeHintsSkipped += 1;
    records.push(op.value);
    added.push(id);
    if (op.provenance && provenanceRel !== null) {
      const key = `${kind}/${id}`;
      if (!provenanceRecords) problems.push(`${label}: ${provenanceRel} with a records map is required to record provenance`);
      else if (key in provenanceRecords) problems.push(`${label}: provenance ${key} already exists`);
      else {
        const { primaryArtifactId, page, locator, notes } = op.provenance;
        provenanceRecords[key] = { sources: [{ artifactId: primaryArtifactId, locator: `p.${page}, ${locator}` }], ...(notes ? { note: notes } : {}) };
        provenanceAdded.push(key);
      }
    }
  }
  if (problems.length) throw new Error(`patch rejected:\n  ${problems.join("\n  ")}`);
  data[collection] = records;
  if (!options.dryRun) {
    writeJson(targetFile, data);
    if (provenanceAdded.length && provenance && provenancePath !== null) writeJson(provenancePath, provenance);
  }
  return { targetPath: patch.targetPath, added, provenancePath: provenanceRel, provenanceAdded, knowledgeHintsSkipped, created: !exists, notes };
}

function printDrift(report: ArtifactDrift[]): void {
  if (!report.length) { console.log("drift: no vision candidates and no promoted records to compare (run hexvision generate first)"); return; }
  for (const artifact of report) {
    const status = artifact.candidates ? `${artifact.records.length} compared, ${artifact.unclaimed.length} unclaimed` : "no candidates (run hexvision generate)";
    console.log(`${artifact.artifactId} [${artifact.analyzer}]: ${status}`);
    for (const error of artifact.errors) console.log(`  error: ${error}`);
    for (const record of artifact.records.filter((item) => item.findings.length)) {
      console.log(`  ${record.provisional ? "provisional" : "VERIFIED"} ${record.id} (${record.assetId})`);
      for (const finding of record.findings) console.log(`    ${finding.field}: record=${JSON.stringify(finding.expected)} vision=${JSON.stringify(finding.detected)}`);
    }
    if (artifact.missing.length) console.log(`  referenced without candidates: ${artifact.missing.join(", ")}`);
    if (artifact.unclaimed.length) console.log(`  unclaimed: ${artifact.unclaimed.join(", ")}`);
  }
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const flag = (name: string) => rest.includes(name);
  const positional = rest.filter((arg, index) => !arg.startsWith("--") && rest[index - 1] !== "--game");
  if (command === "check") {
    const ids = positional.length ? positional : loadCatalog().filter((item) => { try { return Boolean(profileForArtifact(item.id).profile.analyzer); } catch { return false; } }).map((item) => item.id);
    let failures = 0, checked = 0;
    for (const id of ids) {
      const loaded = loadVisionCandidates(id);
      if (!loaded) { if (positional.length) { console.error(`${id}: no vision candidates (run hexvision generate)`); failures += 1; } continue; }
      checked += 1;
      for (const error of loaded.errors) console.error(`${id}: ${error}`);
      failures += loaded.errors.length ? 1 : 0;
      if (!loaded.errors.length) console.log(`${id}: ${loaded.doc!.tiles.length} ${loaded.doc!.kind} candidates conform to spec/schema/vision-candidate.schema.json`);
    }
    if (!checked && !positional.length) console.log("check: no vision candidate documents found");
    return failures ? 1 : 0;
  }
  if (command === "drift") {
    const gameIndex = rest.indexOf("--game");
    const report = driftReport(repoRoot, gameIndex >= 0 && rest[gameIndex + 1] ? [rest[gameIndex + 1]!] : undefined);
    if (flag("--json")) console.log(JSON.stringify(report, null, 2)); else printDrift(report);
    if (flag("--strict")) {
      const failures = strictDriftFailures(report);
      for (const failure of failures) console.error(`strict: ${failure}`);
      return failures.length ? 1 : 0;
    }
    return 0;
  }
  if (command === "apply" && positional[0]) {
    const result = applyPatch(readJson<EditorPatch>(positional[0]), { dryRun: flag("--dry-run") });
    const verb = flag("--dry-run") ? "would add" : "added";
    console.log(`${verb} ${result.added.length} record(s) to ${result.targetPath}${result.created ? " (new file)" : ""}: ${result.added.join(", ")}`);
    if (result.provenanceAdded.length) console.log(`${verb} provenance ${result.provenanceAdded.join(", ")} to ${result.provenancePath}`);
    for (const note of result.notes) console.log(`note: ${note}`);
    if (result.knowledgeHintsSkipped) console.log(`note: ${result.knowledgeHintsSkipped} knowledge hint(s) are not applied automatically; update spec/knowledge by hand`);
    if (!flag("--dry-run")) console.log("next: bun tools/validate-spec.ts && bun test && (cd impl/go && go test ./...)");
    return 0;
  }
  console.error("usage: bun tools/promote.ts check [artifactId...] | drift [--game g] [--json] [--strict] | apply <patch.json> [--dry-run]");
  return 2;
}

if (import.meta.main) {
  try { process.exit(main(process.argv.slice(2))); }
  catch (error) { console.error(`error: ${(error as Error).message}`); process.exit(1); }
}
