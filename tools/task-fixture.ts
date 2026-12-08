// Temporary fixture repository shared by the work-queue, check-task and
// scaffold tests. Copies only the schemas and guide the tools read; everything
// else is synthetic so each producer has a known input.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { repoRoot } from "./ingest-lib.ts";

export const BLOCKS = "sp-en-blocks-a4";
export const MODULE = "DOCS/rules/speedrunners/fixture.md";
export const centralCore = JSON.parse(readFileSync(join(repoRoot, "spec/data/speedrunners/blocks.json"), "utf8")).blocks[0] as Record<string, unknown>;

export const write = (root: string, path: string, value: unknown): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`);
};
export const read = <T = any>(root: string, path: string): T => JSON.parse(readFileSync(join(root, path), "utf8")) as T;

export function tile(asset: string, overrides: Record<string, unknown> = {}) {
  return {
    asset, center: [100, 100], inradius: 90, vertices: Array(6).fill([10, 10]),
    edges: [true, true, true, true, true, true], whiteCorners: Array(6).fill(false), bonusCorners: Array(6).fill(false),
    spaces: ["h1", "h2", "h3", "h4", "h5", "h6", "h7"].map((zone) => ({ x: 0, y: 0, r: 0.2, kind: "space", suggestedZoneIds: [zone], suggestionConfidence: 0.9 })),
    iceDiceCandidates: [], iceCorner: null, ...overrides,
  };
}

const MODULE_TEXT = `# Fixture rules

## SR-TEST-001 — Alpha rule

- **Source:** \`sp-en-rulebook\` — p.1, alpha.
- **Applies to:** Speedrunners.
- **Maturity:** partial.
- **Rule:** Alpha.

**Unresolved interpretation — ALPHA-CODE:** alpha is open; continue under T-RULES-150.

## SR-TEST-002 — Beta rule

- **Source:** \`sp-en-rulebook\` — p.2, beta.
- **Applies to:** Speedrunners.
- **Maturity:** planned.
- **Rule:** Beta.

**Unresolved interpretation (T-RULES-101/102, inherited T-RULES-900):** beta is open.
`;

const asset = (id: string, kind: string, runtime: string, records: string[] = [], gaps: string[] = ["Source-to-runtime acceptance not yet completed."]) =>
  ({ id: `asset/${id}`, title: `Title ${id.split("-").slice(-2).join(" ")}`, game: "speedrunners", kind, source: id.replace(/-p\d{2}-(?:c\d{2}|sheet)$/, ""), locator: `PDF page 1; asset ${id}`, sourceStatus: "visual-reviewed", runtime, mechanics: [], records, tests: { go: [], ts: [] }, sandbox: "planned", gaps });
const rule = (id: string, runtime: string, gaps: string[]) =>
  ({ id: `rule/${id}`, title: `Rule ${id}`, game: "speedrunners", kind: "rule", source: "sp-en-rulebook", locator: "p.1", sourceStatus: "documented", runtime, mechanics: [], records: [], tests: { go: [], ts: [] }, sandbox: "planned", gaps });

