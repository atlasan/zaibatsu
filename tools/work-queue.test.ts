import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";
import { schemaErrors, type Schema } from "./schema-lib.ts";
import { BLOCKS, MODULE, addOps, addVision, makeFixture, read, write } from "./task-fixture.ts";
import { PACK_COLLECTIONS } from "../impl/ts/src/data/packs.ts";
import { OPS_PATH, PRODUCERS, QUEUE_PATH, buildQueue, citedTaskIds, gateMarkers, loadItems, missingGuides, nextItem, packFileId, serializeQueue, splitSources, type QueueItem } from "./task-lib.ts";
import { checkQueue, main } from "./work-queue.ts";

let root: string;
beforeEach(() => { root = makeFixture(); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

const items = (): Map<string, QueueItem> => new Map(buildQueue(root).items.map((item) => [item.id, item]));
const quiet = { out: [] as string[], err: [] as string[] };
const run = (argv: string[]) => { quiet.out = []; quiet.err = []; return main(argv, root, (line) => quiet.out.push(line), (line) => quiet.err.push(line)); };

describe("generation", () => {
  test("two runs are byte-identical, sorted by priority then id, and schema-valid", () => {
    expect(run([])).toBe(0);
    const first = readFileSync(join(root, QUEUE_PATH), "utf8");
    expect(run([])).toBe(0);
    expect(readFileSync(join(root, QUEUE_PATH), "utf8")).toBe(first);
    const queue = JSON.parse(first);
    expect(schemaErrors(queue, read<Schema>(root, "spec/schema/work-queue.schema.json"))).toEqual([]);
    const order = queue.items.map((item: QueueItem) => [item.priority, item.id]);
    expect(order).toEqual([...order].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)));
    expect(first).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
    expect(queue.inputs.map((input: { path: string }) => input.path)).toEqual([
      "DOCS/artifacts/source-catalog.json", "DOCS/registry.json", MODULE, "spec/data/shared/pack.json", "spec/data/speedrunners/blocks.json",
      "spec/data/speedrunners/pack.json", "spec/data/speedrunners/pawns.json", "spec/ingest/speedrunners.recipe.json", "spec/knowledge/coverage.json",
      "spec/provenance/speedrunners.json",
    ]);
    expect(queue.counts.byStatus).toEqual({ blocked: 5, open: 8 });
    expect(run(["--check"])).toBe(0);
  });

  test("--check reports a stale input, a schema violation and a missing file", () => {
    expect(checkQueue(root)).toEqual([`${QUEUE_PATH} is missing; run bun tools/work-queue.ts`]);
    run([]);
    const coverage = read(root, "spec/knowledge/coverage.json");
    coverage.entries.pop();
    write(root, "spec/knowledge/coverage.json", coverage);
    expect(checkQueue(root)).toEqual([`${QUEUE_PATH} is stale (changed spec/knowledge/coverage.json); run bun tools/work-queue.ts`]);
    expect(run(["--check"])).toBe(1);
    run([]);
    const queue = read(root, QUEUE_PATH);
    queue.items[0].status = "done";
    write(root, QUEUE_PATH, queue);
    expect(checkQueue(root).join("\n")).toContain('$.items[0].status must be one of "open", "blocked"');
  });

  test("--check requires every item game to be a content pack", () => {
    // T-DATA-032: the schema accepts any pack-id-shaped game; the open set is spec/data/*/pack.json.
    run([]);
    const queue = read(root, QUEUE_PATH);
    const id = queue.items[0].id;
    queue.items[0].game = "neon-heist";
    queue.items[0].refs.rule = "NHX-HEIST-001"; // rule prefixes are open too: [A-Z]{2,4}
    write(root, QUEUE_PATH, queue);
    const problems = checkQueue(root);
    expect(problems.join("\n")).not.toContain("$.items[0].refs.rule");
    expect(problems).toContain(`${QUEUE_PATH}: $.items[0] (${id}) has game neon-heist, which is not a content pack; every game is a spec/data/<pack>/ directory with a pack.json`);
    expect(problems.join("\n")).not.toContain("$.items[0].game");
    write(root, "spec/data/neon-heist/pack.json", { packVersion: 1, id: "neon-heist", name: "Neon Heist", kind: "homebrew", dependsOn: ["speedrunners"], files: {} });
    expect(checkQueue(root).join("\n")).not.toContain("which is not a content pack");
    queue.items[0].game = "Neon Heist";
    write(root, QUEUE_PATH, queue);
    expect(checkQueue(root).join("\n")).toContain("$.items[0].game");
  });

  test("the tracked queue never contains live items", () => {
    addVision(root);
    expect(buildQueue(root).items.some((item) => item.type === "review-candidate" || item.type === "fix-drift")).toBe(false);
  });
});

