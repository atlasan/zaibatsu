import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PACK_COLLECTIONS } from "../impl/ts/src/data/packs.ts";
import { BEHAVIOUR_SCHEMA_PATH } from "./ops-lib.ts";
import { COLLECTION_SCHEMA, DEFAULT_FILE, PACK_SCHEMA_PATH, packClosure, packContext, packErrors, packFiles, packOfPath, packProvenancePath, packStructureErrors, readPackRegistry } from "./pack-lib.ts";

const repoRoot = resolve(import.meta.dir, "..");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

type Files = Record<string, unknown>;
type Pack = Record<string, unknown>;

/** A valid three-pack fixture: library `lib`, base `base` (rules prefix BA) and expansion `exp`. */
function baseFiles(): Files {
  const file = (collection: keyof typeof DEFAULT_FILE, path = DEFAULT_FILE[collection]) => ({ path, schema: COLLECTION_SCHEMA[collection] });
  return {
    [PACK_SCHEMA_PATH]: readFileSync(join(repoRoot, PACK_SCHEMA_PATH), "utf8"),
    "spec/data/block-layouts.json": { layouts: [] },
    "spec/data/lib/pack.json": { packVersion: 1, id: "lib", name: "Library", kind: "library", dependsOn: [], files: { behaviours: file("behaviours") } },
    "spec/data/lib/behaviours.json": { behaviours: [] },
    "spec/data/base/pack.json": {
      packVersion: 1, id: "base", name: "Base", kind: "base", dependsOn: ["lib"], products: ["base-2020-en"], defaultMode: "base",
      files: { blocks: file("blocks"), pawns: file("pawns"), cards: file("cards"), mode: file("mode") },
      rules: { prefix: "BA", transcripts: ["DOCS/rules/transcripts/base-rulebook.en.md"] },
    },
    "spec/data/base/blocks.json": { blocks: [{ id: "core" }] },
    "spec/data/base/pawns.json": { pawns: [{ id: "runner" }] },
    "spec/data/base/action-cards.json": { cards: [] },
    "spec/data/base/mode.json": { id: "base", name: "Base" },
    "spec/data/exp/pack.json": { packVersion: 1, id: "exp", name: "Expansion", kind: "expansion", dependsOn: ["base"], products: ["exp-2021-en"], defaultMode: "exp-run", files: { modes: file("modes") } },
    "spec/data/exp/modes.json": { modes: [{ id: "exp-run" }] },
    "spec/provenance/base.json": {
      status: "cataloged",
      files: { "data/base/blocks.json": {}, "data/base/pawns.json": {}, "data/base/action-cards.json": {}, "data/base/mode.json": {} },
      records: { "block/core": {}, "mode/base": {} },
    },
    "spec/provenance/exp.json": { status: "cataloged", files: { "data/exp/modes.json": {} }, records: { "mode/exp-run": {} } },
    "DOCS/rules/base.md": "# Base rules\n",
    "DOCS/rules/transcripts/base-rulebook.en.md": "# Base rulebook\n",
    "DOCS/artifacts/source-catalog.json": { assets: [{ id: "lib-back", game: "lib" }, { id: "base-rulebook", game: "base" }, { id: "exp-rulebook", game: "exp" }] },
    "spec/ingest/lib.recipe.json": { game: "lib" },
    "spec/ingest/base.recipe.json": { game: "base" },
    "spec/ingest/exp.recipe.json": { game: "exp" },
    "spec/knowledge/taxonomy.json": { tags: [{ tag: "game:lib" }, { tag: "game:base" }, { tag: "game:exp" }] },
  };
}