/** A fixture repository covering every producer. */
export function makeFixture(prefix = "zaibatsu-queue-"): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  for (const path of ["spec/schema/work-queue.schema.json", "spec/schema/vision-candidate.schema.json", "spec/schema/block.schema.json", "spec/schema/action-card.schema.json", "DOCS/work-queue.md"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(root, path));
  }
  write(root, "spec/ingest/speedrunners.recipe.json", { game: "speedrunners", core: [], profiles: [
    { role: "blocks-a4", kind: "block", detector: "block-hex", sheetKind: "block-sheet", analyzer: "block", target: { path: "spec/data/speedrunners/blocks.json", collection: "blocks", schema: "spec/schema/block.schema.json" } },
    { role: "control-cards", kind: "control-card", detector: "grid", sheetKind: "control-card-sheet" },
    { role: "pawns", kind: "pawn", detector: "page-content", sheetKind: "pawn-sheet" },
  ] });
  write(root, "DOCS/artifacts/source-catalog.json", { assets: [
    { id: BLOCKS, path: "x.pdf", game: "speedrunners", role: "blocks-a4" },
    { id: "sp-en-control-cards", path: "y.pdf", game: "speedrunners", role: "control-cards" },
    { id: "sp-en-rulebook", path: "z.pdf", game: "speedrunners", role: "rulebook" },
    { id: "sp-es-rulebook", path: "w.pdf", game: "speedrunners", role: "rulebook" },
  ] });
  write(root, "DOCS/registry.json", { registryVersion: 1, exemptPrefixes: [], documents: [
    { id: "fixture-rules", path: MODULE, title: "Fixture rules", class: "rule-module", canonical: true, owner: "rules", authority: "derived", relatedArtifacts: [] },
    { id: "work-queue", path: "DOCS/work-queue.md", title: "Agent work queue", class: "workflow", canonical: true, owner: "delivery", authority: "derived", relatedArtifacts: [] },
  ] });
  write(root, MODULE, MODULE_TEXT);
  write(root, "DOCS/rules/speedrunners/unregistered.md", "## SR-TEST-009 — Ignored\n\n**Unresolved interpretation — IGNORED-CODE:** not registered.\n");
  write(root, "spec/knowledge/coverage.json", { coverageVersion: 1, entries: [
    asset(`${BLOCKS}-p01-c01`, "block", "partial", ["block/alpha"], ["T-RULES-102: refill is open."]),
    asset(`${BLOCKS}-p01-c02`, "block", "planned"),
    asset(`${BLOCKS}-p01-c03`, "block", "planned"),
    asset("sp-en-control-cards-p01-c01", "control-card", "planned"),
    asset("sp-en-pawns-p01-sheet", "pawn-sheet", "planned"),
    asset(`${BLOCKS}-p01-c05`, "block", "implemented", ["block/beta"], []),
    rule("SR-TEST-001", "partial", ["ALPHA-CODE: alpha needs a ruling."]),
    rule("SR-TEST-002", "planned", ["T-RULES-102 and T-RULES-030/031 are open."]),
    rule("SR-TEST-003", "implemented", []),
    rule("SR-TEST-004", "planned", ["Only inherited T-RULES-900 is cited."]),
    { ...rule("SR-TEST-001", "planned", []), id: "mode/speedrunners", title: "Speedrunners", kind: "mode" },
  ] });
  // Content packs (ADR-0028): queue games must be packs (work-queue --check, T-DATA-032); the queue reads its data
  // files, rule-module games and rule prefixes from them (T-DATA-037).
  write(root, "spec/data/shared/pack.json", { packVersion: 1, id: "shared", name: "Shared repository concepts", kind: "library", dependsOn: [], files: {} });
  write(root, "spec/data/speedrunners/pack.json", { packVersion: 1, id: "speedrunners", name: "Speedrunners", kind: "base", dependsOn: ["shared"], files: {
    blocks: { path: "blocks.json", schema: "spec/schema/block.schema.json" },
    pawns: { path: "pawns.json", schema: "spec/schema/pawn.schema.json" },
  }, rules: { prefix: "SR", transcripts: [] } });
  write(root, "spec/data/speedrunners/blocks.json", { blocks: [
    { ...centralCore, id: "alpha", provisional: true, assetRefs: [`${BLOCKS}-p01-c01`] },
    { ...centralCore, id: "beta", assetRefs: [`${BLOCKS}-p01-c03`] },
  ] });
  write(root, "spec/data/speedrunners/pawns.json", { pawns: [{ id: "gamma", name: "Gamma", provisional: true }, { id: "delta", name: "Delta" }] });
  write(root, "spec/provenance/speedrunners.json", { status: "cataloged", files: {}, records: { "block/alpha": { sources: [{ artifactId: BLOCKS, locator: "p.1, cut block c01" }] } } });
  write(root, "spec/assets/manifest.json", { assets: ["c01", "c02", "c03", "c04", "c05"].map((cell) => ({ assetId: `${BLOCKS}-p01-${cell}` })) });
  return root;
}

