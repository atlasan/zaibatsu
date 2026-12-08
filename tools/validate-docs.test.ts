import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { validateDocs } from "./validate-docs.ts";

const repoRoot = resolve(import.meta.dir, "..");

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function write(root: string, path: string, text: string): void {
  const fullPath = join(root, path);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, text);
}

function rule(id = "SR-SETUP-001", source: string | null = "sp-en-rulebook"): string {
  const sourceLine = source ? `- **Source:** \`${source}\` — p. 1, “Fixture”.\n` : "";
  return `# Fixture rule module\n\n## ${id} — Fixture rule\n\n${sourceLine}- **Applies to:** Speedrunners.\n- **Maturity:** planned.\n- **Rule:** The fixture rule is normative.\n`;
}

/** A minimal content pack whose rule docs live at DOCS/rules/<id>.md and DOCS/rules/<id>/ (ADR-0028). */
function pack(root: string, id: string, prefix: string | null): void {
  write(root, `spec/data/${id}/pack.json`, JSON.stringify({ packVersion: 1, id, name: id, kind: "base", dependsOn: [], files: {}, ...(prefix ? { rules: { prefix, transcripts: [] } } : {}) }));
}

function fixture(options: { extraModule?: string; badAnchor?: boolean; unregistered?: boolean; source?: string; missingSource?: boolean } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "zaibatsu-docs-"));
  roots.push(root);
  mkdirSync(join(root, "spec/schema"), { recursive: true });
  cpSync(join(repoRoot, "spec/schema/pack.schema.json"), join(root, "spec/schema/pack.schema.json"));
  pack(root, "speedrunners", "SR");
  pack(root, "shadowraiders", "SH");
  const documents = [
    { id: "speed-landing", path: "DOCS/rules/speedrunners.md", title: "Speedrunners landing", class: "ruleset" },
    { id: "shadow-landing", path: "DOCS/rules/shadowraiders.md", title: "Shadowraiders landing", class: "ruleset" },
    { id: "speed-module", path: "DOCS/rules/speedrunners/setup.md", title: "Fixture rule module", class: "rule-module" },
  ];
  if (options.extraModule) documents.push({ id: "speed-module-two", path: "DOCS/rules/speedrunners/extra.md", title: "Fixture extra module", class: "rule-module" });
  write(root, "DOCS/registry.json", JSON.stringify({
    registryVersion: 1,
    exemptPrefixes: ["DOCS/adr/", "DOCS/rules/transcripts/"],
    documents: documents.map((document) => ({ ...document, canonical: true, owner: "rules", authority: "derived", relatedArtifacts: [] })),
  }));
  write(root, "DOCS/artifacts/source-catalog.json", JSON.stringify({ assets: [{ id: "sp-en-rulebook" }] }));
  write(root, "DOCS/rules/speedrunners.md", `# Speedrunners landing\n\n[Setup](speedrunners/setup.md)${options.extraModule ? "\n[Extra](speedrunners/extra.md)" : ""}${options.badAnchor ? "\n[Broken](speedrunners/setup.md#missing)" : ""}\n`);
  write(root, "DOCS/rules/shadowraiders.md", "# Shadowraiders landing\n");
  write(root, "DOCS/rules/speedrunners/setup.md", rule("SR-SETUP-001", options.missingSource ? null : options.source));
  if (options.extraModule) write(root, "DOCS/rules/speedrunners/extra.md", rule(options.extraModule));
  if (options.unregistered) write(root, "DOCS/unregistered.md", "# Unregistered\n");
  return root;
}