describe("content packs (T-DATA-037)", () => {
  const SP_PACK = "spec/data/speedrunners/pack.json";
  const editPack = (path: string, edit: (pack: Record<string, any>) => void): void => {
    const pack = read(root, path);
    edit(pack);
    write(root, path, pack);
  };

  test("every pack.json is a queue input, so editing a descriptor makes the queue stale", () => {
    run([]);
    editPack(SP_PACK, (pack) => { pack.description = "Edited."; });
    expect(checkQueue(root)).toEqual([`${QUEUE_PATH} is stale (changed ${SP_PACK}); run bun tools/work-queue.ts`]);
  });

  test("verify-record reads only declared files and skips homebrew and library packs", () => {
    // An undeclared file is not a data file: no input, no items.
    write(root, "spec/data/speedrunners/stray.json", { pawns: [{ id: "stray", name: "Stray", provisional: true }] });
    // A homebrew pack's provisional records get no verify items, and its data files are not inputs.
    write(root, "spec/data/neon-heist/pack.json", { packVersion: 1, id: "neon-heist", name: "Neon Heist", kind: "homebrew", dependsOn: ["speedrunners"], defaultMode: "neon-heist-run",
      files: { pawns: { path: "pawns.json", schema: "spec/schema/pawn.schema.json" } } });
    write(root, "spec/data/neon-heist/pawns.json", { pawns: [{ id: "neon-heist-ghost", name: "Ghost", provisional: true }] });
    // A library pack's declared files are inputs, but hold no records to verify.
    editPack("spec/data/shared/pack.json", (pack) => { pack.files = { pawns: { path: "pawns.json", schema: "spec/schema/pawn.schema.json" } }; });
    write(root, "spec/data/shared/pawns.json", { pawns: [{ id: "shared-ghost", name: "Shared ghost", provisional: true }] });
    const queue = buildQueue(root);
    const inputs = queue.inputs.map((input) => input.path);
    expect(inputs).toEqual(expect.arrayContaining(["spec/data/neon-heist/pack.json", "spec/data/shared/pawns.json"]));
    expect(inputs).not.toContain("spec/data/neon-heist/pawns.json");
    expect(inputs).not.toContain("spec/data/speedrunners/stray.json");
    expect(queue.items.filter((item) => item.type === "verify-record").map((item) => item.id)).toEqual(["verify-record:block/alpha", "verify-record:pawn/gamma"]);
  });

  test("verify-record follows the declared file name and reads a provisional single mode file", () => {
    editPack(SP_PACK, (pack) => {
      pack.files.pawns.path = "runners.json";
      pack.files.mode = { path: "mode.json", schema: "spec/schema/mode.schema.json" };
    });
    write(root, "spec/data/speedrunners/runners.json", read(root, "spec/data/speedrunners/pawns.json"));
    rmSync(join(root, "spec/data/speedrunners/pawns.json"));
    write(root, "spec/data/speedrunners/mode.json", { id: "speedrunners", name: "Speedrunners", provisional: true });
    const all = items();
    expect(all.get("verify-record:pawn/gamma")).toMatchObject({ lane: "spec/data/speedrunners/runners.json" });
    expect(all.get("verify-record:mode/speedrunners")).toMatchObject({ lane: "spec/data/speedrunners/mode.json", refs: { record: "mode/speedrunners" } });
  });

  test("verify-record skips pilots and experimental profiles once the pack's official mode is accepted (ADR-0044)", () => {
    editPack(SP_PACK, (pack) => { pack.files.mode = { path: "mode.json", schema: "spec/schema/mode.schema.json" }; });
    write(root, "spec/data/speedrunners/mode.json", { id: "speedrunners", name: "Speedrunners" });
    const ids = [...items().keys()].filter((id) => id.startsWith("verify-record:"));
    // Alpha cites a printed asset and still needs verification; gamma is an unsourced pilot.
    expect(ids).toEqual(["verify-record:block/alpha"]);
  });

  test("record touches use the pack's declared file: a mode in the mode file resolves there", () => {
    expect(items().get("implement-mode:speedrunners")!.touches[0]).toBe("spec/data/speedrunners/modes.json");
    editPack(SP_PACK, (pack) => { pack.files.mode = { path: "mode.json", schema: "spec/schema/mode.schema.json" }; pack.files.blocks.path = "hexes.json"; });
    write(root, "spec/data/speedrunners/mode.json", { id: "speedrunners", name: "Speedrunners" });
    write(root, "spec/data/speedrunners/hexes.json", read(root, "spec/data/speedrunners/blocks.json"));
    const all = items();
    expect(all.get("implement-mode:speedrunners")!.touches[0]).toBe("spec/data/speedrunners/mode.json");
    expect(all.get(`close-gap:${BLOCKS}-p01-c01`)!.touches[0]).toBe("spec/data/speedrunners/hexes.json");
  });

  test("rule games and op games come from the packs' rules.prefix, which may have three letters", () => {
    addOps(root);
    write(root, "spec/data/neon-heist/pack.json", { packVersion: 1, id: "neon-heist", name: "Neon Heist", kind: "base", dependsOn: ["shared"], files: {}, rules: { prefix: "NEO", transcripts: [] } });
    const module = "DOCS/rules/neon-heist/heists.md";
    const registry = read(root, "DOCS/registry.json");
    registry.documents.push({ id: "neon-rules", path: module, title: "Heists", class: "rule-module", canonical: true, owner: "rules", authority: "derived", relatedArtifacts: [] });
    write(root, "DOCS/registry.json", registry);
    write(root, module, "# Heists\n\n## NEO-HEIST-001 — Crack the vault\n\n- **Source:** `sp-en-rulebook` — p.9, vault.\n\n**Unresolved interpretation — VAULT-CODE:** open.\n");
    const ops = read(root, OPS_PATH);
    ops.ops.find((op: { id: string }) => op.id === "probe-op").rules = ["NEO-HEIST-001"];
    write(root, OPS_PATH, ops);
    const all = items();
    expect(all.get("gate:VAULT-CODE")).toMatchObject({ game: "neon-heist", refs: { rule: "NEO-HEIST-001", module } });
    expect(all.get("implement-op:probe-op")).toMatchObject({ game: "neon-heist", refs: { rule: "NEO-HEIST-001", module } });
  });

  test("rule modules outside a rules pack, foreign prefixes and non-pack games fail loudly", () => {
    editPack(SP_PACK, (pack) => { delete pack.rules; });
    expect(() => buildQueue(root)).toThrow(`rule module ${MODULE} is not inside DOCS/rules/<pack>/ of a content pack with rules.prefix`);
    editPack(SP_PACK, (pack) => { pack.rules = { prefix: "SPR", transcripts: [] }; });
    expect(() => buildQueue(root)).toThrow(`${MODULE}: rule SR-TEST-001 does not carry pack speedrunners's rules.prefix SPR`);
    editPack(SP_PACK, (pack) => { pack.rules = { prefix: "SR", transcripts: [] }; });
    const coverage = read(root, "spec/knowledge/coverage.json");
    coverage.entries.find((entry: { id: string }) => entry.id === "rule/SR-TEST-004").game = "ghost";
    write(root, "spec/knowledge/coverage.json", coverage);
    expect(() => buildQueue(root)).toThrow("work-queue item implement-rule:SR-TEST-004 has game ghost, which is not a content pack; every game is a spec/data/<pack>/ directory with a pack.json");
  });

  test("a spec/data directory without pack.json fails", () => {
    write(root, "spec/data/loose/blocks.json", { blocks: [] });
    expect(() => buildQueue(root)).toThrow("spec/data/loose/ has no pack.json; every directory under spec/data/ is a content pack (DOCS/content-packs.md)");
  });
});

