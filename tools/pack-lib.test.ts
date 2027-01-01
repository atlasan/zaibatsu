import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PACK_COLLECTIONS } from "../impl/ts/src/data/packs.ts";
import { BEHAVIOUR_SCHEMA_PATH } from "./ops-lib.ts";
import { COLLECTION_SCHEMA, DEFAULT_FILE, manifestEntries, materialize, materializeAllModes, modeOwner, PACK_SCHEMA_PATH, packClosure, packContext, packErrors, packFiles, packOfPath, packByRulePrefix, packProvenancePath, packStructureErrors, readPackRegistry, recipeTargetErrors, RULE_PREFIX, rulePrefixPattern } from "./pack-lib.ts";

const repoRoot = resolve(import.meta.dir, "..");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

type Files = Record<string, unknown>;
type Pack = Record<string, unknown>;

/** A stand-in record schema for every collection: an object with a string id and, when present, a string name. */
const STUB_SCHEMA = { type: "object", required: ["id"], properties: { id: { type: "string" }, name: { type: "string" } } };

/** A valid three-pack fixture: library `lib`, base `base` (rules prefix BA) and expansion `exp`. Records follow
 *  STUB_SCHEMA; base's default mode and exp's exp-run (playing base and exp) are executable. */
function baseFiles(): Files {
  const file = (collection: keyof typeof DEFAULT_FILE, path = DEFAULT_FILE[collection]) => ({ path, schema: COLLECTION_SCHEMA[collection] });
  return {
    [PACK_SCHEMA_PATH]: readFileSync(join(repoRoot, PACK_SCHEMA_PATH), "utf8"),
    ...Object.fromEntries([...new Set(Object.values(COLLECTION_SCHEMA))].map((path) => [path, STUB_SCHEMA])),
    "spec/inventory.json": { products: [{ id: "base-2020-en", game: "base" }, { id: "exp-2021-en", game: "exp" }], modes: [{ id: "base" }] },
    "spec/data/block-layouts.json": { layouts: [{ id: "standard-seven-zone-2-3-2-pointy", zones: [], edges: [] }] },
    "spec/data/lib/pack.json": { packVersion: 1, id: "lib", name: "Library", kind: "library", dependsOn: [], files: { behaviours: file("behaviours") } },
    "spec/data/lib/behaviours.json": { behaviours: [] },
    "spec/data/base/pack.json": {
      packVersion: 1, id: "base", name: "Base", kind: "base", dependsOn: ["lib"], products: ["base-2020-en"], defaultMode: "base",
      files: { blocks: file("blocks"), pawns: file("pawns"), cards: file("cards"), mode: file("mode") },
      rules: { prefix: "BA", transcripts: ["DOCS/rules/transcripts/base-rulebook.en.md"] },
    },
    "spec/data/base/blocks.json": { blocks: [{ id: "core", provisional: true, isCentralCore: true }] },
    "spec/data/base/pawns.json": { pawns: [{ id: "runner", isStarter: true }] },
    "spec/data/base/action-cards.json": { cards: [{ id: "move" }] },
    "spec/data/base/mode.json": { id: "base", name: "Base" },
    "spec/data/exp/pack.json": { packVersion: 1, id: "exp", name: "Expansion", kind: "expansion", dependsOn: ["base"], products: ["exp-2021-en"], defaultMode: "exp-run", files: { modes: file("modes") } },
    "spec/data/exp/modes.json": { modes: [{ id: "exp-run", expansions: ["base", "exp"] }] },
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
    expect(packFiles(registry, "modes").map((file) => file.path)).toEqual(["spec/data/neon-heist/modes.json", "spec/data/shadowraiders/modes.json", "spec/data/speedrunners/modes.json"]);
    expect(packFiles(registry).map((file) => `${file.pack}/${file.collection}`)).toEqual([
      "neon-heist/behaviours", "neon-heist/cards", "neon-heist/modes",
      "shadowraiders/blocks", "shadowraiders/pawns", "shadowraiders/cards", "shadowraiders/controlCards", "shadowraiders/threats", "shadowraiders/modes",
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

describe("pack-lib: records (T-DATA-034)", () => {
  const recordErrorsOf = (edit: (files: Files) => void): string[] => {
    const root = fixture(edit);
    return packErrors(root, readPackRegistry(root), packContext(root), "records");
  };
  /** Adds homebrew pack `brew` (depends on exp) with the given modes, extra files and pack fields. */
  const brew = (files: Files, modes: unknown[], extra: Pack = {}, more: Files = {}): void => {
    files["spec/data/brew/pack.json"] = { packVersion: 1, id: "brew", name: "Brew", kind: "homebrew", dependsOn: ["exp"], defaultMode: "brew-run", files: { modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } }, ...extra };
    files["spec/data/brew/modes.json"] = { modes };
    (files["spec/knowledge/taxonomy.json"] as { tags: object[] }).tags.push({ tag: "game:brew" });
    Object.assign(files, more);
  };
  const brewMode = { id: "brew-run", expansions: ["base", "brew"], provisional: true };

  test("each declared file validates against its declared schema", () => {
    expect(recordErrorsOf((files) => { files["spec/data/base/pawns.json"] = { pawns: [{ id: "runner", name: 5 }], extra: true }; })).toEqual([
      "base/pawns.json: $.extra is not allowed",
      "base/pawns.json: $.pawns[0].name must be a string",
    ]);
    expect(recordErrorsOf((files) => { files["spec/schema/pawn.schema.json"] = undefined; }))
      .toEqual(["spec/data/base/pawns.json: declared schema spec/schema/pawn.schema.json is missing or not valid JSON; fix files.pawns.schema in spec/data/base/pack.json"]);
    expect(recordErrorsOf((files) => { files["spec/data/base/mode.json"] = "{ not json"; })[0]).toMatch(/^spec\/data\/base\/mode\.json: cannot parse: .*; fix the JSON$/);
  });

  test("record ids are valid and unique per file; blocks use declared layouts", () => {
    expect(recordErrorsOf((files) => {
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true }, { id: "core", layoutId: "hex-19" }, { id: "Bad Id" }] };
    })).toEqual([
      "base/blocks.json has invalid or duplicate record id core",
      "base/blocks.json block core must use a layout declared in spec/data/block-layouts.json",
      "base/blocks.json has invalid or duplicate record id Bad Id",
    ]);
  });

  test("official ids are unique per collection across packs, mode ids across all packs", () => {
    expect(recordErrorsOf((files) => {
      (pack(files, "exp").files as Pack).pawns = { path: "pawns.json", schema: COLLECTION_SCHEMA.pawns };
      files["spec/data/exp/pawns.json"] = { pawns: [{ id: "runner" }] };
      files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run" }, { id: "base" }] };
      pack(files, "exp").patches = [{ op: "extend", collection: "blocks", target: "core", id: "core", set: {} }];
    })).toEqual([
      "spec/data/exp/pawns.json: pawn runner is also declared in spec/data/base/pawns.json; official ids are unique per collection across packs (ADR-0028), rename one",
      "spec/data/exp/modes.json: mode base is also declared in spec/data/base/mode.json; mode ids are unique across all packs, rename one",
      "spec/data/exp/pack.json patch core: block core is also declared in spec/data/base/blocks.json; official ids are unique per collection across packs (ADR-0028), rename one",
      'spec/inventory.json: mode base is claimed by several pack modes (spec/data/base/mode.json mode base, spec/data/exp/modes.json mode base); keep exactly one with id or sourceId "base"',
    ]);
  });

  test("homebrew ids carry the pack prefix; homebrew records are provisional; homebrew behaviours cite no rules", () => {
    expect(recordErrorsOf((files) => brew(files, [brewMode]))).toEqual([]);
    expect(recordErrorsOf((files) => brew(files, [{ id: "run" }], {
      defaultMode: "run",
      files: { behaviours: { path: "behaviours.json", schema: COLLECTION_SCHEMA.behaviours }, modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } },
      patches: [{ op: "extend", collection: "blocks", target: "core", id: "vault", set: {} }],
    }, { "spec/data/brew/behaviours.json": { behaviours: [{ id: "brew-grab", provisional: true, rules: ["BA-X-001"] }] } }))).toEqual([
      'spec/data/brew/behaviours.json: behaviour brew-grab may not cite rules; a homebrew behaviour cannot cite a registered rule module, remove rules',
      'spec/data/brew/modes.json: mode run must start with "brew-"; homebrew ids carry their pack id so they never collide with official ids',
      'spec/data/brew/modes.json: mode run must set "provisional": true; homebrew content is never source-verified',
      'spec/data/brew/pack.json: patch vault must start with "brew-"; homebrew ids carry their pack id so they never collide with official ids',
    ]);
    // Homebrew ids are outside the official id space, so a homebrew record may not collide only through its prefix.
    expect(recordErrorsOf((files) => brew(files, [brewMode], {
      files: { pawns: { path: "pawns.json", schema: COLLECTION_SCHEMA.pawns }, modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } },
    }, { "spec/data/brew/pawns.json": { pawns: [{ id: "runner", provisional: true }] } }))).toEqual([
      'spec/data/brew/pawns.json: pawn runner must start with "brew-"; homebrew ids carry their pack id so they never collide with official ids',
    ]);
  });

  test("mode sources and products match spec/inventory.json", () => {
    expect(recordErrorsOf((files) => {
      files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run", sourceId: "ghost-mode" }, { id: "exp-alt", sourceId: "base" }] };
      files["spec/inventory.json"] = { products: [{ id: "base-2020-en", game: "exp" }, { id: "x-en", game: "ghost" }], modes: [{ id: "base" }, { id: "orphan" }] };
    })).toEqual([
      "spec/data/base/pack.json: product base-2020-en belongs to game exp in spec/inventory.json, not pack base; fix products",
      'spec/data/exp/modes.json: mode exp-run has sourceId "ghost-mode", which is not a mode in spec/inventory.json; fix sourceId',
      "spec/data/exp/pack.json: product exp-2021-en is not a product in spec/inventory.json; fix products",
      "spec/inventory.json: product x-en has game ghost, which is not a pack; add spec/data/ghost/pack.json or fix the game",
      'spec/inventory.json: mode base is claimed by several pack modes (spec/data/base/mode.json mode base, spec/data/exp/modes.json mode exp-alt); keep exactly one with id or sourceId "base"',
      'spec/inventory.json: mode orphan is played by no pack mode; declare a mode with id or sourceId "orphan" in a pack\'s mode or modes file',
    ]);
  });

  test("card attach rules run on cards with {use} references expanded, labelled by pack file", () => {
    const grab = { id: "lib-grab", summary: "Take control.", surfaces: ["card"], with: { type: "object", additionalProperties: false }, effect: { kind: "gain-target-control", trigger: "on-attach" }, examples: [{ with: {}, expands: { kind: "gain-target-control", trigger: "on-attach" } }] };
    expect(recordErrorsOf((files) => {
      files["spec/data/lib/behaviours.json"] = { behaviours: [grab] };
      files["spec/data/base/action-cards.json"] = { cards: [
        { id: "move" },
        { id: "tag", attach: { as: "block", class: "drone" } },
        { id: "hack", attach: { as: "pawn", delete: 1, grants: ["delete"] } },
        { id: "peek", attach: { as: "block", controllerHand: true, forbiddenDestinations: ["core"] } },
        { id: "seize", attach: { as: "pawn" }, effects: [{ use: "lib-grab" }] },
      ] };
    })).toEqual([
      "base/action-cards.json card tag target-class restrictions require a pawn or enemy attachment",
      "base/action-cards.json card hack has incompatible printed Delete fields",
      "base/action-cards.json card peek hand visibility requires a pawn attachment",
      "base/action-cards.json card peek movement restrictions require a pawn attachment",
      "base/action-cards.json card seize has unsupported attachment control timing/target/cost",
    ]);
  });

  test("block slot {use} references expand in the library of the pack's closure", () => {
    expect(recordErrorsOf((files) => {
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true, effects: { inCybernet: { use: "ghost" } } }] };
    })).toEqual(['base/blocks.json: core: unknown behaviour "ghost" at blocks[0].effects.inCybernet']);
  });
});

