// Guard for play.ts trace checksums (T-DATA-040, phase3 plan risk 14). play.ts deliberately keeps its literal file
// lists: the checksums hash raw file bytes, and deriving them from pack declarations needs a trace-format bump
// (T-DATA-048, with T-DATA-026). This test reads those lists from the play.ts source so a renamed or undeclared data
// file, or a list edit, fails loudly here instead of silently changing every trace checksum.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { packFiles, readPackRegistry } from "../pack-lib.ts";

const repoRoot = resolve(import.meta.dir, "../..");
const source = readFileSync(join(import.meta.dir, "play.ts"), "utf8");
const FROZEN = "spec/fixtures/provisional-v1";

/** Every repository path the statement reads with readFileSync(join(repoRoot, "<dir>", file)) or a literal path. */
function checksumPaths(name: string): string[] {
  const start = source.indexOf(`const ${name} =`);
  if (start < 0) throw new Error(`play.ts no longer defines ${name}; update this guard (T-DATA-048 derives the lists from packs)`);
  const ends = ["\nconst ", "\nfunction "].map((marker) => source.indexOf(marker, start)).filter((index) => index > start);
  const statement = source.slice(start, Math.min(...ends));
  const paths: string[] = [];
  for (const read of statement.matchAll(/readFileSync\(join\(repoRoot, "([^"]+)"(, file)?\)/g)) {
    if (read[2]) {
      const before = statement.slice(0, read.index);
      const files = [...before.slice(before.lastIndexOf("[")).matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
      paths.push(...files.map((file) => `${read[1]}/${file}`));
    } else paths.push(read[1]!);
  }
  return paths;
}

describe("play.ts checksum files (T-DATA-040)", () => {
  test("the canonical checksum hashes exactly the six declared Speedrunners files", () => {
    const paths = checksumPaths("canonicalChecksum");
    expect(paths).toEqual(["blocks.json", "pawns.json", "action-cards.json", "control-cards.json", "mode.json", "modes.json"].map((file) => `spec/data/speedrunners/${file}`));
    const declared = new Set(packFiles(readPackRegistry(repoRoot)).filter((file) => file.pack === "speedrunners").map((file) => file.path));
    for (const path of paths) expect(declared.has(path), `${path} is hashed by play.ts but not declared in spec/data/speedrunners/pack.json`).toBe(true);
  });

  test("the regression checksum hashes exactly the frozen provisional-v1 files the legacy loader reads", () => {
    const paths = checksumPaths("regressionChecksum");
    expect(paths).toEqual([
      ...["blocks.json", "pawns.json", "action-cards.json", "mode.json", "modes.json"].map((file) => `${FROZEN}/spec/data/speedrunners/${file}`),
      `${FROZEN}/spec/data/shadowraiders/threats.json`,
    ]);
    const fixture = JSON.parse(readFileSync(join(repoRoot, FROZEN, "fixture.json"), "utf8")) as { files: Array<{ path: string }> };
    const frozen = new Set(fixture.files.map((file) => `${FROZEN}/${file.path}`));
    const manifest = JSON.parse(readFileSync(join(repoRoot, FROZEN, "spec/validation/manifest.json"), "utf8")) as { manifestVersion: number; entries: Array<{ files: Array<{ path: string }> }> };
    expect(manifest.manifestVersion).toBe(1);
    const listed = new Set(manifest.entries.flatMap((entry) => entry.files.map((file) => `${FROZEN}/${file.path}`)));
    for (const path of paths) {
      expect(frozen.has(path), `${path} is hashed by play.ts but not in ${FROZEN}/fixture.json`).toBe(true);
      expect(listed.has(path), `${path} is hashed by play.ts but not listed in the frozen v1 validation manifest`).toBe(true);
    }
  });
});