describe("producers", () => {
  test("interpretation gates come from both marker forms in registered modules only", () => {
    const markers = gateMarkers(MODULE, readFileSync(join(root, MODULE), "utf8"));
    expect(markers.map((marker) => [marker.code, marker.cites, marker.rule?.id])).toEqual([["ALPHA-CODE", [], "SR-TEST-001"], ["T-RULES-101", ["T-RULES-101", "T-RULES-102"], "SR-TEST-002"]]);
    const all = items();
    expect(all.get("gate:ALPHA-CODE")).toMatchObject({
      type: "interpretation-gate", priority: 10, status: "open", lane: MODULE, touches: [MODULE, QUEUE_PATH], tasks: ["T-RULES-150"],
      refs: { module: MODULE, rule: "SR-TEST-001", anchor: "sr-test-001-alpha-rule", code: "ALPHA-CODE" },
      sources: [{ artifactId: "sp-en-rulebook", locator: "p.1, alpha." }], acceptance: ["bun tools/validate-docs.ts", "bun tools/work-queue.ts --check"],
      guide: "DOCS/work-queue.md#interpretation-gate",
    });
    expect(all.get("gate:T-RULES-101")).toMatchObject({ refs: { rule: "SR-TEST-002", code: "T-RULES-101" }, tasks: ["T-RULES-101", "T-RULES-102", "T-RULES-900"] });
    expect(all.has("gate:IGNORED-CODE")).toBe(false);
  });

  test("implement-rule links gates from gaps by CODE or naming task id, not inherited citations", () => {
    const all = items();
    expect(all.get("implement-rule:SR-TEST-001")).toMatchObject({ priority: 20, status: "blocked", blockedBy: ["gate:ALPHA-CODE"], lane: "engine", refs: { module: MODULE, anchor: "sr-test-001-alpha-rule", coverage: "rule/SR-TEST-001" } });
    expect(all.get("implement-rule:SR-TEST-002")).toMatchObject({ priority: 30, blockedBy: ["gate:T-RULES-101"], tasks: ["T-RULES-030", "T-RULES-031", "T-RULES-102"] });
    expect(all.get("implement-rule:SR-TEST-004")).toMatchObject({ status: "open", blockedBy: [] });
    expect(all.has("implement-rule:SR-TEST-003")).toBe(false);
    const engine = all.get("implement-rule:SR-TEST-001")!;
    expect(engine.touches).toEqual(expect.arrayContaining(["impl/go/internal/engine", "impl/ts/src/engine", "impl/ts/test", "golden", MODULE, "spec/knowledge/implementation.json", "DOCS/parity.md", "DOCS/rulebook-compatibility-matrix.md", "tasks/BACKLOG.md"]));
    expect(engine.touches).toEqual(expect.arrayContaining(["impl/go/internal/domain", "impl/go/internal/data", "impl/ts/src/domain", "impl/ts/src/data", "spec/data/speedrunners", "spec/schema", "DOCS/domain-model.md", "DOCS/rules/speedrunners", "spec/knowledge/catalog.json", "spec/knowledge/relations.json"]));
    expect(engine.acceptance).toEqual(["bun tools/validate-spec.ts", "bun tools/build-knowledge.ts --check", "bun tools/rules-coverage.ts --check", "bun test", "(cd impl/go && go test ./...)", "(cd impl/ts && bun run typecheck)", "bun tools/validate-docs.ts", "bun tools/work-queue.ts --check"]);
  });

  test("modes, partial assets, review sheets and provisional records", () => {
    const all = items();
    expect(all.get("implement-mode:speedrunners")).toMatchObject({ priority: 40, lane: "engine", refs: { coverage: "mode/speedrunners" } });
    expect(all.get(`close-gap:${BLOCKS}-p01-c01`)).toMatchObject({ priority: 25, lane: "engine", blockedBy: ["gate:T-RULES-101"], refs: { record: "block/alpha", asset: `${BLOCKS}-p01-c01` } });
    expect(all.get(`close-gap:${BLOCKS}-p01-c01`)!.touches).toContain("spec/data/speedrunners/blocks.json");
    expect(all.get("review-component:sp-en-pawns-p01-sheet")).toMatchObject({ priority: 90, status: "open", lane: "spec/knowledge/implementation.json" });
    expect(all.get("verify-record:block/alpha")).toMatchObject({
      priority: 60, lane: "spec/data/speedrunners/blocks.json", blockedBy: ["gate:T-RULES-101"], refs: { record: "block/alpha", coverage: `asset/${BLOCKS}-p01-c01`, asset: `${BLOCKS}-p01-c01` },
      sources: [{ artifactId: BLOCKS, locator: "p.1, cut block c01" }],
      touches: ["spec/data/speedrunners/blocks.json", "spec/provenance/speedrunners.json", "spec/validation/manifest.json", "spec/knowledge/catalog.json", "spec/knowledge/relations.json", QUEUE_PATH],
    });
    expect(all.get("verify-record:block/alpha")!.acceptance).toContain("bun tools/build-knowledge.ts --check");
    expect(all.get("verify-record:pawn/gamma")).toMatchObject({ status: "open", lane: "spec/data/speedrunners/pawns.json", sources: [] });
    expect([...all.keys()].filter((id) => id.startsWith("verify-record:"))).toEqual(["verify-record:block/alpha", "verify-record:pawn/gamma"]);
  });

  test("import-record resolves the recipe target, skips claimed assets and blocks on a missing target", () => {
    const all = items();
    expect(all.get(`import-record:${BLOCKS}-p01-c02`)).toMatchObject({
      priority: 50, status: "open", lane: "spec/data/speedrunners/blocks.json", refs: { artifact: BLOCKS, asset: `${BLOCKS}-p01-c02` },
      touches: ["spec/data/speedrunners/blocks.json", "spec/provenance/speedrunners.json", "spec/validation/manifest.json", "spec/knowledge/implementation.json", "spec/knowledge/coverage.json", "spec/knowledge/catalog.json", "spec/knowledge/relations.json", "DOCS/rulebook-compatibility-matrix.md", "tasks/BACKLOG.md", QUEUE_PATH],
      // No acceptance command needs the git-ignored vision candidates.
      acceptance: ["bun tools/validate-spec.ts", "bun tools/build-knowledge.ts --check", "bun tools/promote.ts drift --game speedrunners --strict", "bun tools/rules-coverage.ts --check", "bun test impl/ts/test/content_inventory.test.ts", "bun tools/work-queue.ts --check"],
    });
    expect(all.has(`import-record:${BLOCKS}-p01-c03`)).toBe(false);
    const blocked = all.get("import-record:sp-en-control-cards-p01-c01")!;
    expect(blocked).toMatchObject({ status: "blocked", blockedBy: ["recipe-target:speedrunners/control-card"], lane: "import-record:sp-en-control-cards-p01-c01" });
    expect(blocked.touches).not.toContain("spec/data/speedrunners/control-cards.json");
  });

  test("a recipe target its pack does not declare gives one pack-file item, which blocks the imports (T-DATA-039)", () => {
    expect([...items().keys()].some((id) => id.startsWith("pack-file:"))).toBe(false);
    const pack = read(root, "spec/data/speedrunners/pack.json");
    delete pack.files.blocks;
    write(root, "spec/data/speedrunners/pack.json", pack);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    // A second profile promoting into the same collection gives no second item.
    const recipe = read(root, "spec/ingest/speedrunners.recipe.json");
    recipe.profiles.push({ ...recipe.profiles[0], role: "blocks-letter" });
    write(root, "spec/ingest/speedrunners.recipe.json", recipe);
    const queue = buildQueue(root);
    const all = new Map(queue.items.map((entry) => [entry.id, entry]));
    expect(packFileId("speedrunners", "blocks")).toBe("pack-file:speedrunners/blocks");
    expect([...all.keys()].filter((id) => id.startsWith("pack-file:"))).toEqual(["pack-file:speedrunners/blocks"]);
    expect(all.get("pack-file:speedrunners/blocks")).toEqual({
      id: "pack-file:speedrunners/blocks", type: "pack-file", title: "Declare the blocks file of pack speedrunners", game: "speedrunners", priority: 45, status: "open",
      refs: { collection: "blocks", pack: "speedrunners" }, sources: [], tasks: [], blockedBy: [],
      touches: ["spec/data/speedrunners/pack.json", "spec/data/speedrunners/blocks.json", "spec/provenance/speedrunners.json", "spec/validation/manifest.json", "spec/knowledge/catalog.json", "spec/knowledge/relations.json", QUEUE_PATH],
      lane: "spec/data/speedrunners/pack.json",
      acceptance: ["bun tools/validate-spec.ts", "bun tools/build-knowledge.ts --check", "bun test impl/ts/src/data", "(cd impl/go && go test ./internal/data)", "bun tools/work-queue.ts --check"],
      guide: "DOCS/work-queue.md#pack-file",
    });
    const blocked = all.get(`import-record:${BLOCKS}-p01-c02`)!;
    expect(blocked).toMatchObject({ status: "blocked", blockedBy: ["pack-file:speedrunners/blocks"], lane: "spec/data/speedrunners/blocks.json" });
    // The blocker is a queue id, so next hands out the declaration and never the blocked import.
    expect(nextItem(queue.items, { game: "speedrunners", type: "import-record" })).toBeNull();
    expect(nextItem(queue.items, { type: "pack-file" })?.id).toBe("pack-file:speedrunners/blocks");
    expect(queue.counts.byType["pack-file"]).toBe(1);
    expect(schemaErrors(queue, read<Schema>(root, "spec/schema/work-queue.schema.json"))).toEqual([]);
    // A target with no recipe at all stays recipe-target:, never pack-file:.
    expect(all.get("import-record:sp-en-control-cards-p01-c01")!.blockedBy).toEqual(["recipe-target:speedrunners/control-card"]);
  });

  test("a recipe target whose collection is not a pack collection fails generation", () => {
    const recipe = read(root, "spec/ingest/speedrunners.recipe.json");
    recipe.profiles[0].target = { ...recipe.profiles[0].target, collection: "tiles" };
    write(root, "spec/ingest/speedrunners.recipe.json", recipe);
    expect(() => buildQueue(root)).toThrow("spec/ingest/speedrunners.recipe.json: blocks-a4 target collection tiles is not a content-pack collection");
  });

  test("the queue schema's refs.collection enum is the pack collection list, and blockedBy no longer takes target-file:", () => {
    const schema = read<Schema>(root, "spec/schema/work-queue.schema.json") as any;
    expect(schema.$defs.item.properties.refs.properties.collection.enum).toEqual([...PACK_COLLECTIONS]);
    expect(schema.$defs.item.properties.type.enum.at(-1)).toBe("pack-file");
    const queue = buildQueue(root);
    const withBlocker = (blocker: string) => schemaErrors({ ...queue, items: [{ ...queue.items[0]!, status: "blocked", blockedBy: [blocker] }] }, schema);
    expect(withBlocker("target-file:spec/data/shadowraiders/blocks.json").join("\n")).toContain("$.items[0].blockedBy[0]");
    expect(withBlocker("tile-file:spec/data/shadowraiders/blocks.json")).not.toEqual([]);
    // Every queue id form (gate:<CODE> for interpretation gates, <type>:<key> otherwise) and both structural forms pass.
    const prefixes = schema.$defs.item.properties.type.enum.map((type: string) => (type === "interpretation-gate" ? "gate" : type));
    for (const blocker of [...prefixes.map((prefix: string) => `${prefix}:x`), "pack-file:shadowraiders/blocks", "recipe-target:speedrunners/control-card", "surface-hook:attach-phase"]) expect(withBlocker(blocker)).toEqual([]);
  });

  test("the blocker asks whether the pack declares the collection, not whether the target file exists", () => {
    // Undeclared but present on disk: still blocked, and the pack-file item is emitted.
    const pack = read(root, "spec/data/speedrunners/pack.json");
    delete pack.files.blocks;
    write(root, "spec/data/speedrunners/pack.json", pack);
    let all = items();
    expect(all.get(`import-record:${BLOCKS}-p01-c02`)).toMatchObject({ status: "blocked", blockedBy: ["pack-file:speedrunners/blocks"] });
    expect(all.has("pack-file:speedrunners/blocks")).toBe(true);
    // Declared but missing on disk: no pack-file item and no blocker (validate-spec reports the missing file).
    pack.files.blocks = { path: "blocks.json", schema: "spec/schema/block.schema.json" };
    write(root, "spec/data/speedrunners/pack.json", pack);
    rmSync(join(root, "spec/data/speedrunners/blocks.json"));
    all = items();
    expect([...all.keys()].some((id) => id.startsWith("pack-file:"))).toBe(false);
    expect(all.get(`import-record:${BLOCKS}-p01-c02`)).toMatchObject({ status: "open", blockedBy: [] });
  });

  test("link-record reports an imported record whose asset claim does not list it", () => {
    expect([...items().keys()].filter((id) => id.startsWith("link-record:"))).toEqual([`link-record:${BLOCKS}-p01-c03`]);
    expect(items().get(`link-record:${BLOCKS}-p01-c03`)).toMatchObject({
      type: "link-record", priority: 55, status: "open", lane: "spec/knowledge/implementation.json", refs: { record: "block/beta", coverage: `asset/${BLOCKS}-p01-c03` },
      acceptance: ["bun tools/rules-coverage.ts --check", "bun tools/work-queue.ts --check"],
    });
    const coverage = read(root, "spec/knowledge/coverage.json");
    coverage.entries.find((entry: { id: string }) => entry.id === `asset/${BLOCKS}-p01-c03`).records = ["block/beta"];
    write(root, "spec/knowledge/coverage.json", coverage);
    expect([...items().keys()].some((id) => id.startsWith("link-record:"))).toBe(false);
  });

  test("verify-record without provenance falls back to its coverage sources", () => {
    const blocks = read(root, "spec/data/speedrunners/blocks.json");
    blocks.blocks[1].provisional = true;
    write(root, "spec/data/speedrunners/blocks.json", blocks);
    const coverage = read(root, "spec/knowledge/coverage.json");
    coverage.entries.find((entry: { id: string }) => entry.id === `asset/${BLOCKS}-p01-c05`).records = ["block/beta"];
    write(root, "spec/knowledge/coverage.json", coverage);
    expect(items().get("verify-record:block/beta")).toMatchObject({ refs: { coverage: `asset/${BLOCKS}-p01-c05` }, sources: [{ artifactId: BLOCKS, locator: `PDF page 1; asset ${BLOCKS}-p01-c05` }] });
  });

  test("coverage-derived sources prefer the implementation claim, else split the Source text per artifact", () => {
    expect(items().get("implement-rule:SR-TEST-002")!.sources).toEqual([{ artifactId: "sp-en-rulebook", locator: "p.1" }]);
    write(root, "spec/knowledge/implementation.json", { implementationVersion: 1, entries: [{ id: "rule/SR-TEST-002", sources: [{ artifactId: "sp-en-rulebook", locator: "p.2" }, { artifactId: "sp-es-rulebook", locator: "p.2" }] }] });
    expect(items().get("implement-rule:SR-TEST-002")!.sources).toEqual([{ artifactId: "sp-en-rulebook", locator: "p.2" }, { artifactId: "sp-es-rulebook", locator: "p.2" }]);
    const text = readFileSync(join(root, MODULE), "utf8").replace("`sp-en-rulebook` — p.1, alpha.", "`sp-en-control-cards` — page 3, cards 2 and 5; `sp-en-rulebook` — p.8, beginning phase; cross-check `sp-es-rulebook`, p.8.");
    write(root, MODULE, text);
    expect(items().get("gate:ALPHA-CODE")!.sources).toEqual([
      { artifactId: "sp-en-control-cards", locator: "page 3, cards 2 and 5" },
      { artifactId: "sp-en-rulebook", locator: "p.8, beginning phase" },
      { artifactId: "sp-es-rulebook", locator: "p.8." },
    ]);
  });

  test("live producers report unclaimed tiles and drifting records from a vision document", () => {
    run([]);
    expect(loadItems(root, { live: true }).filter((item) => item.type === "review-candidate")).toEqual([]);
    addVision(root);
    const live = new Map(loadItems(root, { live: true }).map((item) => [item.id, item]));
    expect(live.get(`review-candidate:${BLOCKS}-p01-c04`)).toMatchObject({ priority: 50, lane: "spec/data/speedrunners/blocks.json", refs: { artifact: BLOCKS, asset: `${BLOCKS}-p01-c04` } });
    expect(live.get(`fix-drift:${BLOCKS}-p01-c01`)).toMatchObject({ priority: 45, refs: { record: "block/alpha" } });
    expect(live.get(`fix-drift:${BLOCKS}-p01-c01`)!.title).toContain("edges");
    expect(live.has("gate:ALPHA-CODE")).toBe(true);
    expect(run(["list", "--live", "--type", "review-candidate"])).toBe(0);
    expect(quiet.out.at(-1)).toBe("1 item(s)");
  });

  test("implement-op: planned ops become items, implemented ops do not, and blockers come from dependsOn, legacy surfaces and gates", () => {
    expect([...items().keys()].some((id) => id.startsWith("implement-op:"))).toBe(false);
    addOps(root);
    const queue = buildQueue(root);
    expect(queue.inputs.map((input) => input.path)).toContain(OPS_PATH);
    const all = new Map(queue.items.map((item) => [item.id, item]));
    expect([...all.keys()].filter((id) => id.startsWith("implement-op:")).sort()).toEqual(["implement-op:alpha-op", "implement-op:beta-op", "implement-op:gamma-port", "implement-op:probe-op"]);
    expect(all.get("implement-op:probe-op")).toMatchObject({
      type: "implement-op", game: "shared", priority: 35, status: "open", blockedBy: [], lane: "op:probe-op", refs: { op: "probe-op" },
      title: "Implement effect op probe-op: Probe the scaffold.", guide: "DOCS/work-queue.md#implement-op",
      touches: [OPS_PATH, "impl/go/internal/engine/op_probe_op.go", "impl/go/internal/engine/op_probe_op_test.go", "impl/ts/src/engine/op-probe-op.ts", "impl/ts/test/op-probe-op.test.ts", "impl/ts/src/engine/ops-index.ts", "golden/op-probe-op.json", "DOCS/parity.md", "DOCS/domain-model.md", "tasks/BACKLOG.md", QUEUE_PATH],
    });
    const acceptance = all.get("implement-op:probe-op")!.acceptance;
    expect(acceptance).toContain("bun test impl/ts/test/ops-catalog.test.ts impl/ts/test/op-probe-op.test.ts");
    expect(acceptance).toContain("(cd impl/go && go test ./internal/engine -run 'TestOpRegistryMatchesCatalog|TestOpCatalogVectors|TestBlockContentValidatorsCoverCatalog|TestOpProbeOp')");
    expect(acceptance.some((command) => command.startsWith("git diff"))).toBe(false);
    expect(acceptance.at(-1)).toBe("bun tools/work-queue.ts --check");
    // dependsOn blocks only on ops that are still planned.
    expect(all.get("implement-op:alpha-op")).toMatchObject({ status: "blocked", blockedBy: ["implement-op:beta-op"], tasks: ["T-DATA-901"], game: "speedrunners" });
    expect(all.get("implement-op:beta-op")).toMatchObject({ blockedBy: ["gate:ALPHA-CODE"], refs: { op: "beta-op", rule: "SR-TEST-001", module: MODULE, anchor: "sr-test-001-alpha-rule" }, sources: [{ artifactId: "sp-en-rulebook", locator: "p.1, alpha." }] });
    const port = all.get("implement-op:gamma-port")!;
    expect(port).toMatchObject({ priority: 73, status: "blocked", blockedBy: ["surface-hook:attach-phase"], lane: "ops:attach-phase", title: "Port attach-phase discard-self onto effect op gamma-port", tasks: ["T-DATA-917"] });
    expect(port.touches).toEqual(expect.arrayContaining(["impl/go/internal/engine/phase_effects.go", "impl/ts/src/engine/phase-effects.ts"]));
    expect(port.acceptance).toContain("git diff --exit-code $(git merge-base HEAD main) -- golden ':(exclude)golden/op-gamma-port.json'");
    // Flipping the surface to the registry clears the surface-hook blocker.
    const catalog = read(root, OPS_PATH);
    catalog.surfaces[0].dispatch = "registry";
    write(root, OPS_PATH, catalog);
    expect(items().get("implement-op:gamma-port")).toMatchObject({ status: "open", blockedBy: [] });
    expect(schemaErrors(buildQueue(root), read<Schema>(root, "spec/schema/work-queue.schema.json"))).toEqual([]);
    // The tracked ops.json is a hashed input: editing it makes the queue stale.
    run([]);
    catalog.ops.find((op: { id: string }) => op.id === "probe-op").status = "implemented";
    write(root, OPS_PATH, catalog);
    expect(checkQueue(root)).toEqual([`${QUEUE_PATH} is stale (changed ${OPS_PATH}); run bun tools/work-queue.ts`]);
    expect(items().has("implement-op:probe-op")).toBe(false);
  });

  test("every registered type has a guide section in the real DOCS/work-queue.md", () => {
    expect(missingGuides(repoRoot)).toEqual([]);
    expect(PRODUCERS.map((producer) => producer.type)).toContain("implement-op");
    expect(new Set(PRODUCERS.map((producer) => producer.type)).size).toBe(PRODUCERS.length);
  });

  test("gate markers fail closed on every malformed variant", () => {
    const module = (marker: string) => `# M\n\n## SR-TEST-004 — Delta\n\n- **Rule:** Delta.\n\n${marker} text.\n`;
    for (const marker of [
      "**Unresolved interpretation — SPAMMER:**", "**Unresolved interpretation:**", "**Unresolved interpretation - FOO-BAR:**",
      "**Unresolved interpretation — FOO-BAR**:", "- **Unresolved interpretation — BETA-CODE:**", "Unresolved interpretation — BETA-CODE:",
      "**Unresolved interpretation (see the backlog):**", "**unresolved interpretation — FOO-BAR:**",
    ]) expect(() => gateMarkers(MODULE, module(marker)), marker).toThrow(new RegExp(`${MODULE}:7: (malformed unresolved interpretation marker|unresolved interpretation (CODE|marker))`));
    expect(gateMarkers(MODULE, module("Text that rejects as an unresolved interpretation."))).toEqual([]);
    for (const header of ["## SR-TEST-004 — Delta remains unresolved\n\n- **Rule:** Delta.", "## SR-TEST-004 — Delta\n\n- **Rule:** Delta remains an unresolved conflict."]) {
      expect(() => gateMarkers(MODULE, `# M\n\n${header}\n\nEvidence.\n`)).toThrow(/SR-TEST-004 is described as unresolved but carries no marker/);
      expect(gateMarkers(MODULE, `# M\n\n${header}\n\n**Unresolved interpretation (T-RULES-014):** evidence.\n`).map((marker) => marker.code)).toEqual(["T-RULES-014"]);
    }
  });

  test("a malformed marker in a registered module fails generation and --check", () => {
    run([]);
    write(root, MODULE, readFileSync(join(root, MODULE), "utf8").replace("**Unresolved interpretation — ALPHA-CODE:**", "**Unresolved interpretation — ALPHA:**"));
    expect(() => buildQueue(root)).toThrow(/fixture\.md:\d+: unresolved interpretation CODE "ALPHA"/);
    expect(() => run([])).toThrow(/must be UPPER-KEBAB/);
  });

  test("a task id as the CODE, and a full-form slash group, name the cited tasks", () => {
    const gap = (text: string) => {
      const coverage = read(root, "spec/knowledge/coverage.json");
      coverage.entries.find((entry: { id: string }) => entry.id === "rule/SR-TEST-004").gaps = [text];
      write(root, "spec/knowledge/coverage.json", coverage);
    };
    gap("T-RULES-777: beta needs a ruling.");
    write(root, MODULE, readFileSync(join(root, MODULE), "utf8").replace("**Unresolved interpretation — ALPHA-CODE:**", "**Unresolved interpretation — T-RULES-777:**"));
    expect(items().get("implement-rule:SR-TEST-004")).toMatchObject({ status: "blocked", blockedBy: ["gate:T-RULES-777"] });
    write(root, MODULE, readFileSync(join(root, MODULE), "utf8").replace("**Unresolved interpretation — T-RULES-777:**", "**Unresolved interpretation — ALPHA-CODE:**").replace("(T-RULES-101/102, inherited T-RULES-900)", "(T-RULES-101/T-RULES-777, inherited T-RULES-900)"));
    expect(gateMarkers(MODULE, readFileSync(join(root, MODULE), "utf8"))[1]!.cites).toEqual(["T-RULES-101", "T-RULES-777"]);
    expect(items().get("implement-rule:SR-TEST-004")).toMatchObject({ status: "blocked", blockedBy: ["gate:T-RULES-101"] });
  });

  test("Source text splits into one source per artifact id", () => {
    expect(splitSources("`sp-en-rulebook` — p.26, last sentence; cross-check `sp-es-rulebook`, p.26, corresponding sentence. Uses `central-core` too.")).toEqual([
      { artifactId: "sp-en-rulebook", locator: "p.26, last sentence" },
      { artifactId: "sp-es-rulebook", locator: "p.26, corresponding sentence. Uses `central-core` too." },
    ]);
    expect(splitSources("no artifact here")).toEqual([]);
  });

  test("cited task ids expand slash groups in order", () => {
    expect(citedTaskIds("T-RULES-030/031 then T-RULES-005/007/008 and T-DATA-002")).toEqual(["T-RULES-030", "T-RULES-031", "T-RULES-005", "T-RULES-007", "T-RULES-008", "T-DATA-002"]);
  });
});