describe("pack-lib: materialization (T-DATA-034)", () => {
  const materializationOf = (edit: (files: Files) => void): string[] => {
    const root = fixture(edit);
    return packErrors(root, readPackRegistry(root), packContext(root), "materialization");
  };
  const patch = (files: Files, id: string, patches: unknown[]): void => { pack(files, id).patches = patches; };

  test("canonical modes compose and their play sets pass", () => {
    expect(packErrors(repoRoot, readPackRegistry(repoRoot), packContext(repoRoot), "materialization")).toEqual([]);
    const { modes, errors } = materializeAllModes(repoRoot, readPackRegistry(repoRoot));
    expect(errors).toEqual([]);
    expect([...modes.keys()]).toEqual([
      // Registry-wide dependency order: Speedrunners before the packs that depend on it (the homebrew demo pack
      // neon-heist, T-DATA-042, then Shadowraiders).
      "speedrunners/speedrunners", "speedrunners/speedrunners-quick-match", "neon-heist/neon-heist-run", "shadowraiders/shadowraiders", "shadowraiders/chaos", "shadowraiders/outbreak",
      "shadowraiders/total-war", "shadowraiders/strategic-alliance", "shadowraiders/cyber-revolution", "shadowraiders/total-war-chaos",
    ]);
    expect(modes.get("shadowraiders/outbreak")!.composition.playPacks).toEqual(["speedrunners", "shadowraiders"]);
    expect(modes.get("shadowraiders/shadowraiders")!.composition.collections.blocks).toHaveLength(24);
    expect(modes.get("neon-heist/neon-heist-run")!.composition.playPacks).toEqual(["speedrunners", "neon-heist"]);
  });

  test("the playable fixture passes; materialize composes one mode", () => {
    const root = fixture();
    const registry = readPackRegistry(root);
    expect(packErrors(root, registry, packContext(root), "materialization")).toEqual([]);
    expect(materialize(root, registry, "exp").playPacks).toEqual(["base", "exp"]);
    expect(materialize(root, registry, "exp", "base").playPacks).toEqual(["base"]);
    expect(() => materialize(root, registry, "base", "exp-run")).toThrow('unknown mode "exp-run"');
  });

  test("a mode without setup steps must be executable", () => {
    expect(materializationOf((files) => {
      files["spec/data/base/action-cards.json"] = { cards: [] };
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true }, { id: "rim", provisional: true }] };
      files["spec/data/base/pawns.json"] = { pawns: [{ id: "runner" }] };
      files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run" }] };
    })).toEqual([
      "spec/data/base/mode.json: mode base (packs base) has no setup steps, so it must be executable, but no played pack declares cards; play a pack with cards or add setup steps (T-PLAY-002)",
      "spec/data/base/mode.json: mode base (packs base) has no setup steps, so it must put exactly one isCentralCore block in play, not 0; fix isCentralCore or the mode's expansions",
      "spec/data/base/mode.json: mode base (packs base) has no setup steps, so it needs a starter pawn (isStarter) in play; mark one or fix the mode's expansions",
      "spec/data/exp/modes.json: mode exp-run (packs exp) has no setup steps, so it must be executable, but no played pack declares blocks; play a pack with blocks or add setup steps (T-PLAY-002)",
      "spec/data/exp/modes.json: mode exp-run (packs exp) has no setup steps, so it must be executable, but no played pack declares pawns; play a pack with pawns or add setup steps (T-PLAY-002)",
      "spec/data/exp/modes.json: mode exp-run (packs exp) has no setup steps, so it must be executable, but no played pack declares cards; play a pack with cards or add setup steps (T-PLAY-002)",
    ]);
    expect(materializationOf((files) => { files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run", setup: [{ step: "later" }] }] }; })).toEqual([]);
  });

  test("references close within each play set", () => {
    const declare = (files: Files, collection: "controlCards" | "threats" | "missions", records: unknown[]): void => {
      (pack(files, "exp").files as Pack)[collection] = { path: DEFAULT_FILE[collection], schema: COLLECTION_SCHEMA[collection] };
      files[`spec/data/exp/${DEFAULT_FILE[collection]}`] = { [collection]: records };
    };
    expect(materializationOf((files) => {
      declare(files, "controlCards", [{ id: "cc-core", subject: { kind: "block", id: "core" } }, { id: "cc-ghost", subject: { kind: "pawn", id: "ghost" } }]);
      declare(files, "missions", [{ id: "heist", reward: { pawnId: "ghost" } }]);
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true, spaces: [{ id: "s1", threatId: "guard" }] }] };
    })).toEqual([
      // One message per dangling reference, naming every mode that reaches it.
      "spec/data/base/blocks.json: block core space s1 threatId guard is not in the play sets of modes base (packs base), exp-run (packs base, exp); fix threatId or play the pack that declares it",
      "spec/data/exp/control-cards.json: control card cc-ghost subject pawn ghost is not in the play set of mode exp-run (packs base, exp); fix the subject or play the pack that declares it",
      "spec/data/exp/missions.json: mission heist reward pawnId ghost is not in the play set of mode exp-run (packs base, exp); fix pawnId or play the pack that declares it",
    ]);
    // A threat available in the play set closes the reference.
    expect(materializationOf((files) => {
      declare(files, "threats", [{ id: "guard" }]);
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true, spaces: [{ id: "s1", threatId: "guard" }] }] };
    })).toEqual(["spec/data/base/blocks.json: block core space s1 threatId guard is not in the play set of mode base (packs base); fix threatId or play the pack that declares it"]);
  });

  test("source rules run once per message on the expanded play set", () => {
    const errors = materializationOf((files) => { files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", isCentralCore: true }] }; });
    // Two modes play the block; each message appears once.
    expect(errors).toEqual(["core: edges must be open exactly where a space owns the ring zone", "core: verified blocks require exact printed ICE faces", "core: bonus count must match exact corners", "core: boundaries must match open edges and authored spaces"]);
  });

  test("a mode or patch that does not compose is reported once", () => {
    expect(materializationOf((files) => { patch(files, "exp", [{ op: "extend", collection: "blocks", target: "nope", id: "exp-x", set: {} }]); })).toEqual([
      'spec/data/exp/pack.json: mode exp-run does not compose: pack exp patch exp-x: blocks target "nope" is not available; fix the pack descriptors or records it names',
    ]);
    // A pack without modes is composed only to surface its patch errors.
    expect(materializationOf((files) => {
      delete pack(files, "exp").defaultMode;
      pack(files, "exp").kind = "promo";
      files["spec/data/exp/modes.json"] = { modes: [] };
      patch(files, "exp", [{ op: "extend", collection: "blocks", target: "core", id: "exp-x", set: { id: "y" } }]);
    })).toEqual(["spec/data/exp/pack.json: pack does not compose: pack exp patch exp-x: set may not change id or expansion; fix the pack descriptors or records it names"]);
  });

  test("a composition failure is reported by the lowest pack reaching it, against the pack it blames", () => {
    // Pack alpha (sorting before base) depends on base: base's own mode reports base's duplicate first, once.
    const withAlpha = (files: Files): void => {
      files["spec/data/alpha/pack.json"] = { packVersion: 1, id: "alpha", name: "Alpha", kind: "expansion", dependsOn: ["base"], defaultMode: "alpha-run", files: { modes: { path: DEFAULT_FILE.modes, schema: COLLECTION_SCHEMA.modes } } };
      files["spec/data/alpha/modes.json"] = { modes: [{ id: "alpha-run", expansions: ["base", "alpha"] }] };
    };
    expect(materializationOf((files) => {
      withAlpha(files);
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true }, { id: "core", provisional: true }] };
    })).toEqual(['spec/data/base/pack.json: mode base does not compose: duplicate blocks id "core" in pack base; fix the pack descriptors or records it names']);
    // A library is never composed as a root, so its bad patch is reached through a dependent pack's mode but blamed on the library.
    expect(materializationOf((files) => { patch(files, "lib", [{ op: "extend", collection: "blocks", target: "nope", id: "lib-x", set: {} }]); })).toEqual([
      'spec/data/lib/pack.json: mode base of pack base does not compose: pack lib patch lib-x: blocks target "nope" is not available; fix the pack descriptors or records it names',
    ]);
  });

  test("extend results are checked like records", () => {
    const where = "spec/data/exp/pack.json: pack exp patch";
    expect(materializationOf((files) => {
      files["spec/data/base/blocks.json"] = { blocks: [{ id: "core", provisional: true, isCentralCore: true, effects: { inCybernet: { kind: "gain-bonus", amount: 1 } } }] };
      patch(files, "exp", [
        { op: "extend", collection: "blocks", target: "core", id: "exp-a", set: { name: 7, isCentralCore: null, layoutId: "hex-19" } },
        { op: "extend", collection: "blocks", target: "core", id: "exp-b", set: { isCentralCore: null, effects: { inCybernet: { op: "gain-bonus" } } } },
        { op: "extend", collection: "cards", target: "move", id: "exp-c", set: { attach: { as: "pawn", phaseEffects: [{ use: "lib-x" }] } } },
        { op: "extend", collection: "blocks", target: "core", id: "exp-d", set: { isCentralCore: null, effects: { underControl: { use: "ghost" } } } },
        { op: "extend", collection: "cards", target: "move", id: "exp-e", set: { attach: { as: "block", controllerHand: true } } },
      ]);
    })).toEqual([
      `${where} exp-a builds block exp-a where $.name must be a string (spec/schema/block.schema.json); fix set`,
      "exp/pack.json block exp-a must use a layout declared in spec/data/block-layouts.json",
      `${where} exp-b: set at effects.inCybernet must null amount, kind to replace the effect`,
      `${where} exp-c: set has a {use} behaviour reference at attach.phaseEffects[0]; the loaders expand references only at block slots and card effects (T-DATA-012)`,
      `${where} exp-d: unknown behaviour "ghost" at patches[3].set.effects.underControl`,
      "exp/pack.json card exp-e hand visibility requires a pawn attachment",
      // The source rules then run on the play set, extend results included.
      "exp-a: unknown layoutId hex-19",
    ]);
  });

  test("homebrew extend results are provisional", () => {
    const errors = materializationOf((files) => {
      files["spec/data/brew/pack.json"] = { packVersion: 1, id: "brew", name: "Brew", kind: "homebrew", dependsOn: ["exp"], defaultMode: "brew-run", files: { modes: { path: "modes.json", schema: COLLECTION_SCHEMA.modes } }, patches: [{ op: "extend", collection: "pawns", target: "runner", id: "brew-runner", set: { isStarter: null } }] };
      files["spec/data/brew/modes.json"] = { modes: [{ id: "brew-run", expansions: ["base", "brew"], provisional: true }] };
    });
    expect(errors).toEqual(['spec/data/brew/pack.json: pack brew patch brew-runner builds pawn brew-runner without "provisional": true; homebrew content is never source-verified, add "provisional": true to set']);
  });

  test("modeOwner finds the pack whose mode plays an inventory mode", () => {
    const registry = readPackRegistry(repoRoot);
    expect(modeOwner(repoRoot, registry, "speedrunners")).toBe("speedrunners");
    expect(modeOwner(repoRoot, registry, "outbreak")).toBe("shadowraiders");
    expect(() => modeOwner(repoRoot, registry, "ghost")).toThrow("inventory mode ghost is claimed by no pack mode");
    const root = fixture((files) => { files["spec/data/exp/modes.json"] = { modes: [{ id: "exp-run", sourceId: "base", expansions: ["base", "exp"] }] }; });
    expect(() => modeOwner(root, readPackRegistry(root), "base")).toThrow("inventory mode base is claimed by modes of several packs (base, exp)");
  });

  test("rulePrefixPattern opens the rule-id prefix and checks membership against rules.prefix (T-DATA-037)", () => {
    const canonical = rulePrefixPattern(readPackRegistry(repoRoot));
    expect(canonical.group).toBe(RULE_PREFIX);
    expect(["SR", "SH", "NEO", "XY"].map(canonical.registered)).toEqual([true, true, false, false]);
    const rule = new RegExp(`^${canonical.group}-[A-Z]+-\\d{3}$`);
    expect(["SR-TURN-005", "NEO-HEIST-001", "ABCD-X-001"].map((id) => rule.exec(id)?.[1])).toEqual(["SR", "NEO", "ABCD"]);
    expect(rule.test("S-TURN-005") || rule.test("ABCDE-TURN-005")).toBe(false);
    const root = fixture((files) => { (files["spec/data/exp/pack.json"] as Pack).rules = { prefix: "EXP", transcripts: [] }; });
    const registry = readPackRegistry(root);
    expect(["BA", "EXP"].map(rulePrefixPattern(registry).registered)).toEqual([true, true]);
    expect(packByRulePrefix(registry).get("EXP")?.id).toBe("exp");
  });

  test("every literal rule-id prefix in the tools and schemas matches RULE_PREFIX and pack.schema rules.prefix (T-DATA-037)", () => {
    const inner = RULE_PREFIX.slice(1, -1);
    const schema = JSON.parse(readFileSync(join(repoRoot, PACK_SCHEMA_PATH), "utf8")) as { properties: { rules: { properties: { prefix: { pattern: string } } } } };
    expect(schema.properties.rules.properties.prefix.pattern).toBe(`^${inner}$`);
    // Any `[A-Z]{n,m}-[A-Z]+-` rule-id shape (capturing or not) must use the same quantifier as RULE_PREFIX.
    const shape = /\[A-Z\]\{(\d+),(\d+)\}\)?-\[A-Z\]\+-/g;
    const sources = ["tools/task-lib.ts", "tools/rules-coverage.ts", "tools/validate-docs.ts", "tools/ops-lib.ts", "spec/schema/behaviour.schema.json", "spec/schema/work-queue.schema.json", "spec/schema/ops-catalog.schema.json"];
    for (const path of sources) {
      const found = [...readFileSync(join(repoRoot, path), "utf8").matchAll(shape)].map((match) => `[A-Z]{${match[1]},${match[2]}}`);
      expect({ path, nonEmpty: found.length > 0 }).toEqual({ path, nonEmpty: true });
      expect({ path, prefixes: [...new Set(found)] }).toEqual({ path, prefixes: [inner] });
    }
  });
});

