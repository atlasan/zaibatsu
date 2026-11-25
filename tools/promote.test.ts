import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { profileForArtifact, recipeErrors, repoRoot, visionCandidateErrors } from "./ingest-lib.ts";
import { applyPatch, blockDrift, cardDrift, driftReport, strictDriftFailures, type EditorPatch } from "./promote.ts";

const ARTIFACT = "sp-en-blocks-a4";
const write = (root: string, path: string, value: unknown) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`); };
const read = (root: string, path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
const sha = (root: string, path: string) => createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
const centralCore = JSON.parse(readFileSync(join(repoRoot, "spec/data/speedrunners/blocks.json"), "utf8")).blocks[0];

function tile(asset: string, overrides: Record<string, unknown> = {}) {
  const vertex = [10, 10];
  return {
    asset, center: [100, 100], inradius: 90, vertices: Array(6).fill(vertex),
    edges: [true, true, true, true, true, true], whiteCorners: Array(6).fill(false), bonusCorners: Array(6).fill(false),
    spaces: ["h1", "h2", "h3", "h4", "h5", "h6", "h7"].map((zone) => ({ x: 0, y: 0, r: 0.2, kind: "space", suggestedZoneIds: [zone], suggestionConfidence: 0.9 })),
    iceDiceCandidates: [], iceCorner: null, ...overrides,
  };
}

function visionDoc(tiles: unknown[]) {
  return { tool: "hexvision", schemaVersion: 2, asset: ARTIFACT, kind: "block", provisional: true, note: "fixture", tiles };
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "zaibatsu-promote-"));
  for (const path of ["spec/schema/vision-candidate.schema.json", "spec/schema/block.schema.json", "spec/schema/ingest-recipe.schema.json", "spec/ingest/speedrunners.recipe.json"]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(repoRoot, path), join(root, path));
  }
  write(root, "DOCS/artifacts/source-catalog.json", { assets: [{ id: ARTIFACT, path: "x.pdf", game: "speedrunners", role: "blocks-a4" }] });
  write(root, "spec/assets/manifest.json", { assets: ["c01", "c02", "c03"].map((cell) => ({ assetId: `${ARTIFACT}-p01-${cell}` })) });
  write(root, "spec/provenance/speedrunners.json", { status: "cataloged", files: {}, records: {} });
  write(root, "spec/data/speedrunners/blocks.json", { $comment: "fixture", blocks: [
    { ...centralCore, assetRefs: [`${ARTIFACT}-p01-c01`] },
    { ...centralCore, id: "drifting", provisional: true, edges: [true, false, true, true, true, true], assetRefs: [`${ARTIFACT}-p01-c02`, `${ARTIFACT}-p09-c09`] },
  ] });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("ingest recipes", () => {
  test("the tracked recipes are valid and cover every catalogued printable role", () => {
    expect(recipeErrors()).toEqual([]);
  });
  test("profiles resolve by catalog game and role", () => {
    expect(profileForArtifact("sh-en-action-cards").profile).toMatchObject({ kind: "action-card", detector: "grid", analyzer: "action-card", target: { path: "spec/data/shadowraiders/action-cards.json", collection: "cards" } });
    expect(profileForArtifact("sp-en-pawns").profile).toMatchObject({ kind: "pawn", detector: "page-content", sheetKind: "pawn-sheet" });
    expect(() => profileForArtifact("sp-en-rulebook")).toThrow(/no profile/);
  });
  test("a recipe missing a catalogued role is reported", () => {
    write(root, "spec/ingest/speedrunners.recipe.json", { game: "speedrunners", core: [ARTIFACT], profiles: [{ role: "pawns", kind: "pawn", detector: "page-content", sheetKind: "pawn-sheet" }] });
    expect(recipeErrors(root).join("\n")).toContain(`${ARTIFACT} has role blocks-a4 without a profile`);
  });
});

describe("vision candidates", () => {
  test("schema accepts a hexvision block document and rejects malformed tiles", () => {
    expect(visionCandidateErrors(visionDoc([tile(`${ARTIFACT}-p01-c01`)]))).toEqual([]);
    expect(visionCandidateErrors(visionDoc([tile(`${ARTIFACT}-p01-c01`, { edges: [true] })])).length).toBeGreaterThan(0);
    expect(visionCandidateErrors({ ...visionDoc([]), provisional: false }).length).toBeGreaterThan(0);
  });
});

describe("drift", () => {
  test("block drift reports edge, corner and zone differences", () => {
    expect(blockDrift(centralCore, tile("a-p01-c01") as never)).toEqual([]);
    const findings = blockDrift(centralCore, tile("a-p01-c01", { edges: [false, true, true, true, true, true], spaces: [] }) as never);
    expect(findings.map((finding) => finding.field)).toEqual(["edges", "zones"]);
  });
  test("card drift skips OCR-dependent fields without OCR text", () => {
    const card = { id: "x", name: "Electric Sheep", activates: ["move"] };
    expect(cardDrift(card, { asset: "a", printedTextCandidate: "", proposals: {} })).toEqual([]);
    expect(cardDrift(card, { asset: "a", printedTextCandidate: "electric sheep move", proposals: { activates: ["move"] } })).toEqual([]);
    expect(cardDrift(card, { asset: "a", printedTextCandidate: "jetpack", proposals: { activates: [] } }).map((finding) => finding.field)).toEqual(["name", "activates"]);
  });
  test("report pairs records with tiles and lists unclaimed and missing assets", () => {
    write(root, `tmp/artifacts/build/${ARTIFACT}/hexvision/${ARTIFACT}.vision.json`, visionDoc([`c01`, `c02`, `c03`].map((cell) => tile(`${ARTIFACT}-p01-${cell}`))));
    const [artifact] = driftReport(root);
    expect(artifact).toMatchObject({ artifactId: ARTIFACT, analyzer: "block", errors: [], unclaimed: [`${ARTIFACT}-p01-c03`], missing: [`${ARTIFACT}-p09-c09`] });
    expect(artifact!.records.map((record) => [record.id, record.findings.map((finding) => finding.field)])).toEqual([["central-core", []], ["drifting", ["edges"]]]);
    expect(strictDriftFailures([artifact!])).toEqual([]);
    write(root, "spec/data/speedrunners/blocks.json", { blocks: [{ ...read(root, "spec/data/speedrunners/blocks.json").blocks[1], provisional: false }] });
    expect(strictDriftFailures(driftReport(root))).toEqual([`${ARTIFACT}: verified drifting (${ARTIFACT}-p01-c02) drifts on edges`]);
  });
  test("an invalid candidate document is an error, not a comparison", () => {
    write(root, `tmp/artifacts/build/${ARTIFACT}/hexvision/${ARTIFACT}.vision.json`, { ...visionDoc([]), schemaVersion: 1 });
    const [artifact] = driftReport(root);
    expect(artifact!.records).toEqual([]);
    expect(artifact!.errors.length).toBeGreaterThan(0);
    expect(strictDriftFailures([artifact!]).length).toBeGreaterThan(0);
  });
});

describe("apply", () => {
  const blocksPath = "spec/data/speedrunners/blocks.json";
  const patch = (overrides: Partial<EditorPatch> = {}, value: Record<string, unknown> = {}): EditorPatch => ({
    format: "zaibatsu-editor-patch/v4", resourceType: "block", targetPath: blocksPath, baseDataSha256: "baseDataSha256" in overrides ? null : sha(root, blocksPath),
    operations: [{ op: "add", path: "/blocks/-", value: { ...centralCore, id: "new-block", assetRefs: [`${ARTIFACT}-p01-c03`], ...value }, sourceAssetId: `${ARTIFACT}-p01-c03`, provenance: { primaryArtifactId: ARTIFACT, page: 1, locator: "cut block c03" } }],
    ...overrides,
  });

  test("adds the record and its provenance", () => {
    const result = applyPatch(patch(), { root });
    expect(result).toMatchObject({ added: ["new-block"], provenanceAdded: ["block/new-block"], created: false });
    expect(read(root, blocksPath).blocks.at(-1).id).toBe("new-block");
    expect(read(root, "spec/provenance/speedrunners.json").records["block/new-block"]).toEqual({ sources: [{ artifactId: ARTIFACT, locator: "p.1, cut block c03" }] });
  });
  test("dry run writes nothing", () => {
    const before = sha(root, blocksPath);
    applyPatch(patch(), { root, dryRun: true });
    expect(sha(root, blocksPath)).toBe(before);
  });
  test("fails closed on a stale base, an undeclared target, a schema violation, a duplicate id or a foreign asset", () => {
    expect(() => applyPatch(patch({ baseDataSha256: "0".repeat(64) }), { root })).toThrow(/changed since the patch was exported/);
    expect(() => applyPatch(patch({ targetPath: "spec/data/speedrunners/pawns.json" }), { root })).toThrow(/not a block promotion target/);
    expect(() => applyPatch(patch({}, { iceValue: "enormous" }), { root })).toThrow(/iceValue/);
    expect(() => applyPatch(patch({}, { id: "drifting" }), { root })).toThrow(/already contains id drifting/);
    expect(() => applyPatch(patch({}, { assetRefs: ["elsewhere-p01-c01"] }), { root })).toThrow(/assetRefs must include/);
    expect(() => applyPatch({ ...patch(), format: "zaibatsu-editor-patch/v1" }, { root })).toThrow(/unsupported patch format/);
  });
  test("creates an absent target declared by a recipe", () => {
    rmSync(join(root, blocksPath));
    const result = applyPatch(patch({ baseDataSha256: "" }), { root });
    expect(result.created).toBe(true);
    expect(existsSync(join(root, blocksPath))).toBe(true);
    expect(read(root, blocksPath).blocks.map((block: { id: string }) => block.id)).toEqual(["new-block"]);
  });
});
