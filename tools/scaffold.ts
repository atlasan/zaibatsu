#!/usr/bin/env bun
// Scaffolds for work-queue items. Every scaffold refuses to overwrite and
// prints a next-steps checklist. See DOCS/work-queue.md.
//
//   bun tools/scaffold.ts record <import-record queue id> [--force]
//       tmp/patches/<assetId>.patch.json: an editor patch whose placeholders
//       `bun tools/promote.ts apply <patch> --dry-run` lists until filled in
//   bun tools/scaffold.ts golden <slug> [--rule <RULE-ID>]
//       skipped Go and TypeScript per-scenario golden test stubs
//   bun tools/scaffold.ts op <op-id> [--force]
//       a planned spec/engine/ops.json op: stub handler and test per mirror,
//       ops-index.ts lines, and the catalog entry flipped to implemented
//   bun tools/scaffold.ts pack <id> --kind <kind> [--depends a,b] [--name "…"] [--rules-prefix XX]
//       a new content pack (ADR-0028): spec/data/<id>/pack.json and README.md,
//       the game:<id> taxonomy tag, provenance for official kinds and, with a
//       rules prefix, the rules landing page and its registry entry
//   bun tools/scaffold.ts pack-file <pack> <collection>
//       an empty data file for a pack collection (or an existing undeclared one,
//       adopted as is), its pack.json declaration and its provenance file entry,
//       both inserted as text (resolves a pack-file:<pack>/<collection> item)
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { decodePack, PACK_COLLECTIONS, type PackCollection, type PackKind } from "../impl/ts/src/data/packs.ts";
import { DOCUMENT_ROLES, loadCatalog, loadRecipes, repoRoot, targetsForPath, type IngestTarget } from "./ingest-lib.ts";
import { COLLECTION_KIND, COLLECTION_SCHEMA, DEFAULT_FILE, packByRulePrefix, packProvenancePath, readPackRegistry } from "./pack-lib.ts";
import { PATCH_FORMATS, SCAFFOLD_PLACEHOLDER, type EditorPatch } from "./promote.ts";
import { isObject, type Json, type Schema } from "./schema-lib.ts";
import { OPS_PATH, ProducerContext, loadItems, packFileId, pascal, suggestIds, type CoverageEntry, type QueueItem } from "./task-lib.ts";

export class ScaffoldError extends Error {
  constructor(message: string, readonly code = 1) { super(message); }
}
export interface ScaffoldResult { written: string[]; next: string[]; notes: string[] }
export interface ScaffoldOptions { root: string; force: boolean; rule?: string; kind?: string; depends?: string[]; name?: string; rulesPrefix?: string }

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const writeNew = (root: string, path: string, text: string, force?: boolean): void => {
  const full = join(root, path);
  if (existsSync(full) && !force) throw new ScaffoldError(`${path} already exists; refusing to overwrite${force === false ? " (pass --force to replace it)" : ""}`);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};
export const slugify = (value: string): string => value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function placeholderHint(field: string, schema: unknown): string {
  if (!isObject(schema)) return `${SCAFFOLD_PLACEHOLDER}: ${field}`;
  const shape = Array.isArray(schema.enum) ? `one of ${schema.enum.map((value) => JSON.stringify(value)).join(" | ")}`
    : typeof schema.$ref === "string" ? schema.$ref.split("/").at(-1)
    : schema.type === "array" ? `array${typeof schema.minItems === "number" ? ` of ${schema.minItems}${schema.maxItems !== schema.minItems ? "+" : ""}` : ""}`
    : String(schema.type ?? "value");
  return `${SCAFFOLD_PLACEHOLDER}: ${field} (${shape})`;
}

/** Fields a new record of this kind must carry: schema-required plus those every existing record of the kind carries. */
export function expectedFields(root: string, kind: string, schema: Schema): string[] {
  const properties = isObject(schema.properties) ? Object.keys(schema.properties) : [];
  const required = new Set(Array.isArray(schema.required) ? schema.required as string[] : []);
  const targets = new Map<string, IngestTarget>();
  for (const recipe of loadRecipes(root)) for (const profile of recipe.profiles) if (profile.kind === kind && profile.target) targets.set(profile.target.path, profile.target);
  const records = [...targets.values()].flatMap((target) => {
    const path = join(root, target.path);
    const data = existsSync(path) ? readJson<Json>(path)[target.collection] : [];
    return Array.isArray(data) ? data.filter(isObject) : [];
  });
  return properties.filter((field) => required.has(field) || (records.length > 0 && records.every((record) => field in record)));
}

/** Build (and write) the editor patch skeleton for an import-record item. */
export function scaffoldRecord(id: string, options: ScaffoldOptions): ScaffoldResult {
  const { root } = options;
  const items = loadItems(root);
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new ScaffoldError(`unknown work-queue id ${id}; closest: ${suggestIds(id, items.filter((entry) => entry.type === "import-record").map((entry) => entry.id)).join(", ")}`, 2);
  if (item.type !== "import-record") throw new ScaffoldError(`${id} has type ${item.type}; "scaffold record" only handles import-record items`);
  if (item.status === "blocked") throw new ScaffoldError(`${id} is blocked by ${item.blockedBy.join(", ")}; resolve the blocker first (see ${item.guide})`);
  const target = targetsForPath(item.lane, loadRecipes(root)).find((entry) => entry.game === item.game);
  if (!target) throw new ScaffoldError(`${id}: lane ${item.lane} is not a promotion target declared for ${item.game}; regenerate the queue`);
  const { kind, target: { collection, schema: schemaPath } } = target.profile;
  const format = Object.entries(PATCH_FORMATS).find(([, resource]) => resource === kind)?.[0];
  if (!format) throw new ScaffoldError(`${id}: no editor patch format carries ${kind} records`);
  const assetId = item.refs.asset!;
  const artifactId = item.refs.artifact!;
  const coverage = readJson<{ entries: CoverageEntry[] }>(join(root, "spec/knowledge/coverage.json")).entries.find((entry) => entry.id === item.refs.coverage);
  const title = coverage?.title ?? assetId;
  const schema = readJson<Schema>(join(root, schemaPath));
  const properties = isObject(schema.properties) ? schema.properties : {};
  const filled: Json = { id: slugify(title) || slugify(assetId), name: title, ...("expansion" in properties ? { expansion: item.game } : {}) };
  const placeholders = expectedFields(root, kind, schema).filter((field) => !(field in filled) && field !== "assetRefs" && field !== "provisional");
  const value: Json = { ...filled, ...Object.fromEntries(placeholders.map((field) => [field, placeholderHint(field, properties[field])])), assetRefs: [assetId], provisional: true };
  const targetFile = join(root, item.lane);
  const exists = existsSync(targetFile);
  const page = Number(/-p(\d+)-/.exec(assetId)?.[1] ?? 1);
  const patch: EditorPatch = {
    format, resourceType: kind, targetPath: item.lane, baseDataSha256: exists ? createHash("sha256").update(readFileSync(targetFile)).digest("hex") : "",
    ...(exists ? {} : { targetAbsent: true }),
    operations: [{ op: "add", path: `/${collection}/-`, value, sourceAssetId: assetId, provenance: { primaryArtifactId: artifactId, page, locator: `cut ${kind.replaceAll("-", " ")} ${assetId.split("-").at(-1)}` } }],
  };
  const patchPath = `tmp/patches/${assetId}.patch.json`;
  writeNew(root, patchPath, `${JSON.stringify(patch, null, 2)}\n`, options.force);
  const records = exists ? readJson<Json>(targetFile)[collection] : [];
  const notes = Array.isArray(records) && records.some((record) => isObject(record) && record.id === value.id) ? [`id ${String(value.id)} already exists in ${item.lane}; choose a distinct id`] : [];
  return {
    written: [patchPath], notes: [`placeholders: ${placeholders.length ? placeholders.join(", ") : "(none; review the optional fields in " + schemaPath + ")"}`, ...notes],
    next: [
      `Read the source: ${item.sources.map((source) => `${source.artifactId} (${source.locator})`).join("; ")} and the transcription under DOCS/rules/transcripts/.`,
      `Replace every "${SCAFFOLD_PLACEHOLDER}" value in ${patchPath} and add any optional fields the printed component needs (schema: ${schemaPath}).`,
      `bun tools/promote.ts apply ${patchPath} --dry-run   (repeat until it reports no problems)`,
      `bun tools/promote.ts apply ${patchPath}`,
      "bun tools/validate-spec.ts && bun tools/build-knowledge.ts",
      `Add "${kind}/${String(value.id)}" to the records of ${item.refs.coverage ?? `asset/${assetId}`} in spec/knowledge/implementation.json (create the claim with runtime "planned" if none exists), then bun tools/rules-coverage.ts.`,
      "Update DOCS/rulebook-compatibility-matrix.md and tasks/BACKLOG.md if the import changes their coverage counts or a tracked item.",
      "bun tools/work-queue.ts",
      `bun tools/check-task.ts ${id}`,
    ],
  };
}

