import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { homedir } from "node:os";
import { repoRoot } from "./ingest-lib.ts";
import { applyPatch, type EditorPatch } from "./promote.ts";
import { OPS_INDEX_PATH, goOpStub, main, nodeParamNames, scaffoldGolden, scaffoldOp, scaffoldRecord, slugify, tsOpStub } from "./scaffold.ts";
import { BLOCKS, FIXTURE_OPS_INDEX, addOps, centralCore, makeFixture, read, write } from "./task-fixture.ts";
import { OPS_PATH, buildQueue, loadItems } from "./task-lib.ts";
import { writeQueue } from "./work-queue.ts";

let root: string;
beforeEach(() => { root = makeFixture("zaibatsu-scaffold-"); writeQueue(root); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const options = (extra: { force?: boolean; rule?: string } = {}) => ({ root, force: false, ...extra });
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

  test("an absent target file blocks the item, so no patch is written", () => {
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    writeQueue(root);
    expect(() => scaffoldRecord(`import-record:${BLOCKS}-p01-c03`, options())).toThrow(`import-record:${BLOCKS}-p01-c03 is blocked by target-file:spec/data/speedrunners/blocks.json`);
    expect(existsSync(join(root, `tmp/patches/${BLOCKS}-p01-c03.patch.json`))).toBe(false);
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
