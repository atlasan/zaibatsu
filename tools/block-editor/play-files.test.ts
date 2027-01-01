// Guard for the /play/ trace checksums (T-DATA-026, T-DATA-040, T-DATA-048). A mode's checksum covers every file its
// packs declare plus the shared behaviour library. The frozen provisional-v1 list stays literal, so this test reads it
// from the play.ts source: a renamed file or a list edit fails here instead of silently changing old trace checksums.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { packFiles, readPackRegistry } from "../pack-lib.ts";
import { sha256 } from "./model.ts";
import { modeChecksum, playMode } from "./play-modes.ts";

const repoRoot = resolve(import.meta.dir, "../..");
const source = readFileSync(join(import.meta.dir, "play.ts"), "utf8");
const FROZEN = "spec/fixtures/provisional-v1";

/** Every repository path the statement reads with readFileSync(join(repoRoot, "<dir>", file)) or a literal path. */
function checksumPaths(name: string): string[] {
  const start = source.indexOf(`const ${name} =`);
  if (start < 0) throw new Error(`play.ts no longer defines ${name}; update this guard`);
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
  test("a mode's checksum covers every declared file of its packs and the behaviour library", () => {
    const registry = packFiles(readPackRegistry(repoRoot)), read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
    for (const [id, packs] of [["speedrunners", ["speedrunners"]], ["shadowraiders", ["shadowraiders"]], ["total-war", ["shadowraiders", "speedrunners"]]] as const) {
      const files = packs.flatMap((pack) => registry.filter((file) => file.pack === pack).map((file) => file.path.replace("spec/data/", "")).sort());
      const expected = ["source-v26", read("spec/data/shared/behaviours.json"), ...files.map((file) => `${file}\n${read(`spec/data/${file}`)}`)].join("\n");
      expect(modeChecksum(playMode(id)!)).toBe(sha256(expected));
    }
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