/** Writes the fixture after `edit` changes it (an undefined value removes the file) and returns its root. */
function fixture(edit: (files: Files) => void = () => {}): string {
  const files = baseFiles();
  edit(files);
  const root = mkdtempSync(join(tmpdir(), "zaibatsu-packs-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    if (content === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return root;
}
const pack = (files: Files, id: string): Pack => files[`spec/data/${id}/pack.json`] as Pack;
const errorsOf = (edit: (files: Files) => void): string[] => packStructureErrors(fixture(edit));

describe("pack-lib: the repository", () => {
  test("canonical packs pass the registry and structure checks", () => {
    expect(packStructureErrors(repoRoot)).toEqual([]);
  });

  test("collection schema paths equal the pack schema consts and ops-lib's behaviour schema", () => {
    const schema = JSON.parse(readFileSync(join(repoRoot, PACK_SCHEMA_PATH), "utf8")) as { properties: { files: { properties: Record<string, { $ref: string }> } }; $defs: Record<string, { properties: { schema: { const: string } } }> };
    for (const collection of PACK_COLLECTIONS) {
      const def = schema.properties.files.properties[collection]!.$ref.replace("#/$defs/", "");
      expect(schema.$defs[def]!.properties.schema.const).toBe(COLLECTION_SCHEMA[collection]);
    }
    expect(COLLECTION_SCHEMA.behaviours).toBe(BEHAVIOUR_SCHEMA_PATH);
    expect(Object.keys(DEFAULT_FILE)).toEqual([...PACK_COLLECTIONS]);
  });

  test("lookups over the canonical registry", () => {
    const registry = readPackRegistry(repoRoot);
    expect(packClosure(registry, "shadowraiders").map((entry) => entry.id)).toEqual(["shared", "speedrunners", "shadowraiders"]);
    expect(packFiles(registry, "modes").map((file) => file.path)).toEqual(["spec/data/shadowraiders/modes.json", "spec/data/speedrunners/modes.json"]);
    expect(packFiles(registry).map((file) => `${file.pack}/${file.collection}`)).toEqual([
      "shadowraiders/controlCards", "shadowraiders/threats", "shadowraiders/missions", "shadowraiders/modes",
      "shared/behaviours",
      "speedrunners/blocks", "speedrunners/pawns", "speedrunners/cards", "speedrunners/mode", "speedrunners/controlCards", "speedrunners/modes",
    ]);
    for (const file of packFiles(registry)) expect(file.path.endsWith(`/${DEFAULT_FILE[file.collection]}`)).toBe(true);
    expect(packOfPath(registry, "spec/data/speedrunners/blocks.json")?.id).toBe("speedrunners");
    expect(packOfPath(registry, "spec/data/block-layouts.json")).toBeUndefined();
    expect(packProvenancePath(repoRoot, registry.packs.get("speedrunners")!)).toBe("spec/provenance/speedrunners.json");
    expect(packProvenancePath(repoRoot, registry.packs.get("shared")!)).toBeNull();
  });
});

describe("pack-lib: registry", () => {
  test("the fixture is valid", () => {
    const root = fixture();
    const registry = readPackRegistry(root);
    expect(registry.errors).toEqual([]);
    expect([...registry.packs.keys()]).toEqual(["base", "exp", "lib"]);
    expect(packErrors(root, registry, packContext(root))).toEqual([]);
  });

  test("every spec/data directory needs a pack.json; only listed top-level files are allowed", () => {
    const errors = errorsOf((files) => {
      files["spec/data/orphan/blocks.json"] = { blocks: [] };
      files["spec/data/block-layout-overrides.json"] = { overrides: [] };
      files["spec/data/notes.json"] = {};
    });
    expect(errors).toContain("spec/data/orphan/ has no pack.json; every directory under spec/data/ is a content pack: add spec/data/orphan/pack.json (DOCS/content-packs.md)");
    expect(errors).toContain("spec/data/notes.json is not inside a pack; move it into spec/data/<pack>/ and declare it in that pack.json (allowed top-level files: block-layouts.json, block-layout-overrides.json)");
    expect(errors.some((error) => error.includes("block-layout-overrides.json is not inside a pack"))).toBe(false);
  });

  test("strict decode and schema errors name the pack.json", () => {
    expect(errorsOf((files) => { pack(files, "exp").id = "expansion"; })).toContain('spec/data/exp/pack.json: pack.json in directory exp declares id "expansion"');
    expect(errorsOf((files) => { pack(files, "exp").patches2 = []; })).toContain('spec/data/exp/pack.json: pack exp: unknown field "patches2"');
    expect(errorsOf((files) => { delete pack(files, "exp").name; })).toContain(`spec/data/exp/pack.json: $.name is required (${PACK_SCHEMA_PATH})`);
    expect(errorsOf((files) => { (pack(files, "exp").files as Pack).modes = { path: "modes.json", schema: "spec/schema/block.schema.json" }; }))
      .toContain(`spec/data/exp/pack.json: $.files.modes.schema must equal "spec/schema/mode.schema.json" (${PACK_SCHEMA_PATH})`);
  });
});

describe("pack-lib: structure", () => {
  test("dependencies exist and are acyclic", () => {
    expect(errorsOf((files) => { pack(files, "exp").dependsOn = ["base", "ghost"]; })).toContain("spec/data/exp/pack.json: pack exp depends on unknown pack ghost; fix dependsOn");
    const cycle = errorsOf((files) => { pack(files, "lib").dependsOn = ["exp"]; });
    expect(cycle.filter((error) => error.includes("dependency cycle"))).toEqual(["spec/data/base/pack.json: pack dependency cycle: base -> lib -> exp -> base; fix dependsOn"]);
    expect(cycle).toContain("spec/data/lib/pack.json: library pack lib may depend only on library packs, not expansion pack exp; fix dependsOn");
  });

  test("a dependency error is reported only on the pack that declares it", () => {
    const unknown = errorsOf((files) => { pack(files, "base").dependsOn = ["ghost"]; });
    expect(unknown.filter((error) => error.includes("dependsOn"))).toEqual(["spec/data/base/pack.json: pack base depends on unknown pack ghost; fix dependsOn"]);
    const missing = errorsOf((files) => { delete files["spec/data/lib/pack.json"]; delete files["spec/data/lib/behaviours.json"]; });
    expect(missing.filter((error) => error.includes("dependsOn"))).toEqual(["spec/data/base/pack.json: pack base depends on unknown pack lib; fix dependsOn"]);
  });

  test("library packs hold behaviours only", () => {
    const errors = errorsOf((files) => {
      Object.assign(pack(files, "lib"), { defaultMode: "lib", products: ["x"], rules: { prefix: "LB", transcripts: [] } });
      (pack(files, "lib").files as Pack).blocks = { path: "blocks.json", schema: COLLECTION_SCHEMA.blocks };
      files["spec/data/lib/blocks.json"] = { blocks: [] };
    });
    expect(errors).toContain("spec/data/lib/pack.json: library pack lib may declare only a behaviours file, not blocks; move it to a playable pack");
    for (const field of ["defaultMode", "products", "rules"]) expect(errors).toContain(`spec/data/lib/pack.json: library pack lib may not declare ${field}; remove it`);
  });

  test("base packs declare blocks, pawns, cards, a default mode and products, and depend on libraries only", () => {
    const errors = errorsOf((files) => {
      const base = pack(files, "base");
      delete (base.files as Pack).cards;
      delete base.products;
      files["spec/data/base/action-cards.json"] = undefined;
      files["spec/provenance/base.json"] = { status: "cataloged", files: { "data/base/blocks.json": {}, "data/base/pawns.json": {}, "data/base/mode.json": {} }, records: {} };
    });
    expect(errors).toEqual([
      "spec/data/base/pack.json: base pack base must declare a cards file under files",
      "spec/data/base/pack.json: base pack base must list its spec/inventory.json product ids in products",
    ]);
    expect(errorsOf((files) => {
      files["spec/data/other/pack.json"] = { packVersion: 1, id: "other", name: "Other", kind: "promo", dependsOn: ["base"], products: ["other-en"], files: {} };
      files["DOCS/artifacts/source-catalog.json"] = { assets: [{ game: "lib" }, { game: "base" }, { game: "exp" }, { game: "other" }] };
      files["spec/ingest/other.recipe.json"] = { game: "other" };
      files["spec/provenance/other.json"] = { files: {}, records: {} };
      (files["spec/knowledge/taxonomy.json"] as { tags: object[] }).tags.push({ tag: "game:other" });
      pack(files, "base").dependsOn = ["lib", "other"];
    })).toContain("spec/data/base/pack.json: base pack base may depend only on library packs, not promo pack other; fix dependsOn");
  });

  test("expansion and promo packs need a base and no homebrew in their closure", () => {
    expect(errorsOf((files) => { pack(files, "exp").dependsOn = ["lib"]; })).toContain("spec/data/exp/pack.json: expansion pack exp must have a base pack in its dependsOn closure; fix dependsOn");
    const errors = errorsOf((files) => {
      files["spec/data/brew/pack.json"] = { packVersion: 1, id: "brew", name: "Brew", kind: "homebrew", dependsOn: ["base"], defaultMode: "brew-run", files: { modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } } };
      files["spec/data/brew/modes.json"] = { modes: [{ id: "brew-run" }] };
      (files["spec/knowledge/taxonomy.json"] as { tags: object[] }).tags.push({ tag: "game:brew" });
      pack(files, "exp").dependsOn = ["brew"];
      delete pack(files, "exp").defaultMode;
      delete pack(files, "exp").products;
    });
    expect(errors).toEqual([
      "spec/data/exp/pack.json: expansion pack exp may not depend on a homebrew pack; fix dependsOn",
      "spec/data/exp/pack.json: expansion pack exp must declare defaultMode, a mode in its own mode or modes file",
      "spec/data/exp/pack.json: expansion pack exp must list its spec/inventory.json product ids in products",
    ]);
  });

  test("homebrew packs have a default mode but no products, rules, recipe, catalog game or required provenance", () => {
    const brew = (files: Files, extra: Pack = {}): void => {
      files["spec/data/brew/pack.json"] = { packVersion: 1, id: "brew", name: "Brew", kind: "homebrew", dependsOn: ["exp"], defaultMode: "brew-run", files: { modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } }, ...extra };
      files["spec/data/brew/modes.json"] = { modes: [{ id: "brew-run" }] };
      (files["spec/knowledge/taxonomy.json"] as { tags: object[] }).tags.push({ tag: "game:brew" });
    };
    expect(errorsOf((files) => brew(files))).toEqual([]);
    const errors = errorsOf((files) => {
      brew(files, { products: ["brew-en"], rules: { prefix: "BR", transcripts: [] } });
      files["DOCS/rules/brew.md"] = "# Brew rules\n";
      files["DOCS/artifacts/source-catalog.json"] = { assets: [{ game: "lib" }, { game: "base" }, { game: "exp" }, { game: "brew" }] };
      files["spec/ingest/brew.recipe.json"] = { game: "brew" };
    });
    expect(errors).toEqual([
      "spec/data/brew/pack.json: homebrew pack brew may not declare products; remove it",
      "spec/data/brew/pack.json: homebrew pack brew may not declare rules; remove it",
      "spec/data/brew/pack.json: homebrew pack brew may not be a game in DOCS/artifacts/source-catalog.json; homebrew has no printed sources",
      "spec/data/brew/pack.json: homebrew pack brew may not have an ingest recipe (spec/ingest/brew.recipe.json); remove it",
    ]);
    expect(errorsOf((files) => { brew(files); delete pack(files, "brew").defaultMode; pack(files, "brew").dependsOn = ["lib"]; })).toEqual([
      "spec/data/brew/pack.json: homebrew pack brew must have a base pack in its dependsOn closure; fix dependsOn",
      "spec/data/brew/pack.json: homebrew pack brew must declare defaultMode, a mode in its own mode or modes file",
    ]);
    // An optional homebrew provenance file is checked like an official one.
    expect(errorsOf((files) => { brew(files); files["spec/provenance/brew.json"] = { files: {}, records: {} }; }))
      .toEqual(["spec/provenance/brew.json: files has no entry for declared data/brew/modes.json; add its provenance"]);
  });

  test("defaultMode names a mode of the pack itself", () => {
    expect(errorsOf((files) => { pack(files, "exp").defaultMode = "base"; }))
      .toEqual(['spec/data/exp/pack.json: defaultMode "base" is not a mode of pack exp; declare it in the pack\'s mode or modes file or fix defaultMode']);
  });

  test("declared files exist and every JSON file is declared", () => {
    const errors = errorsOf((files) => {
      files["spec/data/exp/modes.json"] = undefined;
      files["spec/data/exp/threats.json"] = { threats: [] };
      files["spec/data/exp/README.md"] = "# Expansion\n";
    });
    expect(errors).toContain("spec/data/exp/pack.json: declared modes file spec/data/exp/modes.json does not exist; create it or remove the declaration");
    expect(errors).toContain("spec/data/exp/threats.json is not declared in spec/data/exp/pack.json; declare it under files or remove it");
    expect(errors.some((error) => error.includes("README.md"))).toBe(false);
  });

  test("rule docs: unique prefix, landing and transcripts", () => {
    const errors = errorsOf((files) => {
      pack(files, "exp").rules = { prefix: "BA", transcripts: ["DOCS/rules/transcripts/base-components.en.md", "DOCS/rules/transcripts/exp-rulebook.en.md"] };
      files["DOCS/rules/base.md"] = undefined;
    });
    expect(errors).toEqual([
      "spec/data/base/pack.json: rules landing DOCS/rules/base.md is missing; add it and register it in DOCS/registry.json",
      "spec/data/exp/pack.json: rules.prefix BA is already used by pack base; choose another prefix",
      "spec/data/exp/pack.json: rules landing DOCS/rules/exp.md is missing; add it and register it in DOCS/registry.json",
      "spec/data/exp/pack.json: rules transcript DOCS/rules/transcripts/base-components.en.md must be named DOCS/rules/transcripts/exp-<rulebook|components>.<lang>.md",
      "spec/data/exp/pack.json: rules transcript DOCS/rules/transcripts/exp-rulebook.en.md does not exist; add it or remove it from rules.transcripts",
    ]);
  });

  test("identity: taxonomy tag, catalog game and ingest recipe", () => {
    const errors = errorsOf((files) => {
      files["spec/knowledge/taxonomy.json"] = { tags: [{ tag: "game:lib" }, { tag: "game:base" }] };
      files["DOCS/artifacts/source-catalog.json"] = { assets: [{ game: "lib" }, { game: "base" }, { game: "ghost" }] };
      files["spec/ingest/exp.recipe.json"] = undefined;
      files["spec/ingest/phantom.recipe.json"] = { game: "phantom" };
    });
    expect(errors).toEqual([
      "spec/data/exp/pack.json: spec/knowledge/taxonomy.json has no game:exp tag; add it",
      "spec/data/exp/pack.json: expansion pack exp is not a game in DOCS/artifacts/source-catalog.json; catalog its source artifacts first",
      'spec/data/exp/pack.json: expansion pack exp has no ingest recipe; add spec/ingest/exp.recipe.json with game "exp"',
      "DOCS/artifacts/source-catalog.json: game ghost is not a pack; add spec/data/ghost/pack.json",
      "spec/ingest/phantom.recipe.json: game phantom is not a pack; add spec/data/phantom/pack.json",
    ]);
  });

  test("provenance: required for official packs; files and records match the declaration", () => {
    expect(errorsOf((files) => { files["spec/provenance/exp.json"] = undefined; }))
      .toEqual(["spec/data/exp/pack.json: provenance spec/provenance/exp.json is missing or not valid JSON; add it with status, files and records"]);
    const errors = errorsOf((files) => {
      files["spec/provenance/base.json"] = {
        status: "cataloged",
        files: { "data/base/blocks.json": {}, "data/base/pawns.json": {}, "data/base/mode.json": {}, "data/base/threats.json": {} },
        records: { "block/core": {}, "mode/base": {}, "pawn/ghost": {}, "block/runner": {} },
      };
    });
    expect(errors).toEqual([
      "spec/provenance/base.json: files lists data/base/threats.json, which spec/data/base/pack.json does not declare; remove it or declare the file",
      "spec/provenance/base.json: files has no entry for declared data/base/action-cards.json; add its provenance",
      "spec/provenance/base.json: records key block/runner is not a record of pack base; fix the key or remove it",
      "spec/provenance/base.json: records key pawn/ghost is not a record of pack base; fix the key or remove it",
    ]);
    // A record built by an extend patch is owned by the patching pack.
    expect(errorsOf((files) => {
      pack(files, "exp").patches = [{ op: "extend", collection: "blocks", target: "core", id: "exp-core", set: {} }];
      (files["spec/provenance/exp.json"] as { records: Record<string, object> }).records["block/exp-core"] = {};
    })).toEqual([]);
  });
});

