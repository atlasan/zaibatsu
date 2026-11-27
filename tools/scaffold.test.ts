import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { homedir } from "node:os";
import { repoRoot } from "./ingest-lib.ts";
import { applyPatch, type EditorPatch } from "./promote.ts";
import { main, scaffoldGolden, scaffoldRecord, slugify } from "./scaffold.ts";
import { BLOCKS, centralCore, makeFixture, read, write } from "./task-fixture.ts";
import { buildQueue, loadItems } from "./task-lib.ts";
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

test("loadItems reads the fixture queue the scaffold uses", () => {
  expect(loadItems(root).some((item) => item.id === ID)).toBe(true);
});
