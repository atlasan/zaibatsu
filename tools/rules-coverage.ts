import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { modeOwner, packByRulePrefix, readPackData, readPackRegistry, rootReader } from "./pack-lib.ts";

type Evidence = { path: string; contains: string };
type Claim = {
  id: string;
  /** informational: print material with no rules content (pawn bases, alternate colours, card and tile backs). */
  runtime: "implemented" | "partial" | "planned" | "informational";
  sources?: Array<{ artifactId: string; locator: string }>;
  records?: string[];
  mechanics: string[];
  tests: { go: Evidence[]; ts: Evidence[] };
  sandbox: "supported" | "partial" | "planned" | "informational";
  gaps: string[];
};
export type RuleCoverage = {
  id: string; title: string; game: string; kind: string;
  source: string; locator: string; sourceStatus: "verified" | "visual-reviewed" | "documented";
  runtime: Claim["runtime"]; mechanics: string[]; records: string[];
  tests: Claim["tests"]; sandbox: Claim["sandbox"]; gaps: string[];
};
const repoRoot = resolve(import.meta.dir, "..");

/** Source review and tested runtime coverage remain independent evidence axes. Rule and mode games come from the
 *  content packs (ADR-0028): a rule's game is the pack whose `rules.prefix` starts its id, and a mode's game is the
 *  pack whose mode plays it (pack-lib `modeOwner`). */
export function buildRulesCoverage(root = repoRoot): { coverageVersion: 1; entries: RuleCoverage[] } {
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
  const registry = readPackRegistry(root);
  if (registry.errors.length) throw new Error(`content packs do not decode: ${registry.errors.join("; ")}`);
  const packData = readPackData(rootReader(root), registry);
  // The rule-id prefix is open (pack.schema.json rules.prefix: two to four capitals); the registry decides its game.
  const byPrefix = packByRulePrefix(registry);
  const ruleGame = (id: string): string => {
    const prefix = id.split("-")[0]!;
    const pack = byPrefix.get(prefix);
    if (!pack) throw new Error(`rule ${id} uses prefix ${prefix}, which no content pack declares as rules.prefix (spec/data/<pack>/pack.json)`);
    return pack.id;
  };
  const claims: Claim[] = read("spec/knowledge/implementation.json").entries;
  const claimed = new Map(claims.map(claim => [claim.id, claim]));
  if (claimed.size !== claims.length) throw new Error("duplicate implementation claim");
  const sources = new Set(read("DOCS/artifacts/source-catalog.json").assets.map((a: any) => a.id));
  const entries: RuleCoverage[] = [];
  const append = (item: Omit<RuleCoverage, "runtime" | "mechanics" | "records" | "tests" | "sandbox" | "gaps">) => {
    const claim = claimed.get(item.id);
    if (claim) {
      for (const source of claim.sources ?? []) {
        if (!sources.has(source.artifactId) || !source.locator.trim()) throw new Error(`${item.id}: invalid source evidence`);
      }
      const bilingual = (claim.sources ?? []).some(s => s.artifactId.includes("-en-")) && (claim.sources ?? []).some(s => s.artifactId.includes("-es-"));
      if (bilingual) item.sourceStatus = "verified";
      // Print material carries no rule to execute: it cites its source and claims no tests, records or gaps.
      if (claim.runtime === "informational" && (item.kind === "rule" || item.kind === "mode" || !claim.sources?.length || claim.records?.length || claim.gaps.length || claim.tests.go.length || claim.tests.ts.length || claim.sandbox !== "informational")) throw new Error(`${item.id}: informational is for print material only: a source, no records, tests or gaps, and sandbox "informational"`);
      if (claim.runtime === "implemented" && (!bilingual || claim.gaps.length || !claim.tests.go.length || !claim.tests.ts.length)) throw new Error(`${item.id}: implemented requires bilingual sources, both test suites and no gaps`);
      for (const evidence of [...claim.tests.go, ...claim.tests.ts]) {
        if (!existsSync(join(root, evidence.path)) || !readFileSync(join(root, evidence.path), "utf8").includes(evidence.contains)) throw new Error(`${item.id}: missing test evidence ${evidence.path}: ${evidence.contains}`);
      }
    }
    entries.push({ ...item, runtime: claim?.runtime ?? "planned", mechanics: claim?.mechanics ?? [], records: claim?.records ?? [], tests: claim?.tests ?? { go: [], ts: [] }, sandbox: claim?.sandbox ?? "planned", gaps: claim?.gaps ?? ["Source-to-runtime acceptance not yet completed."] });
  };
  for (const record of read("spec/review/asset-review.json").records) {
    append({ id: `asset/${record.assetId}`, title: record.name, game: record.game, kind: record.kind, source: record.source.artifactId, locator: record.source.locator, sourceStatus: "visual-reviewed" });
  }
  for (const doc of read("DOCS/registry.json").documents.filter((d: any) => d.class === "rule-module")) {
    const content = readFileSync(join(root, doc.path), "utf8");
    for (const match of content.matchAll(/^## ([A-Z]{2,4}-[A-Z]+-\d+) — ([^\r\n]+)([\s\S]*?)(?=^## |$(?![\s\S]))/gm)) {
      const source = match[3]!.match(/\*\*Source:\*\* `([^`]+)` — ([^\r\n]+)/);
      append({ id: `rule/${match[1]}`, title: match[2]!, game: ruleGame(match[1]!), kind: "rule", source: source?.[1] ?? "", locator: source?.[2] ?? "", sourceStatus: "documented" });
    }
  }
  for (const mode of read("spec/inventory.json").modes) {
    append({ id: `mode/${mode.id}`, title: mode.name, game: modeOwner(packData, registry, mode.id), kind: "mode", source: mode.evidence.artifactId, locator: mode.evidence.locator, sourceStatus: "documented" });
  }
  const known = new Set(entries.map(entry => entry.id));
  for (const claim of claims) if (!known.has(claim.id)) throw new Error(`unknown implementation claim ${claim.id}`);
  return { coverageVersion: 1, entries };
}

if (import.meta.main) {
  const path = join(repoRoot, "spec/knowledge/coverage.json");
  const content = `${JSON.stringify(buildRulesCoverage(), null, 2)}\n`;
  if (process.argv.includes("--check")) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) throw new Error("Rules coverage is stale; run bun tools/rules-coverage.ts");
  } else writeFileSync(path, content);
  const coverage = JSON.parse(content);
  console.log(`rules coverage: ${coverage.entries.length} items; ${coverage.entries.filter((e: RuleCoverage) => e.runtime === "implemented").length} source-verified and implemented`);
}