describe("pack-lib: records (pack identity, T-DATA-032)", () => {
  const recordErrorsOf = (edit: (files: Files) => void): string[] => {
    const root = fixture(edit);
    return packErrors(root, readPackRegistry(root), packContext(root), "records");
  };
  /** The fixture with every record carrying its owning pack and a mode playing [base, exp]. */
  const owned = (files: Files): void => {
    files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", expansion: "base" }] };
    files["spec/data/base/pawns.json"] = { pawns: [{ id: "runner", expansion: "base" }] };
    files["spec/data/base/mode.json"] = { id: "base", name: "Base", expansions: ["base"] };
    files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run", expansions: ["base", "exp"] }] };
  };

  test("canonical records name their owning pack and play packs in their closure", () => {
    expect(packErrors(repoRoot, readPackRegistry(repoRoot), packContext(repoRoot), "records")).toEqual([]);
  });

  test("the owned fixture is valid; a record without expansion is not checked", () => {
    expect(recordErrorsOf(owned)).toEqual([]);
    expect(recordErrorsOf(() => {})).toEqual([]);
  });

  test("a record's expansion must be the pack that declares it", () => {
    expect(recordErrorsOf((files) => {
      owned(files);
      files["spec/data/base/pawns.json"] = { pawns: [{ id: "runner", expansion: "exp" }] };
      files["spec/data/base/mode.json"] = { id: "base", name: "Base", expansion: "lib" };
    })).toEqual([
      'spec/data/base/pawns.json: pawn runner has expansion "exp", but pack base declares it; set expansion to "base" or move the record to pack exp',
      'spec/data/base/mode.json: mode base has expansion "lib", but pack base declares it; set expansion to "base" or move the record to pack lib',
    ]);
  });

  test("an expansion that is not a pack is an unknown game", () => {
    expect(recordErrorsOf((files) => {
      owned(files);
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", expansion: "ghost" }] };
    })).toEqual(['spec/data/base/blocks.json: block core has expansion "ghost", which is not a pack; set expansion to "base", the pack that declares it']);
  });

  test("mode expansions name non-library packs in the owner's closure", () => {
    expect(recordErrorsOf((files) => {
      owned(files);
      files["spec/data/base/mode.json"] = { id: "base", name: "Base", expansions: ["base", "exp"] };
      files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run", expansions: ["exp", "ghost", "lib"] }] };
    })).toEqual([
      "spec/data/base/mode.json: mode base plays pack exp, which is outside the dependsOn closure of pack base; add it to dependsOn in spec/data/base/pack.json or remove it from expansions",
      'spec/data/exp/modes.json: mode exp-run plays "ghost", which is not a pack; list packs from spec/data/*/pack.json in expansions',
      "spec/data/exp/modes.json: mode exp-run plays library pack lib; a library is never in a play set, remove it from expansions",
    ]);
  });
});
