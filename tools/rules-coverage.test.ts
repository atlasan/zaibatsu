import { afterEach, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { buildRulesCoverage } from "./rules-coverage.ts";

const repoRoot = resolve(import.meta.dir, "..");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(root: string, path: string, value: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof value === "string" ? value : JSON.stringify(value));
}

/** A repository with one content pack, `neon-heist`, whose rules.prefix has three letters (ADR-0028). */
function packFixture(moduleText: string): string {
  const root = mkdtempSync(join(tmpdir(), "zaibatsu-coverage-"));
  roots.push(root);
  mkdirSync(join(root, "spec/schema"), { recursive: true });
  cpSync(join(repoRoot, "spec/schema/pack.schema.json"), join(root, "spec/schema/pack.schema.json"));
  write(root, "spec/data/neon-heist/pack.json", {
    packVersion: 1, id: "neon-heist", name: "Neon Heist", kind: "base", dependsOn: [], defaultMode: "neon-heist-run",
    files: { mode: { path: "mode.json", schema: "spec/schema/mode.schema.json" } }, rules: { prefix: "NEO", transcripts: [] },
  });
  write(root, "spec/data/neon-heist/mode.json", { id: "neon-heist-run", name: "Neon Heist run", sourceId: "heist" });
  write(root, "spec/knowledge/implementation.json", { entries: [] });
  write(root, "DOCS/artifacts/source-catalog.json", { assets: [{ id: "neo-en-rulebook" }] });
  write(root, "spec/review/asset-review.json", { records: [] });
  write(root, "DOCS/registry.json", { documents: [{ path: "DOCS/rules/neon-heist/heists.md", class: "rule-module" }] });
  write(root, "DOCS/rules/neon-heist/heists.md", moduleText);
  write(root, "spec/inventory.json", { modes: [{ id: "heist", name: "Heist", evidence: { artifactId: "neo-en-rulebook", locator: "p. 1" } }] });
  return root;
}

test("rule coverage accounts for every reviewed asset and all eight modes without promoting observations", () => {
  const entries = buildRulesCoverage().entries;
  expect(entries.filter(e => e.id.startsWith("asset/"))).toHaveLength(228);
  expect(entries.filter(e => e.kind === "mode")).toHaveLength(8);
  expect(entries.some(e => e.id === "rule/SR-TURN-005")).toBe(true);
  // A reviewed sheet that nobody claims as implemented keeps its review status.
  const tokenBacks = entries.find(e => e.id === "asset/sortme-token-backs-p01-c01")!;
  expect(tokenBacks.sourceStatus).toBe("visual-reviewed");
  expect(tokenBacks.runtime).toBe("informational");
  // Every printed rule, component and mode is implemented or print-only (completion plan, 2026-12-31).
  expect(entries.filter(e => e.runtime !== "implemented" && e.runtime !== "informational").map(e => e.id)).toEqual([]);
  for (const entry of entries.filter(e => e.runtime === "implemented")) {
    expect(entry.sourceStatus).toBe("verified");
    expect(entry.tests.go.length).toBeGreaterThan(0);
    expect(entry.tests.ts.length).toBeGreaterThan(0);
    expect(entry.gaps).toEqual([]);
  }
});

test("rule and mode games come from the content packs", () => {
  const games = new Map(buildRulesCoverage().entries.filter(e => e.kind === "rule" || e.kind === "mode").map(e => [e.id, e.game]));
  expect(games.get("rule/SR-TURN-005")).toBe("speedrunners");
  expect(games.get("rule/SH-SETUP-002")).toBe("shadowraiders");
  expect(games.get("mode/speedrunners")).toBe("speedrunners");
  expect(games.get("mode/outbreak")).toBe("shadowraiders");
});

test("a pack with a three-letter rules prefix owns its rules and modes", () => {
  const root = packFixture("# Heists\n\n## NEO-HEIST-001 — Crack the vault\n\n- **Source:** `neo-en-rulebook` — p. 1, vault.\n");
  const entries = buildRulesCoverage(root).entries;
  expect(entries.map(e => [e.id, e.game, e.kind])).toEqual([["rule/NEO-HEIST-001", "neon-heist", "rule"], ["mode/heist", "neon-heist", "mode"]]);
  expect(entries[0]!.source).toBe("neo-en-rulebook");
});

test("print material may be informational, but never a rule or a claim with tests", () => {
  const root = packFixture("# Heists\n\n## NEO-HEIST-001 — Crack the vault\n\n- **Source:** `neo-en-rulebook` — p. 1, vault.\n");
  write(root, "spec/review/asset-review.json", { records: [{ assetId: "neo-backs-p01", name: "Card backs", game: "neon-heist", kind: "support", source: { artifactId: "neo-en-rulebook", locator: "p. 9" } }] });
  const claim = { id: "asset/neo-backs-p01", runtime: "informational", sources: [{ artifactId: "neo-en-rulebook", locator: "p. 9" }], mechanics: [], tests: { go: [], ts: [] }, sandbox: "informational", gaps: [] };
  write(root, "spec/knowledge/implementation.json", { entries: [claim] });
  expect(buildRulesCoverage(root).entries.find(e => e.id === "asset/neo-backs-p01")!.runtime).toBe("informational");
  write(root, "spec/knowledge/implementation.json", { entries: [{ ...claim, tests: { go: [{ path: "x", contains: "y" }], ts: [] } }] });
  expect(() => buildRulesCoverage(root)).toThrow("informational is for print material only");
  write(root, "spec/knowledge/implementation.json", { entries: [{ ...claim, id: "rule/NEO-HEIST-001" }] });
  expect(() => buildRulesCoverage(root)).toThrow("informational is for print material only");
});

test("a rule prefix no pack declares is an error", () => {
  const root = packFixture("# Heists\n\n## ZZZ-HEIST-001 — Unknown\n\n- **Source:** `neo-en-rulebook` — p. 1.\n");
  expect(() => buildRulesCoverage(root)).toThrow("rule ZZZ-HEIST-001 uses prefix ZZZ, which no content pack declares as rules.prefix (spec/data/<pack>/pack.json)");
});