const camel = pascal;

export function goGoldenStub(slug: string, rule?: string): string {
  const name = `Test${camel(slug)}SharedGoldenEvidence`;
  return `package engine

import (
	"encoding/json"
	"reflect"
	"testing"
)

// ${name} mirrors impl/ts/test/${slug}.test.ts${rule ? ` for ${rule}` : ""}.
// TODO(scaffold): fill the TypeScript mirror first and write golden/${slug}.json
// from it; then build the same scenario here (see cleaner_b_test.go), record the
// same evidence object and delete the Skip.
func ${name}(t *testing.T) {
	t.Skip("TODO(scaffold): ${slug} golden scenario is not implemented yet")
	value := map[string]any{} // TODO(scaffold): initial/finished snapshots, options, views and events
	raw, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var got, want any
	_ = json.Unmarshal(raw, &got)
	_ = json.Unmarshal([]byte(readGolden(t, "${slug}.json")), &want)
	if !reflect.DeepEqual(got, want) {
		t.Fatal("${slug} shared evidence mismatch")
	}
}
`;
}

export function tsGoldenStub(slug: string, rule?: string): string {
  return `import {test,expect} from "bun:test";
import {readFileSync, writeFileSync} from "node:fs";

// Mirrors impl/go/internal/engine/${slug.replaceAll("-", "_")}_test.go${rule ? ` for ${rule}` : ""}.
// TODO(scaffold): build the scenario fixture (see cleaner-b.test.ts) and return
// the shared evidence object, replace test.skip with test (a skipped test never
// writes), then write golden/${slug}.json with
// UPDATE_GOLDEN=1 bun test impl/ts/test/${slug}.test.ts
function evidence():unknown{return {};} // TODO(scaffold): initial/finished snapshots, options, views and events
function golden(value:unknown){const url=new URL("../../../golden/${slug}.json",import.meta.url);if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));}

test.skip("${camel(slug)}: shared golden evidence (TODO scaffold)",()=>{
 golden(evidence());
});
`;
}

/** Go file-name build constraints (`*_GOOS_test.go`, `*_GOARCH_test.go`): a stem ending in one is compiled only for that target. */
export const GO_BUILD_SUFFIXES = new Set([
  "aix", "android", "darwin", "dragonfly", "freebsd", "hurd", "illumos", "ios", "js", "linux", "nacl", "netbsd", "openbsd", "plan9", "solaris", "wasip1", "windows", "zos",
  "386", "amd64", "amd64p32", "arm", "armbe", "arm64", "arm64be", "loong64", "mips", "mipsle", "mips64", "mips64le", "mips64p32", "mips64p32le",
  "ppc", "ppc64", "ppc64le", "riscv", "riscv64", "s390", "s390x", "sparc", "sparc64", "wasm",
]);

/** Write skipped Go/TypeScript golden test stubs for a scenario slug. */
export function scaffoldGolden(slug: string, options: ScaffoldOptions): ScaffoldResult {
  const { root, rule } = options;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new ScaffoldError(`golden slug ${slug} must be kebab-case ([a-z0-9-])`, 2);
  const last = slug.split("-").at(-1)!;
  if (slug.includes("-") && GO_BUILD_SUFFIXES.has(last)) {
    throw new ScaffoldError(`golden slug ${slug} ends in the Go build constraint "${last}", so ${slug.replaceAll("-", "_")}_test.go would only compile for that target; end the slug in another word (for example ${slug}-scenario)`, 2);
  }
  if (rule && !new ProducerContext(root).rules().has(rule)) throw new ScaffoldError(`unknown rule ${rule}; it must be a "## ${rule} — ..." entry in a registered rule module`, 2);
  const goPath = `impl/go/internal/engine/${slug.replaceAll("-", "_")}_test.go`;
  const tsPath = `impl/ts/test/${slug}.test.ts`;
  for (const path of [goPath, tsPath]) if (existsSync(join(root, path))) throw new ScaffoldError(`${path} already exists; refusing to overwrite`);
  const engineDir = join(root, "impl/go/internal/engine");
  const testName = `Test${camel(slug)}SharedGoldenEvidence`;
  const clash = existsSync(engineDir) ? readdirSync(engineDir).filter((name) => name.endsWith(".go")).find((name) => readFileSync(join(engineDir, name), "utf8").includes(`func ${testName}(`)) : undefined;
  if (clash) throw new ScaffoldError(`${testName} is already declared in impl/go/internal/engine/${clash}`);
  writeNew(root, goPath, goGoldenStub(slug, rule));
  writeNew(root, tsPath, tsGoldenStub(slug, rule));
  return {
    written: [goPath, tsPath],
    notes: existsSync(join(root, "golden", `${slug}.json`)) ? [`golden/${slug}.json already exists; the stubs will compare against it`] : [],
    next: [
      `Build the scenario in ${tsPath} (fixture/accept/reject helpers as in impl/ts/test/cleaner-b.test.ts) and return the evidence object.`,
      `Replace test.skip with test in ${tsPath} (a skipped test never writes the golden).`,
      `UPDATE_GOLDEN=1 bun test ${tsPath}   (writes golden/${slug}.json)`,
      `Mirror the same evidence in ${goPath} and remove t.Skip.`,
      "bun test && (cd impl/go && go test ./...) && (cd impl/ts && bun run typecheck)",
      `Cite both tests in spec/knowledge/implementation.json${rule ? ` for rule/${rule}` : ""}, then bun tools/rules-coverage.ts`,
      "Update DOCS/parity.md, the rule module and tasks/BACKLOG.md; bun tools/work-queue.ts",
    ],
  };
}

