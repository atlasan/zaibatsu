#!/usr/bin/env bun
// Scaffolds for work-queue items. Every scaffold refuses to overwrite and
// prints a next-steps checklist. See DOCS/work-queue.md.
//
//   bun tools/scaffold.ts record <import-record queue id> [--force]
//       tmp/patches/<assetId>.patch.json: an editor patch whose placeholders
//       `bun tools/promote.ts apply <patch> --dry-run` lists until filled in
//   bun tools/scaffold.ts golden <slug> [--rule <RULE-ID>]
//       skipped Go and TypeScript per-scenario golden test stubs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadRecipes, repoRoot, targetsForPath, type IngestTarget } from "./ingest-lib.ts";
import { PATCH_FORMATS, SCAFFOLD_PLACEHOLDER, type EditorPatch } from "./promote.ts";
import { isObject, type Json, type Schema } from "./schema-lib.ts";
import { ProducerContext, loadItems, suggestIds, type CoverageEntry, type QueueItem } from "./task-lib.ts";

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

const camel = (slug: string): string => slug.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");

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

export interface Scaffold { name: string; usage: string; run: (args: string[], options: ScaffoldOptions) => ScaffoldResult }
/** Scaffold registry. Later phases append entries (e.g. "op <id>" for spec/engine/ops.json). */
export const SCAFFOLDS: Scaffold[] = [
  { name: "record", usage: "record <import-record queue id> [--force]", run: ([id], options) => { if (!id) throw new ScaffoldError("record needs a queue id", 2); return scaffoldRecord(id, options); } },
  { name: "golden", usage: "golden <slug> [--rule <RULE-ID>]", run: ([slug], options) => { if (!slug) throw new ScaffoldError("golden needs a slug", 2); return scaffoldGolden(slug, options); } },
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
