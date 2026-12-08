import { expect, test } from "bun:test";
import { repoRoot } from "./ingest-lib.ts";
import { main, packSummaries, whereRecord } from "./packs.ts";
import { readPackRegistry } from "./pack-lib.ts";

const run = (argv: string[]) => {
  const out: string[] = [];
  const err: string[] = [];
  const code = main(argv, repoRoot, (line) => out.push(line), (line) => err.push(line));
  return { code, out, err };
};

test("packs list describes the canonical packs", () => {
  const summaries = packSummaries(readPackRegistry(repoRoot));
  expect(summaries.map((pack) => [pack.id, pack.kind, pack.dependsOn, pack.rulesPrefix])).toEqual([
    ["neon-heist", "homebrew", ["speedrunners"], null], ["shadowraiders", "expansion", ["speedrunners"], "SH"], ["shared", "library", [], null], ["speedrunners", "base", ["shared"], "SR"],
  ]);
  expect(summaries.find((pack) => pack.id === "speedrunners")!.files.cards).toBe("spec/data/speedrunners/action-cards.json");
  const listed = run(["list", "--json"]);
  expect(listed.code).toBe(0);
  expect(JSON.parse(listed.out.join("\n"))).toEqual(summaries);
});

test("packs closure prints the load order and the v2 manifest entry the loaders verify", () => {
  const closure = run(["closure", "shadowraiders"]);
  expect(closure.code).toBe(0);
  expect(closure.out[0]).toBe("load order: shared -> speedrunners -> shadowraiders");
  expect(closure.out[1]).toBe("manifest entry (v2, verified by the loaders): 25 files");
  expect(run(["closure", "nowhere"]).code).toBe(2);
});

test("packs where finds the declaring file, the mode file and nothing for unknown records", () => {
  expect(whereRecord(repoRoot, readPackRegistry(repoRoot), "block/data-haven")).toEqual([expect.stringMatching(/^speedrunners: spec\/data\/speedrunners\/blocks\.json blocks\[\d+\]$/)]);
  expect(whereRecord(repoRoot, readPackRegistry(repoRoot), "mode/outbreak")).toEqual([expect.stringMatching(/^shadowraiders: spec\/data\/shadowraiders\/modes\.json modes\[\d+\]$/)]);
  expect(run(["where", "mode/speedrunners"]).out).toEqual(["speedrunners: spec/data/speedrunners/mode.json (mode file)"]);
  expect(run(["where", "block/nowhere"])).toMatchObject({ code: 1, err: ["no pack declares block/nowhere"] });
  expect(run(["where", "nowhere"]).code).toBe(2);
  expect(run([]).code).toBe(2);
});

test("packs check passes on the repository", () => {
  expect(run(["check"])).toEqual({ code: 0, out: ["4 packs, no pack errors"], err: [] });
});