interface Evidence { path: string; contains?: string }
function mergeEvidence(prior: Evidence[] | undefined, added: Evidence): Evidence[] {
  const list = prior ?? [];
  return list.some((item) => item.path === added.path && item.contains === added.contains) ? list : [...list, added];
}

/** The spec/engine/ops.json fields the op scaffold reads and rewrites; every other field is preserved. */
interface ScaffoldCatalog {
  surfaces: Array<{ id: string; dispatch: string }>;
  ops: Array<Json & { id: string; status: string; summary: string; suspends?: string; port?: { surface: string } }>;
  bindings: Array<Json & { surface: string; kind: string; triggers: string[]; disposition: string; op?: string }>;
}
export const OPS_INDEX_PATH = "impl/ts/src/engine/ops-index.ts";
const OPS_INDEX_MARKERS = { imports: ["// ops:imports:begin", "// ops:imports:end"], list: ["// ops:list:begin", "// ops:list:end"] } as const;
const GO_SURFACES: Record<string, string> = { block: "OpSurfaceBlock", card: "OpSurfaceCard" };
/** Go constants for the catalog `suspends` values (OpDef.Suspends, T-DATA-011). */
const GO_SUSPENSIONS: Record<string, string> = { never: "OpSuspendsNever", "pending-choice": "OpSuspendsPendingChoice", batch: "OpSuspendsBatch" };
/** The catalog params property names other than trigger, sorted: OpDef.Params / OpDef.params (T-DATA-011). */
export function nodeParamNames(entry: Json): string[] {
  const params = isObject(entry.params) && isObject(entry.params.properties) ? entry.params.properties : {};
  return Object.keys(params).filter((name) => name !== "trigger").sort();
}
const lowerCamel = (slug: string): string => { const value = pascal(slug); return value.charAt(0).toLowerCase() + value.slice(1); };

/** The Go file registering op `id`; it registers the catalog bindings and a stub resolver that always fails. */
export function goOpStub(id: string, summary: string, bindings: ScaffoldCatalog["bindings"], suspends = "never", params: string[] = [], actorScoped = false): string {
  const lines = bindings.map((binding) => `\t\t\t{Surface: ${GO_SURFACES[binding.surface] ?? `OpSurface(${JSON.stringify(binding.surface)})`}, Kind: ${JSON.stringify(binding.kind)}, Triggers: []string{${binding.triggers.map((trigger) => JSON.stringify(trigger)).join(", ")}}},`);
  // gofmt aligns the single-line fields to the longest key in the run, ActorScoped when present (T-DATA-013).
  const fields: Array<[string, string]> = [["ID", JSON.stringify(id)], ["Status", "OpImplemented"], ["Class", "OpPrimitive"],
    ["Suspends", GO_SUSPENSIONS[suspends] ?? `OpSuspension(${JSON.stringify(suspends)})`], ["Params", `[]string{${params.map((name) => JSON.stringify(name)).join(", ")}}`],
    ...(actorScoped ? [["ActorScoped", "true"] as [string, string]] : [])];
  const width = Math.max(...fields.map(([key]) => key.length)) + 2;
  const head = fields.map(([key, value]) => `\t\t${`${key}:`.padEnd(width)}${value},`).join("\n");
  return `package engine

import "fmt"

// op ${id}: ${summary}
// Catalog: spec/engine/ops.json (${id}). Mirror: impl/ts/src/engine/op-${id}.ts.
// ${SCAFFOLD_PLACEHOLDER}: implement Resolve (and Eligible/Demand when the catalog sets eligibility.search/demand).
func init() {
\tregisterOp(OpDef{
${head}
\t\tBindings: []OpBinding{
${lines.join("\n")}
\t\t},
\t\tResolve: func(ctx *OpContext, e OpEffect) (*EffectResolution, error) {
\t\t\treturn nil, fmt.Errorf("op %s is not implemented", ${JSON.stringify(id)})
\t\t},
\t})
}
`;
}

/** The Go test for op `id`: its catalog vectors and its shared golden evidence. */
export function goOpTestStub(id: string): string {
  const name = pascal(id);
  return `package engine

import (
\t"encoding/json"
\t"reflect"
\t"testing"
)

// TestOp${name}CatalogVectors runs this op's spec/engine/ops.json vectors (mirrors impl/ts/test/op-${id}.test.ts).
func TestOp${name}CatalogVectors(t *testing.T) { runOpVectors(t, ${JSON.stringify(id)}) }

// TestOp${name}SharedGolden compares the evidence with golden/op-${id}.json, written by
// UPDATE_GOLDEN=1 bun test impl/ts/test/op-${id}.test.ts.
// ${SCAFFOLD_PLACEHOLDER}: build the scenario (see cleaner_b_test.go) and record the same evidence as the TS mirror.
func TestOp${name}SharedGolden(t *testing.T) {
\tvalue := map[string]any{} // ${SCAFFOLD_PLACEHOLDER}: initial/finished snapshots, resolution, events
\traw, _ := json.Marshal(value)
\tvar got, want any
\t_ = json.Unmarshal(raw, &got)
\tif err := json.Unmarshal([]byte(readGolden(t, "op-${id}.json")), &want); err != nil || !reflect.DeepEqual(got, want) {
\t\tt.Fatal("op ${id} shared evidence mismatch")
\t}
}
`;
}

export function tsOpStub(id: string, summary: string, bindings: ScaffoldCatalog["bindings"], suspends = "never", params: string[] = [], actorScoped = false): string {
  return `import {defineOp} from "./ops-define.ts";
// op ${id}: ${summary} Mirror: impl/go/internal/engine/op_${id.replaceAll("-", "_")}.go
// ${SCAFFOLD_PLACEHOLDER}: implement resolve (and eligible/demand when the catalog sets them).
export const op=defineOp({id:${JSON.stringify(id)},status:"implemented",class:"primitive",suspends:${JSON.stringify(suspends)},params:${JSON.stringify(params)},${actorScoped ? "actorScoped:true," : ""}
  bindings:[${bindings.map((binding) => `{surface:${JSON.stringify(binding.surface)},kind:${JSON.stringify(binding.kind)},triggers:[${binding.triggers.map((trigger) => JSON.stringify(trigger)).join(",")}]}`).join(",")}],
  resolve:()=>{throw new Error(${JSON.stringify(`op ${id} is not implemented`)});}});
`;
}