/** Add a hexvision candidate document for the fixture block artifact (tiles c01, c03 and unclaimed c04). */
export function addVision(root: string): void {
  write(root, `tmp/artifacts/build/${BLOCKS}/hexvision/${BLOCKS}.vision.json`, {
    tool: "hexvision", schemaVersion: 2, asset: BLOCKS, kind: "block", provisional: true, note: "fixture",
    tiles: [tile(`${BLOCKS}-p01-c01`, { edges: [false, true, true, true, true, true] }), tile(`${BLOCKS}-p01-c03`), tile(`${BLOCKS}-p01-c04`)],
  });
}

const fixtureOp = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, class: "primitive", status, summary: `Fixture op ${id}.`, params: { type: "object", additionalProperties: false, properties: {} }, validator: null,
  eligibility: { search: null }, demand: false, actorScoped: false, suspends: "never", resolution: null, choice: null, events: [], callerEvents: [], rng: false,
  rules: [], data: [], handlers: null, tests: { go: [], ts: [] }, goldens: [], vectors: [], ...extra,
});

/** A small spec/engine/ops.json: an open new op, a dependent op, a gate-blocked op, a legacy-surface port and an implemented op. */
export const FIXTURE_OPS = {
  catalogVersion: 1,
  surfaces: [
    { id: "attach-phase", dispatch: "legacy", triggers: ["begin-turn"], schemaKinds: ["spec/schema/action-card.schema.json#/properties/attach/properties/phaseEffects/items/oneOf/0/properties/kind/enum"], legacyOwner: { go: "impl/go/internal/engine/phase_effects.go", ts: "impl/ts/src/engine/phase-effects.ts" } },
    { id: "block", dispatch: "registry", triggers: ["inCybernet", "underControl"], schemaKinds: ["spec/schema/block.schema.json#/$defs/effect/oneOf/1/properties/kind/enum"] },
  ],
  ops: [
    fixtureOp("alpha-op", "planned", { rules: ["SR-TEST-004"], dependsOn: ["beta-op", "done-op"], gaps: ["T-DATA-901: alpha waits for beta."] }),
    fixtureOp("beta-op", "planned", { rules: ["SR-TEST-001"], gaps: ["ALPHA-CODE: beta needs the alpha ruling."] }),
    fixtureOp("done-op", "implemented", { handlers: { go: "impl/go/internal/engine/op_done_op.go", ts: "impl/ts/src/engine/op-done-op.ts" } }),
    fixtureOp("gamma-port", "planned", { rules: ["SR-TEST-002"], gaps: ["T-DATA-917: port the legacy hunk."], port: { surface: "attach-phase", kinds: ["discard-self"], legacy: { go: ["impl/go/internal/engine/phase_effects.go"], ts: ["impl/ts/src/engine/phase-effects.ts"] }, order: 3 } }),
    fixtureOp("probe-op", "planned", { summary: "Probe the scaffold." }),
  ],
  bindings: [
    { surface: "attach-phase", kind: "discard-self", triggers: ["begin-turn"], disposition: "legacy", op: "gamma-port" },
    { surface: "block", kind: "alpha-kind", triggers: ["inCybernet", "underControl"], disposition: "reserved", op: "alpha-op" },
    { surface: "block", kind: "beta-kind", triggers: ["underControl"], disposition: "reserved", op: "beta-op" },
    { surface: "block", kind: "done-kind", triggers: ["inCybernet"], disposition: "op", op: "done-op" },
    { surface: "block", kind: "probe-kind", triggers: ["inCybernet", "underControl"], disposition: "reserved", op: "probe-op" },
  ],
  predicates: [],
  blockValidatorOrder: [],
};

export const FIXTURE_OPS_INDEX = `// Fixture builtin effect ops.
import type {OpDef} from "./ops-define.ts";
// ops:imports:begin
import {op as doneOp} from "./op-done-op.ts";
import {op as zetaOp} from "./op-zeta-op.ts";
// ops:imports:end

export function builtinOps():readonly OpDef[]{
  return [
    // ops:list:begin
    doneOp,
    zetaOp,
    // ops:list:end
  ];
}
`;

/** Add the fixture op catalog and the TS op index the op scaffold edits. */
export function addOps(root: string): void {
  write(root, "spec/engine/ops.json", FIXTURE_OPS);
  write(root, "impl/ts/src/engine/ops-index.ts", FIXTURE_OPS_INDEX);
}
