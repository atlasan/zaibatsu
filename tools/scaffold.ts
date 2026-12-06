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
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadRecipes, repoRoot, targetsForPath, type IngestTarget } from "./ingest-lib.ts";
import { PATCH_FORMATS, SCAFFOLD_PLACEHOLDER, type EditorPatch } from "./promote.ts";
import { isObject, type Json, type Schema } from "./schema-lib.ts";
import { OPS_PATH, ProducerContext, loadItems, pascal, suggestIds, type CoverageEntry, type QueueItem } from "./task-lib.ts";

export class ScaffoldError extends Error {
  constructor(message: string, readonly code = 1) { super(message); }
}
export interface ScaffoldResult { written: string[]; next: string[]; notes: string[] }
export interface ScaffoldOptions { root: string; force: boolean; rule?: string }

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

export interface Scaffold { name: string; usage: string; run: (args: string[], options: ScaffoldOptions) => ScaffoldResult }
/** Scaffold registry. New scaffolds are appended. */
export const SCAFFOLDS: Scaffold[] = [
  { name: "record", usage: "record <import-record queue id> [--force]", run: ([id], options) => { if (!id) throw new ScaffoldError("record needs a queue id", 2); return scaffoldRecord(id, options); } },
  { name: "golden", usage: "golden <slug> [--rule <RULE-ID>]", run: ([slug], options) => { if (!slug) throw new ScaffoldError("golden needs a slug", 2); return scaffoldGolden(slug, options); } },
  { name: "op", usage: "op <op-id> [--force]", run: ([id], options) => { if (!id) throw new ScaffoldError("op needs an op id", 2); return scaffoldOp(id, options); } },
];

export function main(argv: string[], root = repoRoot, out: (line: string) => void = console.log, err: (line: string) => void = console.error): number {
  const [name, ...rest] = argv;
  const scaffold = SCAFFOLDS.find((entry) => entry.name === name);
  if (!scaffold) { err(`usage: bun tools/scaffold.ts ${SCAFFOLDS.map((entry) => entry.usage).join(" | ")}`); return 2; }
  const ruleIndex = rest.indexOf("--rule");
  const args = rest.filter((arg, index) => !arg.startsWith("--") && (ruleIndex < 0 || index !== ruleIndex + 1));
  try {
    const result = scaffold.run(args, { root, force: rest.includes("--force"), rule: ruleIndex >= 0 ? rest[ruleIndex + 1] : undefined });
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