export function tsOpTestStub(id: string): string {
  return `import {expect,test} from "bun:test";
import {readFileSync,writeFileSync} from "node:fs";
import {runOpVectors} from "./ops-vectors.ts";
// Mirrors impl/go/internal/engine/op_${id.replaceAll("-", "_")}_test.go.
test("op ${id}: catalog vectors",()=>{expect(runOpVectors(${JSON.stringify(id)})).toEqual([]);});
function evidence():unknown{return {};} // ${SCAFFOLD_PLACEHOLDER}: build the scenario (see cleaner-b.test.ts)
test("op ${id}: shared golden evidence",()=>{
  const url=new URL("../../../golden/op-${id}.json",import.meta.url),value=evidence();
  if(process.env.UPDATE_GOLDEN==="1")writeFileSync(url,JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(url,"utf8")));
});
`;
}

/** Insert `line` into the sorted block between two marker lines (no duplicate); throws when a marker is missing. */
function insertBetween(text: string, [begin, end]: readonly [string, string], line: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((entry) => entry.trim() === begin), stop = lines.findIndex((entry) => entry.trim() === end);
  if (start < 0 || stop < start) throw new ScaffoldError(`${OPS_INDEX_PATH} lacks the ${begin} / ${end} marker lines; restore them before scaffolding`);
  const block = lines.slice(start + 1, stop);
  if (!block.includes(line)) block.push(line);
  const key = (entry: string): string => /\bop as (\w+)/.exec(entry)?.[1] ?? entry.trim().replace(/,$/, "");
  block.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return [...lines.slice(0, start + 1), ...block, ...lines.slice(stop)].join("\n");
}

/**
 * Scaffold a planned spec/engine/ops.json op: one stub handler and one test per mirror, the ops-index.ts
 * lines, and the catalog entry flipped to implemented with its bindings dispatching to it. The stubs carry
 * TODO(scaffold), which tools/ops-lib.ts rejects for registered ops, so an unfinished op cannot land.
 */
export function scaffoldOp(id: string, options: ScaffoldOptions): ScaffoldResult {
  const { root, force } = options;
  const missing = `add a planned entry for ${id} to ${OPS_PATH} first (see DOCS/work-queue.md#implement-op)`;
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) throw new ScaffoldError(`op id ${id} must be kebab-case ([a-z0-9-], starting with a letter)`, 2);
  const last = id.split("-").at(-1)!;
  if (GO_BUILD_SUFFIXES.has(last)) throw new ScaffoldError(`op id ${id} ends in the Go build constraint "${last}", so op_${id.replaceAll("-", "_")}.go would only compile for that target; end the id in another word`, 2);
  const catalogPath = join(root, OPS_PATH);
  if (!existsSync(catalogPath)) throw new ScaffoldError(missing, 2);
  const catalog = readJson<ScaffoldCatalog>(catalogPath);
  const entry = catalog.ops.find((op) => op.id === id);
  if (!entry || entry.status !== "planned") throw new ScaffoldError(`${entry ? `op ${id} is ${entry.status}, not planned; ` : ""}${missing}`, 2);
  const bindings = catalog.bindings.filter((binding) => binding.op === id);
  if (!bindings.length) throw new ScaffoldError(`op ${id} has no binding naming it in ${OPS_PATH}; add the (surface, kind) bindings it will dispatch first`, 2);
  for (const surface of [...new Set([...(entry.port ? [entry.port.surface] : []), ...bindings.map((binding) => binding.surface)])]) {
    if (catalog.surfaces.find((candidate) => candidate.id === surface)?.dispatch !== "registry") throw new ScaffoldError(`surface ${surface} has no registry hook yet (surface-hook:${surface})`);
  }
  const snake = id.replaceAll("-", "_");
  const files = {
    goOp: `impl/go/internal/engine/op_${snake}.go`, goTest: `impl/go/internal/engine/op_${snake}_test.go`,
    tsOp: `impl/ts/src/engine/op-${id}.ts`, tsTest: `impl/ts/test/op-${id}.test.ts`,
  };
  for (const path of Object.values(files)) if (existsSync(join(root, path)) && !force) throw new ScaffoldError(`${path} already exists; refusing to overwrite (pass --force to replace it)`);
  const indexPath = join(root, OPS_INDEX_PATH);
  if (!existsSync(indexPath)) throw new ScaffoldError(`${OPS_INDEX_PATH} does not exist`);
  const name = lowerCamel(id);
  let index = readFileSync(indexPath, "utf8");
  index = insertBetween(index, OPS_INDEX_MARKERS.imports, `import {op as ${name}} from "./op-${id}.ts";`);
  index = insertBetween(index, OPS_INDEX_MARKERS.list, `    ${name},`);

  writeNew(root, files.goOp, goOpStub(id, entry.summary, bindings, entry.suspends, nodeParamNames(entry), entry.actorScoped === true), force);
  writeNew(root, files.goTest, goOpTestStub(id), force);
  writeNew(root, files.tsOp, tsOpStub(id, entry.summary, bindings, entry.suspends, nodeParamNames(entry), entry.actorScoped === true), force);
  writeNew(root, files.tsTest, tsOpTestStub(id), force);
  writeFileSync(indexPath, index);
  entry.status = "implemented";
  entry.handlers = { go: files.goOp, ts: files.tsOp };
  // Merge, never replace: a port op's existing test evidence and feature goldens are its byte-identity
  // proof (plan §0.3), so the scaffolded test and golden are appended to them, deduplicated.
  const prior = entry.tests as { go?: Evidence[]; ts?: Evidence[] } | undefined;
  entry.tests = {
    go: mergeEvidence(prior?.go, { path: files.goTest, contains: `TestOp${pascal(id)}CatalogVectors` }),
    ts: mergeEvidence(prior?.ts, { path: files.tsTest, contains: `op ${id}: catalog vectors` }),
  };
  const goldens = Array.isArray(entry.goldens) ? (entry.goldens as string[]) : [];
  entry.goldens = goldens.includes(`golden/op-${id}.json`) ? goldens : [...goldens, `golden/op-${id}.json`];
  for (const binding of bindings) binding.disposition = "op";
  writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);

  const port = entry.port as { legacy?: { go: string[]; ts: string[] } } | undefined;
  return {
    written: [...Object.values(files), OPS_INDEX_PATH, OPS_PATH],
    notes: [
      ...(existsSync(join(root, "golden", `op-${id}.json`)) ? [] : [`golden/op-${id}.json not yet written`]),
      `${OPS_PATH}: ${id} is now implemented and dispatches ${bindings.map((binding) => `${binding.surface}/${binding.kind}`).join(", ")}; validate-spec fails until every ${SCAFFOLD_PLACEHOLDER} is gone`,
    ],
    next: [
      port?.legacy ? `Port: move the legacy hunks in ${[...port.legacy.go, ...port.legacy.ts].join(", ")} verbatim into both resolvers.` : "New op: implement both resolvers from the rule module cited by the catalog entry.",
      `Add params and single-violation vectors to the ${id} entry in ${OPS_PATH}; never use 0, false or "".`,
      "New kind only: add it to the schema enum and the TS BlockEffect/CardEffect unions (and the block editor's BlockEffectKind/CardEffectKind types); the editor's kind lists are read from the catalog.",
      `UPDATE_GOLDEN=1 bun test ${files.tsTest}   (writes golden/op-${id}.json), then mirror the evidence in ${files.goTest}.`,
      `Delete every ${SCAFFOLD_PLACEHOLDER} and the moved legacy hunks.`,
      `bun tools/check-task.ts implement-op:${id}`,
      "Update the parity row, DOCS/domain-model.md and tasks/BACKLOG.md; bun tools/work-queue.ts",
    ],
  };
}

