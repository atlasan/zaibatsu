import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { homedir } from "node:os";
import { repoRoot } from "./ingest-lib.ts";
import { applyPatch, type EditorPatch } from "./promote.ts";
import { decodePack } from "../impl/ts/src/data/packs.ts";
import { readPackRegistry } from "./pack-lib.ts";
import { OPS_INDEX_PATH, goOpStub, insertGameTag, insertMember, main, nodeParamNames, scaffoldGolden, scaffoldOp, scaffoldPack, scaffoldPackFile, scaffoldRecord, slugify, tsOpStub } from "./scaffold.ts";
import { BLOCKS, FIXTURE_OPS_INDEX, addOps, centralCore, makeFixture, read, write } from "./task-fixture.ts";
import { OPS_PATH, buildQueue, loadItems } from "./task-lib.ts";
import { writeQueue } from "./work-queue.ts";

let root: string;
beforeEach(() => { root = makeFixture("zaibatsu-scaffold-"); writeQueue(root); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const options = (extra: { force?: boolean; rule?: string; kind?: string; depends?: string[]; name?: string; rulesPrefix?: string } = {}) => ({ root, force: false, ...extra });
const ID = `import-record:${BLOCKS}-p01-c02`;
const PATCH = `tmp/patches/${BLOCKS}-p01-c02.patch.json`;
const quiet = (argv: string[]) => { const lines: string[] = []; const code = main(argv, root, (line) => lines.push(line), (line) => lines.push(line)); return { code, lines }; };

describe("record", () => {
  test("writes a patch that apply rejects only for its placeholders, and accepts once they are filled", () => {
    const result = scaffoldRecord(ID, options());
    expect(result.written).toEqual([PATCH]);
    const patch = read<EditorPatch>(root, PATCH);
    expect(patch).toMatchObject({ format: "zaibatsu-editor-patch/v4", resourceType: "block", targetPath: "spec/data/speedrunners/blocks.json", operations: [{ op: "add", path: "/blocks/-", sourceAssetId: `${BLOCKS}-p01-c02`, provenance: { primaryArtifactId: BLOCKS, page: 1, locator: "cut block c02" } }] });
    expect(patch.baseDataSha256).toMatch(/^[0-9a-f]{64}$/);
    const value = patch.operations[0]!.value;
    expect(value).toMatchObject({ id: "title-p01-c02", name: "Title p01 c02", expansion: "speedrunners", assetRefs: [`${BLOCKS}-p01-c02`], provisional: true });
    const placeholders = Object.keys(value).filter((key) => typeof value[key] === "string" && String(value[key]).startsWith("TODO(scaffold)"));
    expect([...placeholders].sort()).toEqual(Object.keys(centralCore).filter((key) => !["id", "name", "expansion", "assetRefs", "provisional"].includes(key)).sort());
    expect(placeholders).toEqual(expect.arrayContaining(["layoutId", "iceValue", "edges", "bonusFragments", "spaces"]));
    let message = "";
    try { applyPatch(patch, { root, dryRun: true }); } catch (error) { message = (error as Error).message; }
    const problems = message.split("\n").slice(1).map((line) => line.trim());
    expect(problems.length).toBeGreaterThan(0);
    for (const problem of problems) expect(placeholders.some((field) => problem.includes(`$.${field} `))).toBe(true);
    for (const field of placeholders) expect(problems).toContain(`operation 0 (title-p01-c02): $.${field} still holds a TODO(scaffold) placeholder`);
    for (const field of placeholders) value[field] = centralCore[field];
    expect(applyPatch(patch, { root, dryRun: true }).added).toEqual(["title-p01-c02"]);
    applyPatch(patch, { root });
    expect(read(root, "spec/provenance/speedrunners.json").records["block/title-p01-c02"]).toEqual({ sources: [{ artifactId: BLOCKS, locator: "p.1, cut block c02" }] });
    expect(buildQueue(root).items.some((item) => item.id === ID)).toBe(false);
    // Until the asset's implementation claim lists the record, the queue reports the missing link.
    expect(buildQueue(root).items.find((item) => item.id === `link-record:${BLOCKS}-p01-c02`)?.refs.record).toBe("block/title-p01-c02");
    expect(result.next.join("\n")).toContain(`Add "block/title-p01-c02" to the records of asset/${BLOCKS}-p01-c02 in spec/knowledge/implementation.json`);
  });

  test("refuses to overwrite without --force, and refuses blocked, foreign and unknown items", () => {
    expect(quiet(["record", ID]).code).toBe(0);
    const again = quiet(["record", ID]);
    expect(again.code).toBe(1);
    expect(again.lines.join("\n")).toContain("already exists; refusing to overwrite (pass --force");
    expect(quiet(["record", ID, "--force"]).code).toBe(0);
    const blocked = quiet(["record", "import-record:sp-en-control-cards-p01-c01"]);
    expect(blocked).toMatchObject({ code: 1, lines: ["error: import-record:sp-en-control-cards-p01-c01 is blocked by recipe-target:speedrunners/control-card; resolve the blocker first (see DOCS/work-queue.md#import-record)"] });
    expect(quiet(["record", "gate:ALPHA-CODE"]).lines[0]).toContain('has type interpretation-gate; "scaffold record" only handles import-record items');
    expect(quiet(["record", "import-record:nope"]).code).toBe(2);
    expect(quiet(["nope"]).code).toBe(2);
  });

  test("a target its pack does not declare blocks the item until pack-file declares it", () => {
    const pack = read(root, "spec/data/speedrunners/pack.json");
    delete pack.files.blocks;
    write(root, "spec/data/speedrunners/pack.json", pack);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    writeQueue(root);
    expect(() => scaffoldRecord(ID, options())).toThrow(`${ID} is blocked by pack-file:speedrunners/blocks; resolve the blocker first (see DOCS/work-queue.md#import-record)`);
    expect(existsSync(join(root, PATCH))).toBe(false);
    const result = scaffoldPackFile("speedrunners", "blocks", options());
    expect(result.written).toEqual(["spec/data/speedrunners/blocks.json", "spec/data/speedrunners/pack.json", "spec/provenance/speedrunners.json"]);
    expect(result.next.at(-1)).toBe("bun tools/check-task.ts pack-file:speedrunners/blocks");
    writeQueue(root);
    expect(loadItems(root).some((item) => item.type === "pack-file")).toBe(false);
    expect(loadItems(root).find((item) => item.id === ID)?.status).toBe("open");
    expect(scaffoldRecord(ID, options()).written).toEqual([PATCH]);
  });

  test("slugs are lowercase kebab case", () => {
    expect(slugify("Geo.Framating")).toBe("geo-framating");
    expect(slugify("  Électric Sheep!! ")).toBe("electric-sheep");
  });
});

describe("golden", () => {
  test("writes skipped Go and TypeScript stubs that refuse to be overwritten", () => {
    const result = scaffoldGolden("probe-scene", options({ rule: "SR-TEST-001" }));
    expect(result.written).toEqual(["impl/go/internal/engine/probe_scene_test.go", "impl/ts/test/probe-scene.test.ts"]);
    const go = readFileSync(join(root, result.written[0]!), "utf8");
    const ts = readFileSync(join(root, result.written[1]!), "utf8");
    expect(go).toContain("func TestProbeSceneSharedGoldenEvidence(t *testing.T) {\n\tt.Skip(\"TODO(scaffold)");
    expect(go).toContain('readGolden(t, "probe-scene.json")');
    expect(ts).toContain('process.env.UPDATE_GOLDEN==="1"');
    expect(ts).toContain('new URL("../../../golden/probe-scene.json",import.meta.url)');
    expect(ts).toContain("test.skip(");
    expect(() => scaffoldGolden("probe-scene", options())).toThrow(/already exists; refusing to overwrite/);
    const run = spawnSync("bun", ["test", "./impl/ts/test/probe-scene.test.ts"], { cwd: root, encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stderr).toContain("1 skip");
    // test.skip must be replaced before UPDATE_GOLDEN can write the golden file.
    const steps = result.next.map((step) => step.split(" ")[0]);
    expect(steps.indexOf("Replace")).toBeLessThan(result.next.findIndex((step) => step.startsWith("UPDATE_GOLDEN=1")));
    expect(ts.indexOf("replace test.skip with test")).toBeLessThan(ts.indexOf("UPDATE_GOLDEN=1 bun test"));
  });

  test("rejects a slug whose Go file name would carry a GOOS or GOARCH build constraint", () => {
    for (const slug of ["snapshot-wasm", "replay-js", "probe-windows", "probe-arm64", "probe-amd64"]) {
      expect(() => scaffoldGolden(slug, options()), slug).toThrow(/ends in the Go build constraint/);
    }
    expect(quiet(["golden", "snapshot-wasm"]).code).toBe(2);
    expect(existsSync(join(root, "impl/ts/test/snapshot-wasm.test.ts"))).toBe(false);
    expect(scaffoldGolden("wasm-snapshot", options()).written).toEqual(["impl/go/internal/engine/wasm_snapshot_test.go", "impl/ts/test/wasm-snapshot.test.ts"]);
    expect(scaffoldGolden("wasm", options()).written[0]).toBe("impl/go/internal/engine/wasm_test.go");
  });

  test("rejects bad slugs, unknown rules and an existing Go test name", () => {
    expect(() => scaffoldGolden("Bad_Slug", options())).toThrow(/kebab-case/);
    expect(() => scaffoldGolden("ok", options({ rule: "SR-TEST-999" }))).toThrow(/unknown rule SR-TEST-999/);
    write(root, "impl/go/internal/engine/other_test.go", "package engine\n\nfunc TestClashSharedGoldenEvidence(t *testing.T) {}\n");
    expect(() => scaffoldGolden("clash", options())).toThrow(/already declared in impl\/go\/internal\/engine\/other_test.go/);
    expect(existsSync(join(root, "impl/ts/test/clash.test.ts"))).toBe(false);
  });

  const goBin = [join(homedir(), ".local/go/bin"), ...(process.env.PATH ?? "").split(delimiter)].find((dir) => existsSync(join(dir, "go")));
  test.skipIf(!goBin)("the Go stub is gofmt-clean and vets inside a copy of the engine package", () => {
    cpSync(join(repoRoot, "impl/go/go.mod"), join(root, "impl/go/go.mod"));
    cpSync(join(repoRoot, "impl/go/internal"), join(root, "impl/go/internal"), { recursive: true });
    const [goPath] = scaffoldGolden("vet-probe", options()).written;
    const env = { ...process.env, PATH: `${goBin}${delimiter}${process.env.PATH ?? ""}` };
    const fmt = spawnSync(join(goBin!, "gofmt"), ["-l", join(root, goPath!)], { encoding: "utf8", env });
    expect(fmt.status).toBe(0);
    expect(fmt.stdout).toBe("");
    const vet = spawnSync(join(goBin!, "go"), ["vet", "./internal/engine/"], { cwd: join(root, "impl/go"), encoding: "utf8", env });
    expect(vet.stderr).toBe("");
    expect(vet.status).toBe(0);
  }, 180_000);
});

describe("op", () => {
  const OP_FILES = ["impl/go/internal/engine/op_probe_op.go", "impl/go/internal/engine/op_probe_op_test.go", "impl/ts/src/engine/op-probe-op.ts", "impl/ts/test/op-probe-op.test.ts"];
  beforeEach(() => { addOps(root); writeQueue(root); });

  test("writes the four stubs, inserts sorted index lines and flips the catalog entry canonically", () => {
    expect(loadItems(root).find((item) => item.id === "implement-op:probe-op")?.status).toBe("open");
    const result = scaffoldOp("probe-op", options());
    expect(result.written).toEqual([...OP_FILES, OPS_INDEX_PATH, OPS_PATH]);
    expect(result.notes[0]).toBe("golden/op-probe-op.json not yet written");
    const [goOp, goTest, tsOp, tsTest] = OP_FILES.map((path) => readFileSync(join(root, path), "utf8"));
    expect(goOp).toContain('{Surface: OpSurfaceBlock, Kind: "probe-kind", Triggers: []string{"inCybernet", "underControl"}},');
    expect(goOp).toContain('return nil, fmt.Errorf("op %s is not implemented", "probe-op")');
    // T-DATA-011: the stubs register the catalog class and suspension, which the parity tests compare.
    expect(goOp).toContain("\t\tClass:    OpPrimitive,\n\t\tSuspends: OpSuspendsNever,\n\t\tParams:   []string{},");
    expect(tsOp).toContain('status:"implemented",class:"primitive",suspends:"never",params:[],');
    // The node params the stub registers are the catalog params property names minus trigger, sorted.
    expect(nodeParamNames({ params: { properties: { text: {}, trigger: {}, amount: {} } } })).toEqual(["amount", "text"]);
    expect(goOpStub("x", "X.", [], "never", ["amount", "text"])).toContain('\t\tParams:   []string{"amount", "text"},');
    expect(tsOpStub("x", "X.", [], "never", ["amount", "text"])).toContain('params:["amount","text"],');
    // T-DATA-013: a catalog actorScoped op registers ActorScoped / actorScoped (both registries are parity-checked).
    expect(goOpStub("x", "X.", [], "never", [], true)).toContain("\t\tParams:      []string{},\n\t\tActorScoped: true,\n\t\tBindings: []OpBinding{");
    expect(goOpStub("x", "X.", [], "never", [])).not.toContain("ActorScoped");
    expect(tsOpStub("x", "X.", [], "never", [], true)).toContain("params:[],actorScoped:true,");
    expect(tsOpStub("x", "X.", [], "never", [])).not.toContain("actorScoped");
    expect(goTest).toContain('func TestOpProbeOpCatalogVectors(t *testing.T) { runOpVectors(t, "probe-op") }');
    expect(goTest).toContain('readGolden(t, "op-probe-op.json")');
    expect(tsOp).toContain('bindings:[{surface:"block",kind:"probe-kind",triggers:["inCybernet","underControl"]}]');
    expect(tsTest).toContain('test("op probe-op: catalog vectors",()=>{expect(runOpVectors("probe-op")).toEqual([]);});');
    for (const text of [goOp, goTest, tsOp, tsTest]) expect(text).toContain("TODO(scaffold)");
    const transpiler = new Bun.Transpiler({ loader: "ts" });
    for (const text of [tsOp, tsTest]) expect(() => transpiler.transformSync(text!)).not.toThrow();
    const index = readFileSync(join(root, OPS_INDEX_PATH), "utf8");
    expect(index).toBe(FIXTURE_OPS_INDEX.replace('import {op as zetaOp}', 'import {op as probeOp} from "./op-probe-op.ts";\nimport {op as zetaOp}').replace("    zetaOp,", "    probeOp,\n    zetaOp,"));
    const text = readFileSync(join(root, OPS_PATH), "utf8");
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    const catalog = JSON.parse(text);
    expect(catalog.ops.find((op: { id: string }) => op.id === "probe-op")).toMatchObject({
      status: "implemented", handlers: { go: OP_FILES[0], ts: OP_FILES[2] }, goldens: ["golden/op-probe-op.json"],
      tests: { go: [{ path: OP_FILES[1], contains: "TestOpProbeOpCatalogVectors" }], ts: [{ path: OP_FILES[3], contains: "op probe-op: catalog vectors" }] },
    });
    expect(catalog.bindings.find((binding: { kind: string }) => binding.kind === "probe-kind")).toMatchObject({ disposition: "op", op: "probe-op" });
    expect(catalog.bindings.find((binding: { kind: string }) => binding.kind === "alpha-kind").disposition).toBe("reserved");
    expect(buildQueue(root).items.some((item) => item.id === "implement-op:probe-op")).toBe(false);
    expect(result.next.join("\n")).toContain("bun tools/check-task.ts implement-op:probe-op");
  });

  test("keeps a port op's existing test evidence and feature goldens, appending the scaffolded ones once", () => {
    const catalog = read(root, OPS_PATH);
    const entry = catalog.ops.find((op: { id: string }) => op.id === "probe-op");
    entry.tests = { go: [{ path: "impl/go/internal/engine/feature_test.go", contains: "TestFeature" }], ts: [{ path: "impl/ts/test/feature.test.ts", contains: "feature" }] };
    entry.goldens = ["golden/feature.json", "golden/op-probe-op.json"];
    write(root, OPS_PATH, catalog);
    scaffoldOp("probe-op", options());
    expect(read(root, OPS_PATH).ops.find((op: { id: string }) => op.id === "probe-op")).toMatchObject({
      goldens: ["golden/feature.json", "golden/op-probe-op.json"],
      tests: {
        go: [{ path: "impl/go/internal/engine/feature_test.go", contains: "TestFeature" }, { path: OP_FILES[1], contains: "TestOpProbeOpCatalogVectors" }],
        ts: [{ path: "impl/ts/test/feature.test.ts", contains: "feature" }, { path: OP_FILES[3], contains: "op probe-op: catalog vectors" }],
      },
    });
  });

  test("refuses non-planned, unknown, unbound and legacy-surface ops", () => {
    expect(() => scaffoldOp("done-op", options())).toThrow("op done-op is implemented, not planned; add a planned entry for done-op to spec/engine/ops.json first (see DOCS/work-queue.md#implement-op)");
    expect(quiet(["op", "nope-op"])).toMatchObject({ code: 2, lines: ["error: add a planned entry for nope-op to spec/engine/ops.json first (see DOCS/work-queue.md#implement-op)"] });
    expect(quiet(["op", "Bad_Id"]).code).toBe(2);
    expect(quiet(["op", "probe-wasm"]).lines[0]).toContain('ends in the Go build constraint "wasm"');
    expect(quiet(["op"]).lines).toEqual(["error: op needs an op id"]);
    expect(() => scaffoldOp("gamma-port", options())).toThrow("surface attach-phase has no registry hook yet (surface-hook:attach-phase)");
    const catalog = read(root, OPS_PATH);
    catalog.bindings = catalog.bindings.filter((binding: { op?: string }) => binding.op !== "probe-op");
    write(root, OPS_PATH, catalog);
    expect(() => scaffoldOp("probe-op", options())).toThrow("op probe-op has no binding naming it");
    for (const path of OP_FILES) expect(existsSync(join(root, path))).toBe(false);
    expect(readFileSync(join(root, OPS_INDEX_PATH), "utf8")).toBe(FIXTURE_OPS_INDEX);
  });

  test("refuses to overwrite an existing stub without --force and to edit an index without markers", () => {
    write(root, OP_FILES[2]!, "// hand-written\n");
    const refused = quiet(["op", "probe-op"]);
    expect(refused.code).toBe(1);
    expect(refused.lines[0]).toBe("error: impl/ts/src/engine/op-probe-op.ts already exists; refusing to overwrite (pass --force to replace it)");
    expect(existsSync(join(root, OP_FILES[0]!))).toBe(false);
    expect(read(root, OPS_PATH).ops.find((op: { id: string }) => op.id === "probe-op").status).toBe("planned");
    write(root, OPS_INDEX_PATH, FIXTURE_OPS_INDEX.replace("// ops:list:end", ""));
    expect(() => scaffoldOp("probe-op", options({ force: true }))).toThrow("lacks the // ops:list:begin / // ops:list:end marker lines");
    expect(existsSync(join(root, OP_FILES[0]!))).toBe(false);
    write(root, OPS_INDEX_PATH, FIXTURE_OPS_INDEX);
    expect(quiet(["op", "probe-op", "--force"]).code).toBe(0);
    expect(readFileSync(join(root, OP_FILES[2]!), "utf8")).toContain("defineOp");
  });

  const goBin = [join(homedir(), ".local/go/bin"), ...(process.env.PATH ?? "").split(delimiter)].find((dir) => existsSync(join(dir, "go")));
  test.skipIf(!goBin)("the Go stubs are gofmt-clean and vet inside a copy of the engine package", () => {
    cpSync(join(repoRoot, "impl/go/go.mod"), join(root, "impl/go/go.mod"));
    cpSync(join(repoRoot, "impl/go/internal"), join(root, "impl/go/internal"), { recursive: true });
    const [goOp, goTest] = scaffoldOp("probe-op", options()).written;
    const env = { ...process.env, PATH: `${goBin}${delimiter}${process.env.PATH ?? ""}` };
    const fmt = spawnSync(join(goBin!, "gofmt"), ["-l", join(root, goOp!), join(root, goTest!)], { encoding: "utf8", env });
    expect(fmt.status).toBe(0);
    expect(fmt.stdout).toBe("");
    const vet = spawnSync(join(goBin!, "go"), ["vet", "./internal/engine/"], { cwd: join(root, "impl/go"), encoding: "utf8", env });
    expect(vet.stderr).toBe("");
    expect(vet.status).toBe(0);
  }, 180_000);
});

test("loadItems reads the fixture queue the scaffold uses", () => {
  expect(loadItems(root).some((item) => item.id === ID)).toBe(true);
});

describe("pack", () => {
  const TAXONOMY = `{
  "taxonomyVersion": 1,
  "tags": [
    { "tag": "status:provisional", "description": "Provisional." },
    { "tag": "game:speedrunners", "description": "Speedrunners." },
    { "tag": "game:shared", "description": "Shared." },
    { "tag": "resource:game", "description": "A game." }
  ]
}
`;
  beforeEach(() => {
    write(root, "spec/knowledge/taxonomy.json", TAXONOMY);
    write(root, "spec/inventory.json", { products: [{ id: "fixture-promo-2020-en", game: "fixture-promo" }], modes: [] });
    const catalog = read(root, "DOCS/artifacts/source-catalog.json");
    catalog.assets.push({ id: "fp-en-rulebook", path: "p.pdf", game: "fixture-promo", role: "rulebook" });
    write(root, "DOCS/artifacts/source-catalog.json", catalog);
  });

  test("a homebrew pack: pack.json, README and the taxonomy tag inserted as text", () => {
    const run = quiet(["pack", "neon-heist", "--kind", "homebrew", "--depends", "speedrunners"]);
    expect(run.code).toBe(0);
    expect(run.lines.slice(0, 3)).toEqual(["wrote spec/data/neon-heist/pack.json", "wrote spec/data/neon-heist/README.md", "wrote spec/knowledge/taxonomy.json"]);
    expect(run.lines).toContain("  - [ ] bun tools/scaffold.ts pack-file neon-heist modes");
    const text = readFileSync(join(root, "spec/data/neon-heist/pack.json"), "utf8");
    expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    expect(decodePack("neon-heist", text)).toMatchObject({ id: "neon-heist", name: "Neon Heist", kind: "homebrew", dependsOn: ["speedrunners"], files: {} });
    expect(JSON.parse(text).$schema).toBe("../../schema/pack.schema.json");
    expect(readFileSync(join(root, "spec/knowledge/taxonomy.json"), "utf8")).toBe(TAXONOMY.replace(
      '    { "tag": "game:shared", "description": "Shared." },\n',
      '    { "tag": "game:shared", "description": "Shared." },\n    { "tag": "game:neon-heist", "description": "Belongs to the Neon Heist content pack (homebrew)." },\n'));
    expect(readFileSync(join(root, "spec/data/neon-heist/README.md"), "utf8")).toContain("[content packs](../../../DOCS/content-packs.md)");
    expect(existsSync(join(root, "spec/provenance/neon-heist.json"))).toBe(false);
    expect(readPackRegistry(root).packs.has("neon-heist")).toBe(true);
  });

  test("an official pack with rules: provenance, products, rules landing and a registry entry", () => {
    const result = scaffoldPack("fixture-promo", options({ kind: "promo", depends: ["speedrunners"], name: "Fixture Promo", rulesPrefix: "FPX" }));
    expect(result.written).toEqual(["spec/data/fixture-promo/pack.json", "spec/data/fixture-promo/README.md", "spec/provenance/fixture-promo.json", "DOCS/rules/fixture-promo.md", "spec/knowledge/taxonomy.json", "DOCS/registry.json"]);
    expect(read(root, "spec/data/fixture-promo/pack.json")).toMatchObject({ kind: "promo", products: ["fixture-promo-2020-en"], rules: { prefix: "FPX", transcripts: [] }, files: {} });
    expect(read<unknown>(root, "spec/provenance/fixture-promo.json")).toEqual({ status: "cataloged", files: {}, records: {} });
    expect(readFileSync(join(root, "DOCS/rules/fixture-promo.md"), "utf8").split("\n")[0]).toBe("# Fixture Promo rules");
    const registryText = readFileSync(join(root, "DOCS/registry.json"), "utf8");
    expect(registryText).toBe(`${JSON.stringify(JSON.parse(registryText), null, 2)}\n`);
    expect(JSON.parse(registryText).documents.at(-1)).toEqual({ id: "rules-fixture-promo", path: "DOCS/rules/fixture-promo.md", title: "Fixture Promo rules", class: "ruleset", canonical: true, owner: "rules", authority: "derived", relatedArtifacts: ["spec/data/fixture-promo/pack.json", "spec/provenance/fixture-promo.json"] });
    expect(result.notes).toContain("spec/ingest/fixture-promo.recipe.json is missing; a catalogued game needs an ingest recipe");
  });

  test("refuses before writing anything", () => {
    const taxonomy = readFileSync(join(root, "spec/knowledge/taxonomy.json"), "utf8");
    const refuse = (argv: string[], message: string, code = 2) => {
      const run = quiet(argv);
      expect(run).toEqual({ code, lines: [`error: ${message}`] });
    };
    refuse(["pack", "speedrunners", "--kind", "base"], "spec/data/speedrunners/ already exists; refusing to overwrite", 1);
    refuse(["pack", "Neon", "--kind", "homebrew"], "pack id Neon must be lowercase kebab-case (^[a-z][a-z0-9]*(-[a-z0-9]+)*$)");
    refuse(["pack", "neon-heist"], "pack needs --kind base|expansion|promo|homebrew|library");
    refuse(["pack", "neon-heist", "--kind", "homebrew", "--depends", "speedrunners,nowhere"], "unknown dependency nowhere; existing packs: shared, speedrunners");
    refuse(["pack", "neon-heist", "--kind", "homebrew", "--depends", "speedrunners", "--rules-prefix", "NH"], "a homebrew pack has no rules; drop --rules-prefix");
    refuse(["pack", "fixture-promo", "--kind", "promo", "--depends", "speedrunners", "--rules-prefix", "SR"], "rules prefix SR is already used by pack speedrunners; choose another");
    refuse(["pack", "uncatalogued", "--kind", "expansion", "--depends", "speedrunners"], "an expansion pack must be a game in DOCS/artifacts/source-catalog.json; catalog uncatalogued's source artifacts first (DOCS/artifacts/ingestion.md)", 1);
    refuse(["pack", "fixture-promo", "--kind", "homebrew", "--depends", "speedrunners"], "fixture-promo is a game in DOCS/artifacts/source-catalog.json; a homebrew pack has no printed sources, so choose another id or kind", 1);
    refuse(["pack", "neon-heist", "--kind"], "--kind needs a value");
    expect(existsSync(join(root, "spec/data/neon-heist"))).toBe(false);
    expect(existsSync(join(root, "spec/data/fixture-promo"))).toBe(false);
    expect(readFileSync(join(root, "spec/knowledge/taxonomy.json"), "utf8")).toBe(taxonomy);
  });

  test("refuses a path git ignores", () => {
    if (spawnSync("git", ["init", "-q", root]).status !== 0) return;
    write(root, ".gitignore", "spec/data/ignored-pack/\n");
    expect(() => scaffoldPack("ignored-pack", options({ kind: "homebrew", depends: ["speedrunners"] }))).toThrow("git ignores spec/data/ignored-pack/pack.json, spec/data/ignored-pack/README.md");
    expect(existsSync(join(root, "spec/data/ignored-pack"))).toBe(false);
  });

  test("taxonomy insertion keeps the layout, handles a last element, and aborts unless exactly one tag appears", () => {
    const last = '{\n  "tags": [\n    { "tag": "game:a", "description": "A." }\n  ]\n}\n';
    expect(insertGameTag(last, "b", "B.")).toBe('{\n  "tags": [\n    { "tag": "game:a", "description": "A." },\n    { "tag": "game:b", "description": "B." }\n  ]\n}\n');
    expect(() => insertGameTag('{ "tags": [{ "tag": "game:a", "description": "A." }] }\n', "b", "B.")).toThrow(/would add .*not exactly game:b; add it by hand. Edited lines:/);
    expect(() => insertGameTag('{ "tags": [] }\n', "b", "B.")).toThrow('has no "tag": "game:…" line');
  });
});

describe("pack-file", () => {
  test("declares the collection in canonical order with its pinned schema and a provenance entry", () => {
    const pack = read(root, "spec/data/speedrunners/pack.json");
    delete pack.files.blocks;
    write(root, "spec/data/speedrunners/pack.json", pack);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    const run = quiet(["pack-file", "speedrunners", "blocks"]);
    expect(run.code).toBe(0);
    expect(run.lines).toContain("  - [ ] bun tools/check-task.ts pack-file:speedrunners/blocks");
    const text = readFileSync(join(root, "spec/data/speedrunners/pack.json"), "utf8");
    expect(Object.keys(JSON.parse(text).files)).toEqual(["blocks", "pawns"]);
    expect(decodePack("speedrunners", text).files.blocks).toEqual({ path: "blocks.json", schema: "spec/schema/block.schema.json" });
    expect(read<unknown>(root, "spec/data/speedrunners/blocks.json")).toEqual({ $comment: "Speedrunners blocks, declared by bun tools/scaffold.ts pack-file (schema spec/schema/block.schema.json). See DOCS/content-packs.md.", blocks: [] });
    expect(read(root, "spec/provenance/speedrunners.json").files["data/speedrunners/blocks.json"]).toEqual({ candidateSources: [BLOCKS], note: "File declared by bun tools/scaffold.ts pack-file; no record transcribed yet." });
  });

  test("a modes file, then a refused mode file; a library takes only behaviours", () => {
    expect(scaffoldPackFile("speedrunners", "modes", options()).written).toEqual(["spec/data/speedrunners/modes.json", "spec/data/speedrunners/pack.json", "spec/provenance/speedrunners.json"]);
    expect(read(root, "spec/data/speedrunners/modes.json").modes).toEqual([]);
    expect(read(root, "spec/provenance/speedrunners.json").files["data/speedrunners/modes.json"]).toEqual({ note: "File declared by bun tools/scaffold.ts pack-file; no record transcribed yet." });
    expect(() => scaffoldPackFile("speedrunners", "mode", options())).toThrow("pack speedrunners declares a modes file; add the mode there instead of a mode file");
    expect(() => scaffoldPackFile("speedrunners", "blocks", options())).toThrow("pack speedrunners already declares its blocks file (spec/data/speedrunners/blocks.json)");
    expect(() => scaffoldPackFile("shared", "blocks", options())).toThrow("library pack shared may declare only a behaviours file; put blocks in a playable pack");
    expect(quiet(["pack-file", "nowhere", "blocks"]).code).toBe(2);
    expect(quiet(["pack-file", "speedrunners", "tiles"]).lines).toEqual(["error: unknown collection tiles; one of behaviours, blocks, pawns, cards, mode, controlCards, threats, missions, modes"]);
    expect(quiet(["pack-file", "speedrunners"]).lines).toEqual(["error: pack-file needs a pack id and a collection"]);
  });

  test("an existing undeclared file at the target is adopted as is; a file of another shape is refused", () => {
    write(root, "spec/data/speedrunners/action-cards.json", { cards: "nope" });
    expect(() => scaffoldPackFile("speedrunners", "cards", options())).toThrow('spec/data/speedrunners/action-cards.json already exists but is not a cards file (an object with a "cards" array); fix or remove it, then rerun');
    writeFileSync(join(root, "spec/data/speedrunners/action-cards.json"), "{ nope");
    expect(() => scaffoldPackFile("speedrunners", "cards", options())).toThrow("spec/data/speedrunners/action-cards.json already exists but is not JSON; fix or remove it, then rerun");
    expect(read(root, "spec/data/speedrunners/pack.json").files.cards).toBeUndefined();
    const cards = `${JSON.stringify({ cards: [{ id: "kept" }] })}\n`;
    writeFileSync(join(root, "spec/data/speedrunners/action-cards.json"), cards);
    const result = scaffoldPackFile("speedrunners", "cards", options());
    expect(result.written).toEqual(["spec/data/speedrunners/pack.json", "spec/provenance/speedrunners.json"]);
    expect(result.notes[0]).toBe("spec/data/speedrunners/action-cards.json already existed and was declared as is (1 record); validate-spec checks it against spec/schema/action-card.schema.json");
    expect(readFileSync(join(root, "spec/data/speedrunners/action-cards.json"), "utf8")).toBe(cards);
    expect(read(root, "spec/data/speedrunners/pack.json").files.cards).toEqual({ path: "action-cards.json", schema: "spec/schema/action-card.schema.json" });
    expect(read(root, "spec/provenance/speedrunners.json").files["data/speedrunners/action-cards.json"].note).toBe("File declared by bun tools/scaffold.ts pack-file over an existing file; review its records' provenance.");
  });

  test("hand-formatted pack.json and provenance keep their layout: one inserted member each", () => {
    const pack = read(root, "spec/data/speedrunners/pack.json");
    const lines = JSON.stringify({ ...pack, files: {} }, null, 2).split("\n");
    const filesLine = lines.findIndex((line) => line.startsWith('  "files": {}'));
    lines.splice(filesLine, 1, '  "files": {', '    "pawns":    { "path": "pawns.json",    "schema": "spec/schema/pawn.schema.json" },', '    "missions": { "path": "missions.json", "schema": "spec/schema/mission-card.schema.json" }', `  }${lines[filesLine]!.endsWith(",") ? "," : ""}`);
    const packText = `${lines.join("\n")}\n`;
    writeFileSync(join(root, "spec/data/speedrunners/pack.json"), packText);
    write(root, "spec/data/speedrunners/missions.json", { missions: [] });
    const provenanceText = '{\n  "status": "cataloged",\n  "files": {\n    "data/speedrunners/pawns.json": {\n      "note": "pp. 26\\u201334"\n    }\n  },\n  "records": {}\n}\n';
    writeFileSync(join(root, "spec/provenance/speedrunners.json"), provenanceText);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    const result = scaffoldPackFile("speedrunners", "blocks", options());
    expect(result.notes.some((note) => note.includes("re-serialized"))).toBe(false);
    const packAfter = readFileSync(join(root, "spec/data/speedrunners/pack.json"), "utf8").split("\n");
    expect(packAfter.filter((line) => !packText.split("\n").includes(line))).toEqual(['    "blocks":   { "path": "blocks.json",   "schema": "spec/schema/block.schema.json" },']);
    expect(Object.keys(read(root, "spec/data/speedrunners/pack.json").files)).toEqual(["blocks", "pawns", "missions"]);
    const provenanceAfter = readFileSync(join(root, "spec/provenance/speedrunners.json"), "utf8");
    expect(provenanceAfter).toContain('"note": "pp. 26\\u201334"\n    },\n    "data/speedrunners/blocks.json": {\n      "candidateSources": [');
    expect(provenanceAfter.startsWith('{\n  "status": "cataloged",\n  "files": {\n    "data/speedrunners/pawns.json": {\n      "note": "pp. 26\\u201334"\n    },')).toBe(true);
    // A layout insertMember does not recognise falls back to JSON.stringify and says so.
    expect(insertMember('{ "files": { "a": {} } }\n', "files", "b", {}, new Set(), { files: { a: {}, b: {} } })).toBeNull();
    writeFileSync(join(root, "spec/data/speedrunners/pack.json"), JSON.stringify(read(root, "spec/data/speedrunners/pack.json")));
    expect(scaffoldPackFile("speedrunners", "modes", options()).notes).toContain("spec/data/speedrunners/pack.json was re-serialized with JSON.stringify (its layout was not recognised); review the whitespace and escape changes");
  });

  test("check-task is a next step only for a recipe target, which is the only pack-file that is a queue item", () => {
    expect(scaffoldPackFile("speedrunners", "modes", options()).next.at(-1)).toBe("bun tools/packs.ts check");
    const pack = read(root, "spec/data/speedrunners/pack.json");
    delete pack.files.blocks;
    write(root, "spec/data/speedrunners/pack.json", pack);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    expect(scaffoldPackFile("speedrunners", "blocks", options()).next.at(-1)).toBe("bun tools/check-task.ts pack-file:speedrunners/blocks");
  });

  test("a mode file is allowed only without mode or modes, and holds placeholders", () => {
    const result = scaffoldPackFile("speedrunners", "mode", options());
    const mode = read(root, "spec/data/speedrunners/mode.json");
    expect(mode).toMatchObject({ id: "speedrunners", name: "TODO(scaffold): mode name" });
    expect(result.notes).toContain("spec/data/speedrunners/mode.json holds TODO(scaffold) values, so validate-spec fails until they are replaced");
    expect(() => scaffoldPackFile("speedrunners", "modes", options())).not.toThrow();
  });

  test("a behaviours file holds one example behaviour named for the pack", () => {
    const result = scaffoldPackFile("shared", "behaviours", options());
    expect(result.written).toEqual(["spec/data/shared/behaviours.json", "spec/data/shared/pack.json"]);
    const behaviours = read(root, "spec/data/shared/behaviours.json").behaviours;
    expect(behaviours.map((behaviour: { id: string }) => behaviour.id)).toEqual(["shared-example"]);
    expect(behaviours[0]).toMatchObject({ provisional: true, surfaces: ["block"] });
    expect(behaviours[0].rules).toBeUndefined();
  });

  test("an official pack without its provenance file is refused", () => {
    rmSync(join(root, "spec/provenance/speedrunners.json"));
    expect(() => scaffoldPackFile("speedrunners", "modes", options())).toThrow("spec/provenance/speedrunners.json is missing; a base pack needs provenance");
    expect(existsSync(join(root, "spec/data/speedrunners/modes.json"))).toBe(false);
  });
});
