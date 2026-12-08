import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readPackRegistry } from "../pack-lib.ts";
import type { AssetRecord } from "./model";
import { assetGame, catalogGames, editorPacks, promotionTarget, undeclaredTargetNote } from "./packs.ts";

const repoRoot = resolve(import.meta.dir, "../..");

describe("editor content packs (T-DATA-040)", () => {
  test("GET /api/packs lists every pack in load order with its declared or recipe targets", () => {
    expect(editorPacks(repoRoot)).toEqual([
      { id: "shared", name: "Shared repository concepts", kind: "library", rulesPrefix: null, targets: {} },
      { id: "speedrunners", name: "Speedrunners", kind: "base", rulesPrefix: "SR", targets: {
        block: { path: "spec/data/speedrunners/blocks.json", declared: true },
        actionCard: { path: "spec/data/speedrunners/action-cards.json", declared: true },
      } },
      // The homebrew demo pack (T-DATA-042): it declares a cards file and has no recipe.
      { id: "neon-heist", name: "Neon Heist", kind: "homebrew", rulesPrefix: null, targets: {
        actionCard: { path: "spec/data/neon-heist/action-cards.json", declared: true },
      } },
      { id: "shadowraiders", name: "Shadowraiders", kind: "expansion", rulesPrefix: "SH", targets: {
        block: { path: "spec/data/shadowraiders/blocks.json", declared: false },
        actionCard: { path: "spec/data/shadowraiders/action-cards.json", declared: false },
      } },
    ]);
  });

  test("an undeclared target exports with the pack-file next step; a declared one has no note", () => {
    expect(undeclaredTargetNote("shadowraiders", "action-card", { path: "spec/data/shadowraiders/action-cards.json", declared: false }))
      .toBe("pack shadowraiders does not declare its cards file yet, so tools/promote.ts will refuse this patch; declare it first: bun tools/scaffold.ts pack-file shadowraiders cards (queue item pack-file:shadowraiders/cards)");
    expect(undeclaredTargetNote("speedrunners", "block", { path: "spec/data/speedrunners/blocks.json", declared: true })).toBeNull();
  });

  test("every block and action-card asset resolves to a pack through the source catalog", () => {
    const games = catalogGames(repoRoot), packIds = new Set(readPackRegistry(repoRoot).packs.keys());
    const assets = (JSON.parse(readFileSync(join(repoRoot, "spec/assets/manifest.json"), "utf8")) as { assets: AssetRecord[] }).assets.filter((asset) => asset.kind === "block" || asset.kind === "action-card");
    const counts: Record<string, number> = {};
    for (const asset of assets) { const game = assetGame(asset, games, packIds); counts[`${asset.kind}/${game}`] = (counts[`${asset.kind}/${game}`] ?? 0) + 1; }
    expect(counts).toEqual({ "block/speedrunners": 24, "block/shadowraiders": 24, "action-card/speedrunners": 54, "action-card/shadowraiders": 54 });
  });

  test("an asset's pack is its catalog game, with no asset-id prefix fallback", () => {
    const games = new Map([["sp-en-blocks-a4", "speedrunners"], ["orphan-art", "nowhere"]]), packIds = new Set(["speedrunners", "shadowraiders"]);
    expect(assetGame({ assetId: "sh-looks-like-shadowraiders-p01-c01", artifactId: "sp-en-blocks-a4" }, games, packIds)).toBe("speedrunners");
    expect(() => assetGame({ assetId: "sh-en-blocks-a4-p01-c01", artifactId: "sh-uncatalogued" }, games, packIds))
      .toThrow("Asset sh-en-blocks-a4-p01-c01: artifact sh-uncatalogued is not in DOCS/artifacts/source-catalog.json; catalog the artifact before transcribing its records.");
    expect(() => assetGame({ assetId: "orphan-art-p01-c01", artifactId: "orphan-art" }, games, packIds))
      .toThrow("Asset orphan-art-p01-c01: catalog game nowhere is not a content pack; add spec/data/nowhere/pack.json (bun tools/scaffold.ts pack nowhere --kind <kind>).");
  });

  test("a declared file wins over the recipe, a disagreeing recipe fails, and no target is null", () => {
    const root = mkdtempSync(join(tmpdir(), "editor-packs-"));
    try {
      mkdirSync(join(root, "spec/data/speedrunners"), { recursive: true });
      mkdirSync(join(root, "spec/ingest"), { recursive: true });
      cpSync(join(repoRoot, "spec/data/speedrunners/pack.json"), join(root, "spec/data/speedrunners/pack.json"));
      const recipe = JSON.parse(readFileSync(join(repoRoot, "spec/ingest/speedrunners.recipe.json"), "utf8")) as { profiles: Array<{ kind: string; target?: { path: string } }> };
      writeFileSync(join(root, "spec/ingest/speedrunners.recipe.json"), JSON.stringify(recipe));
      expect(promotionTarget(root, "speedrunners", "block")).toEqual({ path: "spec/data/speedrunners/blocks.json", declared: true });
      expect(promotionTarget(root, "nowhere", "block")).toBeNull();
      for (const profile of recipe.profiles) if (profile.kind === "action-card" && profile.target) profile.target.path = "spec/data/speedrunners/cards.json";
      writeFileSync(join(root, "spec/ingest/speedrunners.recipe.json"), JSON.stringify(recipe));
      expect(() => promotionTarget(root, "speedrunners", "action-card"))
        .toThrow("spec/ingest/speedrunners.recipe.json promotes action-card records into spec/data/speedrunners/cards.json (spec/schema/action-card.schema.json), but pack speedrunners declares spec/data/speedrunners/action-cards.json (spec/schema/action-card.schema.json); make the recipe target and spec/data/speedrunners/pack.json agree");
      recipe.profiles = recipe.profiles.filter((profile) => profile.kind !== "action-card");
      writeFileSync(join(root, "spec/ingest/speedrunners.recipe.json"), JSON.stringify(recipe));
      expect(promotionTarget(root, "speedrunners", "action-card")).toEqual({ path: "spec/data/speedrunners/action-cards.json", declared: true });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("a pack registry error fails the pack listing", () => {
    expect(() => editorPacks(repoRoot, { packs: new Map(), errors: ["spec/data/broken/ has no pack.json"] })).toThrow("spec/data packs have errors; run bun tools/packs.ts check:\nspec/data/broken/ has no pack.json");
  });
});