const PACK_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const PACK_KINDS: readonly PackKind[] = ["base", "expansion", "promo", "homebrew", "library"];
const OFFICIAL_KINDS: ReadonlySet<string> = new Set(["base", "expansion", "promo"]);
const TAXONOMY_PATH = "spec/knowledge/taxonomy.json";
const REGISTRY_PATH = "DOCS/registry.json";
const article = (word: string): string => (/^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`);
const titleCase = (id: string): string => id.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
const stringify = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const asciiJson = (text: string): string => text.replace(/[\u007f-￿]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

/**
 * Insert member `key: value` into the top-level object member `parent` of a hand-formatted JSON text, as text, so
 * every other byte is kept (column alignment and `\u` escapes included). The member goes before the first existing
 * member listed in `before`, else last; it is rendered on one line, aligned to the existing columns, when every
 * existing member is one line. Returns null when the layout is not recognised or the edit does not re-parse to
 * `expected` (key order included); callers then fall back to JSON.stringify.
 */
export function insertMember(text: string, parent: string, key: string, value: Json, before: ReadonlySet<string>, expected: unknown): string | null {
  const lines = text.split("\n");
  const open = lines.findIndex((line) => line === `  ${JSON.stringify(parent)}: {` || line === `  ${JSON.stringify(parent)}: {\r`);
  if (open < 0) return null;
  const inner = "    ";
  const close = lines.findIndex((line, index) => index > open && /^  \},?\r?$/.test(line));
  if (close < 0) return null;
  const starts: Array<{ line: number; key: string }> = [];
  for (let index = open + 1; index < close; index += 1) {
    const match = /^ {4}("(?:[^"\\]|\\.)*")\s*:/.exec(lines[index]!);
    if (match) starts.push({ line: index, key: JSON.parse(match[1]!) as string });
    else if (!lines[index]!.startsWith(`${inner} `) && !/^ {4}[}\]]/.test(lines[index]!)) return null;
  }
  if (starts.some((start) => start.key === key)) return null;
  const ends = starts.map((start, index) => (starts[index + 1]?.line ?? close) - 1);
  const singleLine = starts.length > 0 && starts.every((start, index) => ends[index] === start.line) && isObject(value) && Object.values(value).every((field) => typeof field !== "object" || field === null);
  let rendered: string[];
  if (singleLine) {
    const existing = starts.map((start) => lines[start.line]!);
    const column = (token: string): number => {
      const columns = new Set(existing.map((line) => line.indexOf(token)));
      return columns.size === 1 ? [...columns][0]! : -1;
    };
    const pad = (out: string, at: number): string => (out.length < at ? out + " ".repeat(at - out.length) : out);
    let out = pad(`${inner}${JSON.stringify(key)}: `, column("{ "));
    out += "{ ";
    const fields = Object.entries(value as Record<string, Json>);
    fields.forEach(([field, fieldValue], index) => {
      const token = `${JSON.stringify(field)}:`;
      out = pad(out, column(token));
      out += `${token} ${asciiJson(JSON.stringify(fieldValue))}${index < fields.length - 1 ? ", " : ""}`;
    });
    rendered = [`${out} }`];
  } else {
    rendered = asciiJson(JSON.stringify(value, null, 2)).split("\n").map((line, index) => (index === 0 ? `${inner}${JSON.stringify(key)}: ${line}` : `${inner}${line}`));
  }
  const at = starts.findIndex((start) => before.has(start.key));
  const edited = [...lines];
  if (at >= 0) {
    rendered[rendered.length - 1] += ",";
    edited.splice(starts[at]!.line, 0, ...rendered);
  } else {
    if (starts.length) {
      const last = ends.at(-1)!;
      if (!edited[last]!.trimEnd().endsWith(",")) edited[last] = `${edited[last]!.trimEnd()},`;
    }
    edited.splice(close, 0, ...rendered);
  }
  const result = edited.join("\n");
  try { return JSON.stringify(JSON.parse(result)) === JSON.stringify(expected) ? result : null; } catch { return null; }
}

/** `expected` as `text` with `member` inserted by insertMember, else re-serialized (noting the reformat when that
 *  changes more than the new member). */
function withMember(path: string, text: string, parent: string, key: string, value: Json, before: ReadonlySet<string>, expected: unknown, notes: string[]): string {
  const inserted = insertMember(text, parent, key, value, before, expected);
  if (inserted !== null) return inserted;
  if (stringify(JSON.parse(text)) !== text) notes.push(`${path} was re-serialized with JSON.stringify (its layout was not recognised); review the whitespace and escape changes`);
  return stringify(expected);
}

/** Repository paths among `paths` that git ignores (the .gitignore game-directory rules match pack directories on
 *  case-insensitive filesystems). Outside a git checkout nothing is reported. */
export function ignoredPaths(root: string, paths: string[]): string[] {
  const result = spawnSync("git", ["-C", root, "check-ignore", "--no-index", ...paths], { encoding: "utf8" });
  if (result.status !== 0 && result.status !== 1) return [];
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

/**
 * Insert the `game:<id>` tag into spec/knowledge/taxonomy.json as text, after the last `"tag": "game:` line, so the
 * hand-formatted file keeps its layout. Throws (printing the edited snippet) unless re-parsing finds exactly one new
 * tag, `game:<id>`.
 */
export function insertGameTag(text: string, id: string, description: string): string {
  const lines = text.split("\n");
  const last = lines.reduce((found, line, index) => (line.includes('"tag": "game:') ? index : found), -1);
  if (last < 0) throw new ScaffoldError(`${TAXONOMY_PATH} has no "tag": "game:…" line to insert game:${id} after; add the tag by hand`);
  const indent = /^\s*/.exec(lines[last]!)![0];
  const line = `${indent}{ "tag": ${JSON.stringify(`game:${id}`)}, "description": ${JSON.stringify(description)} }${lines[last]!.trimEnd().endsWith(",") ? "," : ""}`;
  const edited = [...lines.slice(0, last + 1), line, ...lines.slice(last + 1)];
  if (!lines[last]!.trimEnd().endsWith(",")) edited[last] = `${lines[last]!.trimEnd()},`;
  const result = edited.join("\n");
  const tags = (value: string): string[] => {
    const parsed = JSON.parse(value) as { tags?: Array<{ tag?: unknown }> };
    return (parsed.tags ?? []).map((tag) => String(tag.tag));
  };
  let added: string[] = [];
  try {
    const before = new Set(tags(text));
    added = tags(result).filter((tag) => !before.has(tag));
  } catch (error) { added = [`(re-parse failed: ${(error as Error).message})`]; }
  if (added.length !== 1 || added[0] !== `game:${id}`) {
    const snippet = edited.slice(Math.max(0, last - 1), last + 3).join("\n");
    throw new ScaffoldError(`inserting game:${id} into ${TAXONOMY_PATH} would add ${added.length ? added.join(", ") : "no tag"}, not exactly game:${id}; add it by hand. Edited lines:\n${snippet}`);
  }
  return result;
}

/** Scaffold a new content pack (ADR-0028, DOCS/content-packs.md). Every refusal is checked before anything is written. */
export function scaffoldPack(id: string, options: ScaffoldOptions): ScaffoldResult {
  const { root } = options;
  if (!PACK_ID.test(id)) throw new ScaffoldError(`pack id ${id} must be lowercase kebab-case (${PACK_ID.source})`, 2);
  const kind = options.kind as PackKind | undefined;
  if (!kind || !PACK_KINDS.includes(kind)) throw new ScaffoldError(`pack needs --kind ${PACK_KINDS.join("|")}`, 2);
  const dir = `spec/data/${id}`;
  if (existsSync(join(root, dir))) throw new ScaffoldError(`${dir}/ already exists; refusing to overwrite`);
  const registry = readPackRegistry(root);
  const depends = options.depends ?? [];
  for (const dependency of depends) if (!registry.packs.has(dependency)) throw new ScaffoldError(`unknown dependency ${dependency}; existing packs: ${[...registry.packs.keys()].sort().join(", ")}`, 2);
  if (new Set(depends).size !== depends.length) throw new ScaffoldError(`--depends lists a pack twice: ${depends.join(",")}`, 2);
  const prefix = options.rulesPrefix;
  if (prefix !== undefined) {
    if (kind === "homebrew" || kind === "library") throw new ScaffoldError(`${article(kind)} pack has no rules; drop --rules-prefix`, 2);
    if (!/^[A-Z]{2,4}$/.test(prefix)) throw new ScaffoldError(`--rules-prefix ${prefix} must be two to four capital letters`, 2);
    const owner = packByRulePrefix(registry).get(prefix);
    if (owner) throw new ScaffoldError(`rules prefix ${prefix} is already used by pack ${owner.id}; choose another`, 2);
  }
  const catalog = loadCatalog(root);
  const catalogued = catalog.some((item) => item.game === id);
  if (kind === "homebrew" && catalogued) throw new ScaffoldError(`${id} is a game in DOCS/artifacts/source-catalog.json; a homebrew pack has no printed sources, so choose another id or kind`);
  if (kind !== "homebrew" && !catalogued) throw new ScaffoldError(`${article(kind)} pack must be a game in DOCS/artifacts/source-catalog.json; catalog ${id}'s source artifacts first (DOCS/artifacts/ingestion.md)`);
  const name = options.name ?? titleCase(id);
  const official = OFFICIAL_KINDS.has(kind);
  const files = {
    pack: `${dir}/pack.json`, readme: `${dir}/README.md`,
    provenance: official ? `spec/provenance/${id}.json` : undefined,
    landing: prefix !== undefined ? `DOCS/rules/${id}.md` : undefined,
  };
  for (const path of [files.provenance, files.landing]) if (path !== undefined && existsSync(join(root, path))) throw new ScaffoldError(`${path} already exists; refusing to overwrite`);
  const newPaths = Object.values(files).filter((path): path is string => path !== undefined);
  const ignored = ignoredPaths(root, newPaths);
  if (ignored.length) throw new ScaffoldError(`git ignores ${ignored.join(", ")} (check .gitignore; its game-directory rules can match on a case-insensitive filesystem); choose another id or add a negation rule first`);

  // Edits of existing files, computed before any write.
  const notes: string[] = [];
  const taxonomyText = existsSync(join(root, TAXONOMY_PATH)) ? readFileSync(join(root, TAXONOMY_PATH), "utf8") : undefined;
  if (taxonomyText === undefined) throw new ScaffoldError(`${TAXONOMY_PATH} is missing`);
  const hasTag = (JSON.parse(taxonomyText) as { tags?: Array<{ tag?: string }> }).tags?.some((tag) => tag.tag === `game:${id}`) ?? false;
  const taxonomy = hasTag ? undefined : insertGameTag(taxonomyText, id, `Belongs to the ${name} content pack (${kind}).`);
  if (hasTag) notes.push(`${TAXONOMY_PATH} already has game:${id}`);
  let registryText: string | undefined;
  if (files.landing !== undefined) {
    const docs = JSON.parse(readFileSync(join(root, REGISTRY_PATH), "utf8")) as { documents: Json[] };
    if (docs.documents.some((document) => document.id === `rules-${id}` || document.path === files.landing)) throw new ScaffoldError(`${REGISTRY_PATH} already registers rules-${id} or ${files.landing}`);
    docs.documents.push({ id: `rules-${id}`, path: files.landing, title: `${name} rules`, class: "ruleset", canonical: true, owner: "rules", authority: "derived", relatedArtifacts: [files.pack, ...(files.provenance ? [files.provenance] : [])] });
    registryText = stringify(docs);
  }
  const inventory = existsSync(join(root, "spec/inventory.json")) ? JSON.parse(readFileSync(join(root, "spec/inventory.json"), "utf8")) as { products?: Array<{ id: string; game: string }> } : {};
  const products = official ? (inventory.products ?? []).filter((product) => product.game === id).map((product) => product.id) : [];
  if (official && !products.length) notes.push(`spec/inventory.json has no product with game ${id}; add it and list it in products`);
  const pack: Json = {
    $schema: "../../schema/pack.schema.json",
    $comment: `${name}: ${kind} content pack scaffolded by bun tools/scaffold.ts pack. Declare data files with bun tools/scaffold.ts pack-file ${id} <collection>. See DOCS/content-packs.md.`,
    packVersion: 1, id, name, kind, dependsOn: depends,
    ...(products.length ? { products } : {}),
    files: {},
    ...(prefix !== undefined ? { rules: { prefix, transcripts: [] } } : {}),
  };
  decodePack(id, JSON.stringify(pack));
  const readme = `# ${name} data

This directory is the \`${id}\` content pack (\`pack.json\`, ADR-0028): a ${kind} pack${depends.length ? ` that depends on ${depends.map((dependency) => `\`${dependency}\``).join(", ")}` : ""}.
${kind === "homebrew" ? "It is homebrew: every record, extend, behaviour and mode id starts with `" + id + "-` and is `provisional: true`.\n" : ""}
Declare each data file with \`bun tools/scaffold.ts pack-file ${id} <collection>\`; the
selected mode's \`expansions\` decide which packs' records are in play. See
[content packs](../../../DOCS/content-packs.md).
`;
  writeNew(root, files.pack, stringify(pack));
  writeNew(root, files.readme, readme);
  if (files.provenance) writeNew(root, files.provenance, stringify({ status: "cataloged", files: {}, records: {} }));
  if (files.landing) writeNew(root, files.landing, `# ${name} rules\n\nRules landing page of the \`${id}\` content pack (rule ids \`${prefix}-<AREA>-<NNN>\`). Add rule\nmodules under \`DOCS/rules/${id}/\`, register them in \`DOCS/registry.json\` and link each one\nfrom here. See [content packs](../content-packs.md).\n`);
  if (taxonomy !== undefined) writeFileSync(join(root, TAXONOMY_PATH), taxonomy);
  if (registryText !== undefined) writeFileSync(join(root, REGISTRY_PATH), registryText);
  if (!official && kind !== "library" && depends.length === 0) notes.push(`${article(kind)} pack needs a base pack in its dependsOn closure; add one to dependsOn`);
  if (kind !== "homebrew" && !existsSync(join(root, `spec/ingest/${id}.recipe.json`))) notes.push(`spec/ingest/${id}.recipe.json is missing; a catalogued game needs an ingest recipe`);
  const collections = kind === "library" ? ["behaviours"] : kind === "base" ? ["blocks", "pawns", "cards", "modes"] : ["modes"];
  return {
    written: [...newPaths, ...(taxonomy !== undefined ? [TAXONOMY_PATH] : []), ...(registryText !== undefined ? [REGISTRY_PATH] : [])],
    notes,
    next: [
      ...collections.map((collection) => `bun tools/scaffold.ts pack-file ${id} ${collection}`),
      ...(kind === "library" ? [] : [`Add a mode to the pack's modes file and set "defaultMode" in ${files.pack}${kind === "homebrew" ? ` (ids start with ${id}-, records and modes are provisional: true)` : ""}.`]),
      ...(official ? ["Catalog the products in spec/inventory.json and the source artifacts, and keep spec/ingest/<id>.recipe.json targets equal to the pack's declared files."] : []),
      "bun tools/validate-spec.ts && bun tools/build-knowledge.ts && bun tools/work-queue.ts",
      "bun tools/packs.ts check",
      "Describe the pack in DOCS/domain-model.md (content packs) and tasks/BACKLOG.md as AGENTS.md requires.",
    ],
  };
}

/** The behaviours file stub: one example behaviour that passes tools/ops-lib.ts behaviourErrors (provisional, no rules,
 *  one example, a block effect the engine already implements) and the homebrew id prefix. Replace it. */
const behaviourStub = (pack: string) => ({
  id: `${pack}-example`,
  summary: "Scaffold example, a copy of the shared sacrifice-per-player behaviour: replace it with this pack's behaviour.",
  surfaces: ["block"],
  with: { type: "object", additionalProperties: false, required: ["minimumControlledPawns"], properties: { minimumControlledPawns: { type: "integer", minimum: 1 } } },
  effect: { kind: "sacrifice-per-player", amount: 1, minimumControlledPawns: { $with: "minimumControlledPawns" } },
  examples: [{ with: { minimumControlledPawns: 2 }, expands: { kind: "sacrifice-per-player", amount: 1, minimumControlledPawns: 2 } }],
  provisional: true,
});

/** Scaffold one collection file of a pack: the empty file (an existing undeclared file of the right shape is adopted
 *  as is), its pack.json declaration (canonical collection order) and, when the pack keeps provenance, its provenance
 *  file entry, both inserted as text. Resolves the pack-file:<pack>/<collection> queue item when there is one. */
export function scaffoldPackFile(packId: string, collection: string, options: ScaffoldOptions): ScaffoldResult {
  const { root } = options;
  const registry = readPackRegistry(root);
  const pack = registry.packs.get(packId);
  if (!pack) throw new ScaffoldError(`unknown pack ${packId}; existing packs: ${[...registry.packs.keys()].sort().join(", ")} (bun tools/scaffold.ts pack ${packId} --kind <kind> creates one)`, 2);
  if (!(PACK_COLLECTIONS as readonly string[]).includes(collection)) throw new ScaffoldError(`unknown collection ${collection}; one of ${PACK_COLLECTIONS.join(", ")}`, 2);
  const name = collection as PackCollection;
  if (pack.files[name]) throw new ScaffoldError(`pack ${packId} already declares its ${name} file (spec/data/${packId}/${pack.files[name]!.path})`);
  if (pack.kind === "library" && name !== "behaviours") throw new ScaffoldError(`library pack ${packId} may declare only a behaviours file; put ${name} in a playable pack`);
  if (name === "mode" && pack.files.modes) throw new ScaffoldError(`pack ${packId} declares a modes file; add the mode there instead of a mode file`);
  const recipes = loadRecipes(root).filter((recipe) => recipe.game === packId);
  const recipeTarget = recipes.flatMap((recipe) => recipe.profiles).map((profile) => profile.target).find((target) => target?.collection === name);
  const fileName = recipeTarget?.path.startsWith(`spec/data/${packId}/`) ? recipeTarget.path.slice(`spec/data/${packId}/`.length) : DEFAULT_FILE[name];
  if (!/^[a-z0-9]+(-[a-z0-9]+)*\.json$/.test(fileName)) throw new ScaffoldError(`recipe target ${recipeTarget?.path} is not a file name directly in spec/data/${packId}/; fix the recipe`);
  const schemaPath = COLLECTION_SCHEMA[name];
  if (recipeTarget && recipeTarget.schema !== schemaPath) throw new ScaffoldError(`recipe target ${recipeTarget.path} names schema ${recipeTarget.schema}, but a ${name} file is pinned to ${schemaPath}; fix the recipe`);
  const dataPath = `spec/data/${packId}/${fileName}`;
  // An existing undeclared file (the case validate-spec's recipe-target check reports) is adopted as is.
  const adopt = existsSync(join(root, dataPath));
  let adoptedRecords = 0;
  if (adopt) {
    let existing: unknown;
    try { existing = JSON.parse(readFileSync(join(root, dataPath), "utf8")); } catch { throw new ScaffoldError(`${dataPath} already exists but is not JSON; fix or remove it, then rerun`); }
    if (name === "mode" ? !isObject(existing) : !(isObject(existing) && Array.isArray(existing[name]))) throw new ScaffoldError(`${dataPath} already exists but is not a ${name} file (${name === "mode" ? "a mode object" : `an object with a "${name}" array`}); fix or remove it, then rerun`);
    adoptedRecords = name === "mode" ? 1 : (existing as Record<string, unknown[]>)[name]!.length;
  }
  const provenancePath = packProvenancePath(root, pack);
  if (provenancePath !== null && !existsSync(join(root, provenancePath))) throw new ScaffoldError(`${provenancePath} is missing; ${article(pack.kind)} pack needs provenance (status, files, records) before declaring files`);
  const notes: string[] = [];

  // pack.json: the declaration is inserted as text (the hand-aligned files block keeps its layout) in canonical
  // collection order, else the file is re-serialized; either way it is checked by the loaders' strict decode.
  const packPath = `spec/data/${packId}/pack.json`;
  const packSource = readFileSync(join(root, packPath), "utf8");
  const raw = JSON.parse(packSource) as Json & { files: Record<string, unknown> };
  const entry = { path: fileName, schema: schemaPath };
  const declared = { ...raw.files, [name]: entry };
  raw.files = Object.fromEntries(PACK_COLLECTIONS.filter((collectionName) => declared[collectionName] !== undefined).map((collectionName) => [collectionName, declared[collectionName]]));
  const later = new Set<string>(PACK_COLLECTIONS.slice(PACK_COLLECTIONS.indexOf(name) + 1));
  const packText = withMember(packPath, packSource, "files", name, entry, later, raw, notes);
  decodePack(packId, packText);

  const comment = `${pack.name} ${name}, declared by bun tools/scaffold.ts pack-file (schema ${schemaPath}). See DOCS/content-packs.md.`;
  const placeholder = (field: string) => `${SCAFFOLD_PLACEHOLDER}: ${field}`;
  const content = name === "mode"
    ? { $comment: comment, id: pack.kind === "homebrew" ? `${packId}-default` : packId, name: placeholder("mode name"), players: placeholder("players {min, max}"), controlMarkers: placeholder("controlMarkers"), ...(pack.kind === "homebrew" ? { provisional: true } : {}) }
    : { $comment: comment, [name]: name === "behaviours" ? [behaviourStub(packId)] : [] };

  let provenanceText: string | undefined;
  const candidates: string[] = [];
  const provenanceKey = `data/${packId}/${fileName}`;
  if (provenancePath !== null) {
    const roles = new Set(recipes.flatMap((recipe) => recipe.profiles)
      .filter((profile) => profile.target ? profile.target.collection === name : profile.kind === COLLECTION_KIND[name])
      .map((profile) => profile.role));
    for (const item of loadCatalog(root)) if (item.game === packId && roles.has(item.role) && !DOCUMENT_ROLES.has(item.role)) candidates.push(item.id);
    const provenanceSource = readFileSync(join(root, provenancePath), "utf8");
    const provenance = JSON.parse(provenanceSource) as Json & { files?: Json };
    const files = isObject(provenance.files) ? provenance.files : {};
    if (files[provenanceKey] !== undefined) notes.push(`${provenancePath}: files["${provenanceKey}"] already exists and was left unchanged`);
    else {
      const fileEntry: Json = { ...(candidates.length ? { candidateSources: candidates } : {}), note: adopt ? "File declared by bun tools/scaffold.ts pack-file over an existing file; review its records' provenance." : "File declared by bun tools/scaffold.ts pack-file; no record transcribed yet." };
      files[provenanceKey] = fileEntry;
      provenance.files = files;
      provenanceText = withMember(provenancePath, provenanceSource, "files", provenanceKey, fileEntry, new Set(), provenance, notes);
    }
  }

  if (!adopt) writeNew(root, dataPath, stringify(content));
  writeFileSync(join(root, packPath), packText);
  if (provenanceText !== undefined) writeFileSync(join(root, provenancePath!), provenanceText);
  const id = packFileId(packId, name);
  return {
    written: [...(adopt ? [] : [dataPath]), packPath, ...(provenanceText !== undefined ? [provenancePath!] : [])],
    notes: [
      ...(adopt ? [`${dataPath} already existed and was declared as is (${adoptedRecords} record${adoptedRecords === 1 ? "" : "s"}); validate-spec checks it against ${schemaPath}`] : []),
      ...(provenanceText !== undefined ? [`${provenancePath}: files["${provenanceKey}"]${candidates.length ? ` lists candidateSources ${candidates.join(", ")}` : " has no candidate sources (no recipe role maps to " + name + ")"}`] : []),
      ...notes,
      ...(name === "behaviours" && !adopt ? [`${dataPath} holds the example behaviour ${packId}-example; replace it`] : []),
      ...(name === "mode" && !adopt ? [`${dataPath} holds ${SCAFFOLD_PLACEHOLDER} values, so validate-spec fails until they are replaced`] : []),
    ],
    next: [
      ...(name === "mode" || name === "modes" ? [`Add the pack's mode${name === "modes" ? "s" : ""} and point "defaultMode" in ${packPath} at one of them.`] : [`Add records to ${dataPath} (schema ${schemaPath})${recipeTarget ? ", e.g. through the import-record items this unblocks" : ""}.`]),
      "bun tools/validate-spec.ts && bun tools/build-knowledge.ts && bun tools/work-queue.ts",
      // Only a recipe promotion target has a pack-file queue item to check; any other declaration is checked as a pack.
      recipeTarget ? `bun tools/check-task.ts ${id}` : "bun tools/packs.ts check",
    ],
  };
}

export interface Scaffold { name: string; usage: string; run: (args: string[], options: ScaffoldOptions) => ScaffoldResult }
/** Scaffold registry. New scaffolds are appended. */
export const SCAFFOLDS: Scaffold[] = [
  { name: "record", usage: "record <import-record queue id> [--force]", run: ([id], options) => { if (!id) throw new ScaffoldError("record needs a queue id", 2); return scaffoldRecord(id, options); } },
  { name: "golden", usage: "golden <slug> [--rule <RULE-ID>]", run: ([slug], options) => { if (!slug) throw new ScaffoldError("golden needs a slug", 2); return scaffoldGolden(slug, options); } },
  { name: "op", usage: "op <op-id> [--force]", run: ([id], options) => { if (!id) throw new ScaffoldError("op needs an op id", 2); return scaffoldOp(id, options); } },
  { name: "pack", usage: "pack <id> --kind <base|expansion|promo|homebrew|library> [--depends a,b] [--name \"…\"] [--rules-prefix XX]", run: ([id], options) => { if (!id) throw new ScaffoldError("pack needs a pack id", 2); return scaffoldPack(id, options); } },
  { name: "pack-file", usage: "pack-file <pack> <collection>", run: ([pack, collection], options) => { if (!pack || !collection) throw new ScaffoldError("pack-file needs a pack id and a collection", 2); return scaffoldPackFile(pack, collection, options); } },
];

/** Options that take a value; every other `--flag` is boolean. */
const VALUE_OPTIONS = ["--rule", "--kind", "--depends", "--name", "--rules-prefix"] as const;

export function main(argv: string[], root = repoRoot, out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  const [name, ...rest] = argv;
  const scaffold = SCAFFOLDS.find((entry) => entry.name === name);
  if (!scaffold) { err(`usage: bun tools/scaffold.ts ${SCAFFOLDS.map((entry) => entry.usage).join(" | ")}`); return 2; }
  const values = new Map<string, string>();
  const args: string[] = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]!;
    if ((VALUE_OPTIONS as readonly string[]).includes(arg)) {
      const value = rest[index + 1];
      if (value === undefined) { err(`error: ${arg} needs a value`); return 2; }
      values.set(arg, value);
      index += 1;
    } else if (!arg.startsWith("--")) args.push(arg);
  }
  try {
    const result = scaffold.run(args, {
      root, force: rest.includes("--force"), rule: values.get("--rule"), kind: values.get("--kind"), name: values.get("--name"), rulesPrefix: values.get("--rules-prefix"),
      depends: values.has("--depends") ? values.get("--depends")!.split(",").map((dependency) => dependency.trim()).filter(Boolean) : undefined,
    });
    for (const path of result.written) out(`wrote ${path}`);
    for (const note of result.notes) out(`note: ${note}`);
    out("\nnext steps:");
    for (const step of result.next) out(`  - [ ] ${step}`);
    return 0;
  } catch (error) {
    if (!(error instanceof ScaffoldError)) throw error;
    err(`error: ${error.message}`);
    return error.code;
  }
}

if (import.meta.main) {
  try { process.exit(main(process.argv.slice(2))); }
  catch (error) { console.error(`error: ${(error as Error).message}`); process.exit(1); }
}