describe("pack-lib: recipe targets (T-DATA-034)", () => {
  const registry = (): ReturnType<typeof readPackRegistry> => readPackRegistry(fixture());
  const blocks = { path: "spec/data/base/blocks.json", collection: "blocks", schema: COLLECTION_SCHEMA.blocks };
  const recipe = (targets: Array<{ path: string; collection: string; schema: string }>, game = "base") => ({ game, path: `spec/ingest/${game}.recipe.json`, targets });

  test("the canonical recipes promote into declared pack files", () => {
    const recipes = [["speedrunners", "spec/ingest/speedrunners.recipe.json"], ["shadowraiders", "spec/ingest/shadowraiders.recipe.json"]].map(([game, path]) => {
      const tree = JSON.parse(readFileSync(join(repoRoot, path!), "utf8")) as { profiles: Array<{ target?: { path: string; collection: string; schema: string } }> };
      return { game: game!, path: path!, targets: tree.profiles.flatMap((profile) => (profile.target ? [profile.target] : [])) };
    });
    // Shadowraiders' block and card targets are not imported yet, so they do not exist and are not declared.
    expect(recipeTargetErrors(readPackRegistry(repoRoot), recipes, (path) => existsSync(join(repoRoot, path)))).toEqual({ errors: [], undeclared: [] });
  });

  test("a target must equal the declared file, and each distinct target is reported once", () => {
    const moved = { ...blocks, path: "spec/data/base/blocks2.json" };
    expect(recipeTargetErrors(registry(), [recipe([blocks, moved, moved])], () => true)).toEqual({
      errors: [`spec/ingest/base.recipe.json target spec/data/base/blocks2.json (${COLLECTION_SCHEMA.blocks}) differs from the blocks file pack base declares, spec/data/base/blocks.json (${COLLECTION_SCHEMA.blocks}); make the recipe target and spec/data/base/pack.json agree`],
      undeclared: [],
    });
  });

  test("an undeclared target fails once it exists; a recipe game that is not a pack is skipped", () => {
    const threats = { path: "spec/data/base/threats.json", collection: "threats", schema: COLLECTION_SCHEMA.threats };
    expect(recipeTargetErrors(registry(), [recipe([threats, threats])], () => false)).toEqual({ errors: [], undeclared: [] });
    expect(recipeTargetErrors(registry(), [recipe([threats, threats])], () => true)).toEqual({
      errors: ["spec/ingest/base.recipe.json target spec/data/base/threats.json exists but pack base does not declare its threats file; declare it before importing records: bun tools/scaffold.ts pack-file base threats (see DOCS/work-queue.md#pack-file)"],
      undeclared: [threats],
    });
    expect(recipeTargetErrors(registry(), [recipe([threats], "nope")], () => true)).toEqual({ errors: [], undeclared: [] });
  });
});