describe("selection", () => {
  test("next honours priority, blockers, filters and busy lanes", () => {
    const queue = buildQueue(root).items;
    expect(nextItem(queue)?.id).toBe("gate:ALPHA-CODE");
    expect(nextItem(queue, { busy: [MODULE] })?.id).toBe("implement-rule:SR-TEST-004");
    expect(nextItem(queue, { busy: [MODULE, "engine"] })?.id).toBe(`import-record:${BLOCKS}-p01-c02`);
    expect(nextItem(queue, { type: "verify-record" })?.id).toBe("verify-record:pawn/gamma");
    expect(nextItem(queue, { type: "implement-rule", busy: ["engine"] })).toBeNull();
    const withoutGate = queue.filter((item) => item.id !== "gate:ALPHA-CODE").map((item) => item.id === "implement-rule:SR-TEST-001" ? { ...item, status: "open" as const } : item);
    expect(nextItem(withoutGate, { busy: [MODULE] })?.id).toBe("implement-rule:SR-TEST-001");
    run([]);
    expect(run(["next", "--busy", `${MODULE},engine`])).toBe(0);
    expect(quiet.out[0]).toContain(`import-record:${BLOCKS}-p01-c02`);
    expect(run(["show", "gate:ALPHA-COD"])).toBe(2);
    expect(quiet.err[0]).toContain("gate:ALPHA-CODE");
  });

  test("unknown --type and --status values are rejected; an unknown --game warns", () => {
    run([]);
    expect(run(["list", "--type", "import-recrod"])).toBe(2);
    expect(quiet.err[0]).toContain("unknown --type import-recrod; valid types: interpretation-gate,");
    expect(run(["next", "--type", "nonsense"])).toBe(2);
    expect(run(["list", "--status", "done"])).toBe(2);
    expect(quiet.err[0]).toBe("error: unknown --status done; valid statuses: open, blocked");
    expect(run(["list", "--game", "speedrunner"])).toBe(0);
    expect(quiet.err[0]).toContain("warning: no item has --game speedrunner; games in the queue: speedrunners");
    expect(run(["list", "--type", "import-record", "--status", "open"])).toBe(0);
    expect(quiet.err).toEqual([]);
  });
});

test("the tracked repository queue is schema-valid and current", () => {
  const queue = buildQueue(repoRoot);
  expect(schemaErrors(queue, JSON.parse(readFileSync(join(repoRoot, "spec/schema/work-queue.schema.json"), "utf8")))).toEqual([]);
  expect(serializeQueue(queue)).toBe(serializeQueue(buildQueue(repoRoot)));
});