describe("validateDocs", () => {
  test("accepts a registered sourced ruleset", () => {
    expect(validateDocs(fixture())).toEqual([]);
  });

  test("rejects duplicate rule IDs", () => {
    expect(validateDocs(fixture({ extraModule: "SR-SETUP-001" }))).toContain("duplicate rule id SR-SETUP-001");
  });

  test("rejects a missing source locator target", () => {
    expect(validateDocs(fixture({ source: "missing-source" }))).toContain("DOCS/rules/speedrunners/setup.md rule SR-SETUP-001 references unknown source missing-source");
  });

  test("rejects a missing source locator", () => {
    expect(validateDocs(fixture({ missingSource: true }))).toContain("DOCS/rules/speedrunners/setup.md rule SR-SETUP-001 needs a source id and locator");
  });

  test("rejects broken local anchors", () => {
    expect(validateDocs(fixture({ badAnchor: true }))).toContain("DOCS/rules/speedrunners.md links to missing anchor speedrunners/setup.md#missing");
  });

  test("rejects an unregistered authored document", () => {
    expect(validateDocs(fixture({ unregistered: true }))).toContain("governed document is not registered: DOCS/unregistered.md");
  });

  test("accepts absent optional transcript renders in a clean checkout", () => {
    const root = fixture();
    write(root, "DOCS/rules/transcripts/rendered.md", "# Rendered evidence\n\n[Pages](../../../tmp/ruletext/pages/sp-en-rulebook)\n[Page](../../../tmp/ruletext/pages/sp-en-rulebook/page-001.png)\n");
    expect(validateDocs(root)).toEqual([]);
  });

  test("still rejects missing authored links and lookalike render directories", () => {
    const root = fixture();
    write(root, "DOCS/rules/transcripts/rendered.md", "# Broken evidence\n\n[Wrong directory](../../../tmp/ruletext/pages-other/sp-en-rulebook/page-001.png)\n[Missing document](../../../tmp/ruletext/pages/sp-en-rulebook/notes.md)\n");
    expect(validateDocs(root).filter(error => error.includes("links to missing"))).toHaveLength(2);
  });

  test("takes rule prefixes from the content packs, including a three-letter prefix", () => {
    const root = fixture();
    pack(root, "neon-heist", "NEO");
    write(root, "DOCS/registry.json", JSON.stringify({
      registryVersion: 1,
      exemptPrefixes: ["DOCS/adr/", "DOCS/rules/transcripts/"],
      documents: [
        { id: "speed-landing", path: "DOCS/rules/speedrunners.md", title: "Speedrunners landing", class: "ruleset" },
        { id: "shadow-landing", path: "DOCS/rules/shadowraiders.md", title: "Shadowraiders landing", class: "ruleset" },
        { id: "speed-module", path: "DOCS/rules/speedrunners/setup.md", title: "Fixture rule module", class: "rule-module" },
        { id: "neon-landing", path: "DOCS/rules/neon-heist.md", title: "Neon landing", class: "ruleset" },
        { id: "neon-module", path: "DOCS/rules/neon-heist/heists.md", title: "Fixture rule module", class: "rule-module" },
      ].map((document) => ({ ...document, canonical: true, owner: "rules", authority: "derived", relatedArtifacts: [] })),
    }));
    write(root, "DOCS/rules/neon-heist.md", "# Neon landing\n\n[Heists](neon-heist/heists.md)\n");
    write(root, "DOCS/rules/neon-heist/heists.md", rule("NEO-HEIST-001"));
    expect(validateDocs(root)).toEqual([]);
    write(root, "DOCS/rules/neon-heist/heists.md", `${rule("NEO-HEIST-001")}\n## SR-HEIST-002 — Misfiled\n\n- **Source:** \`sp-en-rulebook\` — p. 2.\n- **Applies to:** Neon.\n- **Maturity:** planned.\n- **Rule:** Misfiled.\n\n## ZZZ-HEIST-003 — Unknown\n\n- **Source:** \`sp-en-rulebook\` — p. 3.\n- **Applies to:** Neon.\n- **Maturity:** planned.\n- **Rule:** Unknown.\n`);
    expect(validateDocs(root)).toEqual([
      "DOCS/rules/neon-heist/heists.md rule SR-HEIST-002 uses the wrong game prefix",
      "DOCS/rules/neon-heist/heists.md rule ZZZ-HEIST-003 uses prefix ZZZ, which no content pack declares as rules.prefix (spec/data/<pack>/pack.json)",
    ]);
  });

  test("requires every rules directory to be a pack with rules and every rules pack to have a landing page", () => {
    const root = fixture();
    write(root, "DOCS/rules/orphan/notes.txt", "not markdown\n");
    pack(root, "neon-heist", "NEO");
    pack(root, "plain", null);
    expect(validateDocs(root)).toEqual([
      "DOCS/rules/orphan/ is not a pack with rules.prefix; add rules to spec/data/orphan/pack.json or move the directory",
      "missing neon-heist rules landing page",
    ]);
  });

  test("reports content packs that do not decode", () => {
    const root = fixture();
    write(root, "spec/data/broken/pack.json", JSON.stringify({ packVersion: 1, id: "broken", name: "Broken", kind: "base", dependsOn: [], files: {}, extra: true }));
    expect(validateDocs(root)).toContain(`spec/data/broken/pack.json: pack broken: unknown field "extra"`);
  });
});
