import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { declaredTarget, profileForArtifact, readPack, recipeErrors, repoRoot, visionCandidateErrors } from "./ingest-lib.ts";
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
  // The recipe target is promotable only because the content pack declares it (T-DATA-039).
  write(root, "spec/data/speedrunners/pack.json", { packVersion: 1, id: "speedrunners", name: "Speedrunners", kind: "base", dependsOn: [], files: {
    blocks: { path: "blocks.json", schema: "spec/schema/block.schema.json" },
  } });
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
  test("a recipe whose game is not a content pack is reported", () => {
    rmSync(join(root, "spec/data/speedrunners/pack.json"));
    expect(recipeErrors(root)).toContain("spec/ingest/speedrunners.recipe.json: game speedrunners is not a content pack; add spec/data/speedrunners/pack.json (bun tools/scaffold.ts pack speedrunners --kind <kind>)");
  });
  test("a recipe with no game is reported by the schema, not a crash; a pack.json that does not decode is left to validate-spec", () => {
    const recipe = read(root, "spec/ingest/speedrunners.recipe.json");
    delete recipe.game;
    write(root, "spec/ingest/speedrunners.recipe.json", recipe);
    const errors = recipeErrors(root);
    expect(errors.join("\n")).toContain("game is required");
    expect(errors.join("\n")).not.toContain("is not a content pack");
    expect(readPack(root, undefined)).toBeNull();
    recipe.game = "speedrunners";
    write(root, "spec/ingest/speedrunners.recipe.json", recipe);
    writeFileSync(join(root, "spec/data/speedrunners/pack.json"), "{ not json");
    expect(recipeErrors(root).join("\n")).not.toContain("is not a content pack");
  });
  test("declaredTarget reads the pack declaration, not the recipe", () => {
    expect(declaredTarget(root, "speedrunners", "blocks")).toEqual({ path: "spec/data/speedrunners/blocks.json", collection: "blocks", schema: "spec/schema/block.schema.json" });
    expect(declaredTarget(root, "speedrunners", "cards")).toBeNull();
    expect(declaredTarget(root, "nowhere", "blocks")).toBeNull();
    expect(declaredTarget(repoRoot, "shadowraiders", "blocks")).toEqual({ path: "spec/data/shadowraiders/blocks.json", collection: "blocks", schema: "spec/schema/block.schema.json" });
    expect(declaredTarget(repoRoot, "speedrunners", "threats")).toBeNull();
    expect(declaredTarget(repoRoot, "speedrunners", "cards")).toEqual({ path: "spec/data/speedrunners/action-cards.json", collection: "cards", schema: "spec/schema/action-card.schema.json" });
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
    expect(result).toMatchObject({ added: ["new-block"], provenancePath: "spec/provenance/speedrunners.json", provenanceAdded: ["block/new-block"], created: false, notes: [] });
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
    expect(() => applyPatch(patch({}, { expansion: "shadowraiders" }), { root })).toThrow("new-block expansion shadowraiders does not match the owning pack speedrunners");
    expect(() => applyPatch({ ...patch(), format: "zaibatsu-editor-patch/v1" }, { root })).toThrow(/unsupported patch format/);
  });
  test("refuses a target its pack does not declare, naming the scaffold", () => {
    write(root, "spec/data/speedrunners/pack.json", { packVersion: 1, id: "speedrunners", name: "Speedrunners", kind: "base", dependsOn: [], files: {} });
    const before = sha(root, blocksPath);
    expect(() => applyPatch(patch(), { root })).toThrow("pack speedrunners does not declare its blocks file, so records promoted into spec/data/speedrunners/blocks.json would be dead data; declare it first: bun tools/scaffold.ts pack-file speedrunners blocks");
    expect(() => applyPatch(patch(), { root, dryRun: true })).toThrow(/declare it first/);
    expect(sha(root, blocksPath)).toBe(before);
    write(root, "spec/data/speedrunners/pack.json", { packVersion: 1, id: "speedrunners", name: "Speedrunners", kind: "base", dependsOn: [], files: { blocks: { path: "other-blocks.json", schema: "spec/schema/block.schema.json" } } });
    expect(() => applyPatch(patch(), { root })).toThrow("spec/data/speedrunners/blocks.json (spec/schema/block.schema.json) is not the blocks file pack speedrunners declares, spec/data/speedrunners/other-blocks.json (spec/schema/block.schema.json); make the recipe target and spec/data/speedrunners/pack.json agree");
  });
  test("a pack without provenance (homebrew) skips provenance with a note", () => {
    write(root, "spec/data/speedrunners/pack.json", { packVersion: 1, id: "speedrunners", name: "Speedrunners", kind: "homebrew", dependsOn: [], files: { blocks: { path: "blocks.json", schema: "spec/schema/block.schema.json" } } });
    rmSync(join(root, "spec/provenance/speedrunners.json"));
    const result = applyPatch(patch(), { root });
    expect(result).toMatchObject({ added: ["new-block"], provenancePath: null, provenanceAdded: [], notes: ["pack speedrunners is homebrew without spec/provenance/speedrunners.json; provenance is not recorded"] });
    expect(existsSync(join(root, "spec/provenance/speedrunners.json"))).toBe(false);
  });
  test("an official pack keeps its provenance requirement", () => {
    rmSync(join(root, "spec/provenance/speedrunners.json"));
    expect(() => applyPatch(patch(), { root })).toThrow("operation 0: spec/provenance/speedrunners.json with a records map is required to record provenance");
  });
  test("creates an absent target its pack declares", () => {
    rmSync(join(root, blocksPath));
    const result = applyPatch(patch({ baseDataSha256: "" }), { root });
    expect(result.created).toBe(true);
    expect(existsSync(join(root, blocksPath))).toBe(true);
    expect(read(root, blocksPath).blocks.map((block: { id: string }) => block.id)).toEqual(["new-block"]);
  });
});