describe("pack-lib: manifest entries (T-DATA-034, T-DATA-036)", () => {
  test("v2 reproduces the canonical validation manifest byte-for-byte", () => {
    const manifest = JSON.parse(readFileSync(join(repoRoot, "spec/validation/manifest.json"), "utf8")) as { manifestVersion: number; generatedBy: string; entries: unknown[] };
    expect([manifest.manifestVersion, manifest.generatedBy]).toEqual([2, "tools/validate-spec.ts"]);
    expect(JSON.stringify(manifestEntries(repoRoot, readPackRegistry(repoRoot), 2))).toBe(JSON.stringify(manifest.entries));
  });

  test("v1 lists a pack's own files, its closure's library files and the layouts only when it declares blocks", () => {
    const root = fixture();
    const entries = manifestEntries(root, readPackRegistry(root), 1);
    expect(entries.map((entry) => [entry.expansion, entry.files.map((file) => file.path)])).toEqual([
      ["base", [
        "spec/data/base/action-cards.json", "spec/data/base/blocks.json", "spec/data/base/mode.json", "spec/data/base/pawns.json",
        "spec/data/block-layouts.json", "spec/data/lib/behaviours.json",
        "spec/schema/action-card.schema.json", "spec/schema/behaviour.schema.json", "spec/schema/block-layout.schema.json", "spec/schema/block.schema.json", "spec/schema/mode.schema.json", "spec/schema/pawn.schema.json",
      ]],
      ["exp", ["spec/data/exp/modes.json", "spec/data/lib/behaviours.json", "spec/schema/behaviour.schema.json", "spec/schema/mode.schema.json"]],
    ].filter(([id]) => id !== "base"));
    // The fixture has no block-layout schema, so base's entry is left out until every file it lists exists.
    const complete = fixture((files) => { files["spec/schema/block-layout.schema.json"] = { type: "object" }; });
    expect(manifestEntries(complete, readPackRegistry(complete), 1).map((entry) => entry.expansion)).toEqual(["base", "exp"]);
  });

  test("v2 entries are whole closures keyed by pack", () => {
    const entries = manifestEntries(repoRoot, readPackRegistry(repoRoot), 2);
    expect(entries.map((entry) => [entry.pack, entry.files.length])).toEqual([["neon-heist", 22], ["shadowraiders", 26], ["shared", 4], ["speedrunners", 18]]);
    expect(entries.find((entry) => entry.pack === "shared")!.files.map((file) => file.path)).toEqual([
      "spec/data/shared/behaviours.json", "spec/data/shared/pack.json", "spec/schema/behaviour.schema.json", "spec/schema/pack.schema.json",
    ]);
    // Addendum S6 (b): the speedrunners closure, and shadowraiders as that closure plus its own pack.
    const speedrunners = [
      "spec/data/block-layouts.json", "spec/data/shared/behaviours.json", "spec/data/shared/pack.json",
      "spec/data/speedrunners/action-cards.json", "spec/data/speedrunners/blocks.json", "spec/data/speedrunners/control-cards.json",
      "spec/data/speedrunners/mode.json", "spec/data/speedrunners/modes.json", "spec/data/speedrunners/pack.json", "spec/data/speedrunners/pawns.json",
      "spec/schema/action-card.schema.json", "spec/schema/behaviour.schema.json", "spec/schema/block-layout.schema.json", "spec/schema/block.schema.json",
      "spec/schema/control-card.schema.json", "spec/schema/mode.schema.json", "spec/schema/pack.schema.json", "spec/schema/pawn.schema.json",
    ];
    expect(entries.find((entry) => entry.pack === "speedrunners")!.files.map((file) => file.path)).toEqual(speedrunners);
    expect(entries.find((entry) => entry.pack === "shadowraiders")!.files.map((file) => file.path).sort()).toEqual([
      ...speedrunners,
      "spec/data/shadowraiders/action-cards.json", "spec/data/shadowraiders/blocks.json", "spec/data/shadowraiders/pawns.json",
      "spec/data/shadowraiders/control-cards.json", "spec/data/shadowraiders/modes.json",
      "spec/data/shadowraiders/pack.json", "spec/data/shadowraiders/threats.json",
      "spec/schema/threat.schema.json",
    ].sort());
    // Addendum P6-1 (c): the homebrew demo pack's entry is the speedrunners closure plus its own four files.
    expect(entries.find((entry) => entry.pack === "neon-heist")!.files.map((file) => file.path).sort()).toEqual([
      ...speedrunners,
      "spec/data/neon-heist/action-cards.json", "spec/data/neon-heist/behaviours.json", "spec/data/neon-heist/modes.json", "spec/data/neon-heist/pack.json",
    ].sort());
    const paths = entries.flatMap((entry) => entry.files.map((file) => file.path));
    for (const excluded of ["spec/schema/effect.schema.json", "spec/engine/ops.json", "spec/data/block-layout-overrides.json"]) expect(paths).not.toContain(excluded);
  });
});
