import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadDefault, loadGameData, loadThreats } from "./index.ts";

/** The part of spec/validation/manifest.json the temp repo needs: entries are keyed by pack (v2, written since
 *  T-DATA-036) or by expansion (v1, the frozen corpus). Mirrors validationManifestFixture in content_test.go. */
type ValidationManifest = {
  manifestVersion: number;
  entries: Array<{
    pack?: string;
    expansion?: string;
    files: Array<{ path: string }>;
  }>;
};

const tempRoots: string[] = [];

function repoRoot(): string {
  return join(import.meta.dir, "..", "..", "..", "..");
}

/** Copies the canonical manifest and every file of the pack's entry (keyed as the manifest version says) into a
 *  temporary repository. Mirrors copyValidatedSpecFixture in content_test.go. */
function createTempRepo(pack: string): string {
  const target = join(tmpdir(), `zaibatsu-ts-data-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const root = repoRoot();
  const manifestPath = join(root, "spec", "validation", "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as ValidationManifest;
  const entry = manifest.entries.find((item) => (manifest.manifestVersion === 2 ? item.pack : item.expansion) === pack);
  if (!entry) throw new Error(`manifest v${manifest.manifestVersion} has no entry for ${pack}`);
  mkdirSync(join(target, "spec", "validation"), { recursive: true });
  cpSync(manifestPath, join(target, "spec", "validation", "manifest.json"));
  for (const file of entry.files) {
    const from = join(root, ...file.path.split("/"));
    const to = join(target, ...file.path.split("/"));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  }
  tempRoots.push(target);
  return target;
}

afterEach(() => {
  while (tempRoots.length) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

test("loadDefault uses the validated spec bundle", () => {
  const data = loadDefault("speedrunners");
  expect(data.blocks.length).toBeGreaterThan(0);
  expect(data.mode.id).toBe("speedrunners");
});

test("loadGameData rejects stale validated spec content", () => {
  const tempRoot = createTempRepo("speedrunners");
  const blocksPath = join(tempRoot, "spec", "data", "speedrunners", "blocks.json");
  writeFileSync(blocksPath, `${readFileSync(blocksPath, "utf8")}\n`);
  expect(() => loadGameData(join(tempRoot, "spec", "data"), "speedrunners")).toThrow(/spec validation manifest is stale/);
});

test("validated Shadowraiders sidecar loads the printed Guard combat faces", () => {
 const guard = loadThreats("shadowraiders").find(t => t.id === "guard")!;
 expect(guard.attackDie).toBe(5);
 expect(guard.defense?.filter(d => d.shielded).map(d => d.value)).toEqual([1,2,3,4]);
});

test("the loader keeps an open pack id in expansion", () => {
  // Mirrors TestLoadKeepsOpenPackIDInExpansion: Expansion is an open pack id (T-DATA-032). A validated bundle whose
  // first block, pawn and control card name a pack other than the two official ones loads unchanged.
  const packId = "neon-heist";
  const canonical = loadDefault("speedrunners");
  for (const [path, collection] of [
    ["spec/data/speedrunners/blocks.json", "blocks"],
    ["spec/data/speedrunners/pawns.json", "pawns"],
    ["spec/data/speedrunners/control-cards.json", "controlCards"],
  ] as const) {
    const tempRoot = createTempRepo("speedrunners");
    const target = join(tempRoot, ...path.split("/"));
    const value = JSON.parse(readFileSync(target, "utf8")) as Record<string, Array<Record<string, unknown>>>;
    value[collection]![0]!.expansion = packId;
    const content = `${JSON.stringify(value, null, 2)}\n`;
    writeFileSync(target, content);
    const manifestPath = join(tempRoot, "spec", "validation", "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { entries: Array<{ files: Array<{ path: string; sha256: string }> }> };
    for (const entry of manifest.entries) for (const file of entry.files) if (file.path === path) file.sha256 = createHash("sha256").update(content).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const got = loadGameData(join(tempRoot, "spec", "data"), "speedrunners");
    const records = got[collection] as Array<{ expansion: string }>;
    expect(records[0]!.expansion).toBe(packId);
    records[0]!.expansion = (canonical[collection] as Array<{ expansion: string }>)[0]!.expansion;
    expect(records).toEqual(canonical[collection] as Array<{ expansion: string }>);
  }
});
