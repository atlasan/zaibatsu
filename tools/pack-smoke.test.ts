// Phase 6 rehearsal (T-DATA-039): a homebrew pack built only with the Phase 3 tools, on a temporary copy of the
// repository's spec data, rules docs and source catalog. T-DATA-042 repeated these steps on the real tree, so the
// copy leaves out the real spec/data/neon-heist/ and the rehearsal scaffolds it again from scratch (the taxonomy
// already holds game:neon-heist, which the scaffold keeps as the one tag).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadGameData } from "../impl/ts/src/data/index.ts";
import { repoRoot } from "./ingest-lib.ts";
import { behaviourErrors } from "./ops-lib.ts";
import { manifestEntries, packContext, packErrors, readPackRegistry, rootReader } from "./pack-lib.ts";
import { main as scaffold } from "./scaffold.ts";
import { main as packs } from "./packs.ts";

let root: string;
const read = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
const write = (path: string, value: unknown) => writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);
const run = (tool: typeof scaffold, argv: string[]) => {
  const lines: string[] = [];
  const code = tool(argv, root, (line) => lines.push(line), (line) => lines.push(line));
  return { code, lines };
};
const allPackErrors = (): string[] => {
  const registry = readPackRegistry(root);
  const ctx = packContext(root);
  return [...registry.errors, ...packErrors(root, registry, ctx, "structure"), ...packErrors(root, registry, ctx, "records"), ...packErrors(root, registry, ctx, "materialization")];
};
const canonicalBlocks = (JSON.parse(readFileSync(join(repoRoot, "spec/data/speedrunners/blocks.json"), "utf8")).blocks as Array<{ id: string }>).length;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "zaibatsu-pack-smoke-"));
  cpSync(join(repoRoot, "spec"), join(root, "spec"), { recursive: true, filter: (path) => !["spec/fixtures", "spec/assets", "spec/data/neon-heist"].some((skipped) => path.startsWith(join(repoRoot, skipped))) });
  for (const path of ["DOCS/rules", "DOCS/artifacts/source-catalog.json", "DOCS/registry.json"]) cpSync(join(repoRoot, path), join(root, path), { recursive: true });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("pack smoke: scaffold a homebrew pack, extend a block, add a mode, check it and load it", () => {
  expect(allPackErrors()).toEqual([]);
  // 1. A homebrew pack on top of Speedrunners.
  expect(run(scaffold, ["pack", "neon-heist", "--kind", "homebrew", "--depends", "speedrunners"]).code).toBe(0);
  expect(read("spec/knowledge/taxonomy.json").tags.filter((tag: { tag: string }) => tag.tag === "game:neon-heist")).toHaveLength(1);
  // 2. Its modes file, and a behaviours file whose example behaviour passes the behaviour checks.
  expect(run(scaffold, ["pack-file", "neon-heist", "modes"]).code).toBe(0);
  expect(run(scaffold, ["pack-file", "neon-heist", "behaviours"]).code).toBe(0);
  expect(behaviourErrors(rootReader(root), readPackRegistry(root))).toEqual([]);
  // 3. One extend and one mode (the T-DATA-042 content).
  const pack = read("spec/data/neon-heist/pack.json");
  pack.defaultMode = "neon-heist-run";
  pack.patches = [{ op: "extend", collection: "blocks", target: "data-haven", id: "neon-heist-data-vault", set: { name: "Neon Heist Data Vault", assetRefs: null, provisional: true }, note: "Demo variant proving packs need no engine change." }];
  write("spec/data/neon-heist/pack.json", pack);
  const modes = read("spec/data/neon-heist/modes.json");
  modes.modes.push({
    id: "neon-heist-run", name: "Neon Heist run", expansions: ["speedrunners", "neon-heist"], players: { min: 2, max: 4 },
    controlMarkers: { 2: 10, 3: 8, 4: 6, default: 8 }, maxHandSize: 5, startingHand: [3, 4, 5, 5], win: ["all-control-markers-placed"], lose: [],
    bonusCounterSupply: 24, provisional: true,
  });
  write("spec/data/neon-heist/modes.json", modes);
  // 4. Every pack check passes, and the CLI agrees.
  expect(allPackErrors()).toEqual([]);
  expect(run(packs, ["check"])).toEqual({ code: 0, lines: ["4 packs, no pack errors"] });
  expect(run(packs, ["where", "block/neon-heist-data-vault"]).lines).toEqual(["neon-heist: spec/data/neon-heist/pack.json patches[0] (extend of blocks data-haven)"]);
  // 5. A v2 manifest, as validate-spec writes it.
  const registry = readPackRegistry(root);
  const entries = manifestEntries(root, registry, 2);
  expect(entries.map((entry) => entry.pack)).toEqual(["neon-heist", "shadowraiders", "shared", "speedrunners"]);
  expect(entries[0]!.files.map((file) => file.path)).toEqual(expect.arrayContaining(["spec/data/neon-heist/pack.json", "spec/data/neon-heist/modes.json", "spec/data/neon-heist/behaviours.json", "spec/data/speedrunners/blocks.json"]));
  write("spec/validation/manifest.json", { manifestVersion: 2, generatedBy: "tools/validate-spec.ts", entries });
  expect(run(packs, ["closure", "neon-heist"]).lines[0]).toBe("load order: shared -> speedrunners -> neon-heist");
  // 6. The homebrew mode plays the extend result; official play never sees it.
  const data = loadGameData(join(root, "spec/data"), "neon-heist", "neon-heist-run");
  expect(data.mode.id).toBe("neon-heist-run");
  expect(data.blocks).toHaveLength(canonicalBlocks + 1);
  expect(data.blocks.find((block) => block.id === "neon-heist-data-vault")).toMatchObject({ name: "Neon Heist Data Vault", expansion: "neon-heist", provisional: true });
  expect(loadGameData(join(root, "spec/data"), "neon-heist").mode.id).toBe("neon-heist-run");
  for (const official of [loadGameData(join(root, "spec/data"), "speedrunners"), loadGameData(join(root, "spec/data"), "neon-heist", "speedrunners-quick-match")]) {
    expect(official.blocks.some((block) => block.id.startsWith("neon-heist-"))).toBe(false);
    expect(official.blocks).toHaveLength(canonicalBlocks);
  }
});
