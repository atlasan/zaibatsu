// Agent work queue: small, independent, checkable work items derived from the
// tracked ledgers (rules coverage, rule modules, recipes and spec/data) plus
// live items from git-ignored vision candidates. Producers are registered in
// PRODUCERS; tools/work-queue.ts writes tasks/queue.json from the tracked ones.
// See DOCS/work-queue.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { markdownAnchors } from "./docs-lib.ts";
import { profileForArtifact, recipeFiles, repoRoot, targetFor, type IngestRecipe, type IngestTarget } from "./ingest-lib.ts";
import { decodePack, PACK_COLLECTIONS, type Pack, type PackCollection } from "../impl/ts/src/data/packs.ts";
import { COLLECTION_KIND, DEFAULT_FILE, packByRulePrefix } from "./pack-lib.ts";
import { driftReport, type ArtifactDrift } from "./promote.ts";

export const QUEUE_PATH = "tasks/queue.json";
export const QUEUE_SCHEMA_PATH = "spec/schema/work-queue.schema.json";
export const GUIDE_PATH = "DOCS/work-queue.md";

export type QueueStatus = "open" | "blocked";
export interface QueueRefs { coverage?: string; rule?: string; record?: string; asset?: string; artifact?: string; module?: string; anchor?: string; code?: string; op?: string; pack?: string; collection?: string }
export interface QueueSource { artifactId: string; locator: string }
export interface QueueItem {
  id: string; type: string; title: string; game: string; priority: number; status: QueueStatus;
  refs: QueueRefs; sources: QueueSource[]; tasks: string[]; blockedBy: string[];
  touches: string[]; lane: string; acceptance: string[]; guide: string;
}
export interface QueueInput { path: string; sha256: string }
export interface WorkQueue {
  queueVersion: 1; generatedBy: "tools/work-queue.ts"; inputs: QueueInput[];
  counts: { byType: Record<string, number>; byGame: Record<string, number>; byStatus: Record<string, number> };
  items: QueueItem[];
}

export interface CoverageEntry {
  id: string; title: string; game: string; kind: string; source: string; locator: string; sourceStatus: string;
  runtime: "planned" | "partial" | "implemented" | "informational"; mechanics: string[]; records: string[]; gaps: string[];
}
export interface RuleHeading { id: string; title: string; module: string; game: string; anchor: string; source: QueueSource | null; sources: QueueSource[] }
interface ImplementationClaim { id: string; sources?: QueueSource[] }
/** One unresolved-interpretation marker in a registered rule module. `cites` are the task ids that name it. */
export interface GateMarker { code: string; cites: string[]; module: string; game: string; rule: RuleHeading | null; line: number; text: string }

/** Reads repository files once and remembers each one's hash as a queue input. */
export class InputReader {
  private readonly files = new Map<string, Buffer>();
  constructor(readonly root: string) {}
  exists(path: string): boolean { return this.files.has(path) || existsSync(join(this.root, path)); }
  text(path: string): string {
    let bytes = this.files.get(path);
    if (!bytes) { bytes = readFileSync(join(this.root, path)); this.files.set(path, bytes); }
    return bytes.toString("utf8");
  }
  json<T>(path: string): T { return JSON.parse(this.text(path)) as T; }
  list(): QueueInput[] {
    return [...this.files.entries()].map(([path, bytes]) => ({ path, sha256: createHash("sha256").update(bytes).digest("hex") })).sort((a, b) => compare(a.path, b.path));
  }
}

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const uniq = (values: string[]): string[] => [...new Set(values)];
const sortedUniq = (values: string[]): string[] => uniq(values).sort(compare);

/** Every backlog task id a text cites, in order of appearance, expanding `T-RULES-030/031` to both ids. */
export function citedTaskIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(/\bT-([A-Z]+)-(\d+)((?:\/\d+)*)/g)) {
    ids.push(`T-${match[1]}-${match[2]}`);
    for (const extra of (match[3] ?? "").split("/").filter(Boolean)) ids.push(`T-${match[1]}-${extra}`);
  }
  return uniq(ids);
}

/** Context shared by every producer; expensive lookups are memoized. */
export class ProducerContext {
  readonly read: InputReader;
  private memo = new Map<string, unknown>();
  constructor(readonly root: string) { this.read = new InputReader(root); }
  private once<T>(key: string, build: () => T): T {
    if (!this.memo.has(key)) this.memo.set(key, build());
    return this.memo.get(key) as T;
  }
  coverage(): CoverageEntry[] { return this.once("coverage", () => this.read.json<{ entries: CoverageEntry[] }>("spec/knowledge/coverage.json").entries); }
  /** Implementation claims by coverage id (their `sources` list every artifact, unlike coverage's single source). */
  claims(): Map<string, ImplementationClaim> {
    return this.once("claims", () => new Map(this.read.exists(IMPLEMENTATION_PATH)
      ? this.read.json<{ entries: ImplementationClaim[] }>(IMPLEMENTATION_PATH).entries.map((claim) => [claim.id, claim] as const) : []));
  }
  /** Predicate for backticked artifact ids: the source catalog when present, else the sp-/sh- naming pattern. */
  isArtifact(): (id: string) => boolean {
    return this.once("artifacts", () => {
      if (!this.read.exists(SOURCE_CATALOG_PATH)) return isArtifactId;
      const ids = new Set(this.read.json<{ assets: Array<{ id: string }> }>(SOURCE_CATALOG_PATH).assets.map((asset) => asset.id));
      return (id: string) => ids.has(id);
    });
  }
  /** Sources for a coverage entry: its implementation claim's list, else its Source text split per artifact. */
  sourcesFor(entry: CoverageEntry): QueueSource[] {
    const claimed = this.claims().get(entry.id)?.sources ?? [];
    if (claimed.length) return claimed.map(({ artifactId, locator }) => ({ artifactId, locator }));
    if (!entry.source) return [];
    const split = splitSources(`\`${entry.source}\` — ${entry.locator}`, this.isArtifact());
    return split.length ? split : [{ artifactId: entry.source, locator: entry.locator }];
  }
  recipes(): IngestRecipe[] {
    return this.once("recipes", () => recipeFiles(this.root).map((path) => this.read.json<IngestRecipe>(path.slice(this.root.length + 1).replaceAll("\\", "/"))));
  }
  ruleModules(): string[] {
    return this.once("modules", () => this.read.json<{ documents: Array<{ path: string; class: string }> }>("DOCS/registry.json").documents
      .filter((document) => document.class === "rule-module").map((document) => document.path).sort(compare));
  }
  rules(): Map<string, RuleHeading> {
    return this.once("rules", () => {
      const rules = new Map<string, RuleHeading>();
      for (const module of this.ruleModules()) for (const rule of ruleHeadings(module, this.read.text(module), this.isArtifact(), this.moduleGame(module))) {
        const prefix = this.packs().get(rule.game)!.rules!.prefix;
        if (!rule.id.startsWith(`${prefix}-`)) throw new Error(`${module}: rule ${rule.id} does not carry pack ${rule.game}'s rules.prefix ${prefix}`);
        rules.set(rule.id, rule);
      }
      return rules;
    });
  }
  gates(): GateMarker[] { return this.once("gates", () => this.ruleModules().flatMap((module) => gateMarkers(module, this.read.text(module), this.isArtifact(), this.moduleGame(module)))); }
  drift(): ArtifactDrift[] { return this.once("drift", () => driftReport(this.root)); }
  /** Gate queue ids whose naming task ids (task-form gates) or CODE (code-form gates) appear in these gaps. */
  gatesFor(gaps: string[]): string[] {
    const text = gaps.join("\n");
    const tasks = new Set(citedTaskIds(text));
    return sortedUniq(this.gates().filter((gate) => gate.cites.length
      ? gate.cites.some((id) => tasks.has(id))
      : new RegExp(`(?<![A-Z0-9-])${gate.code}(?![A-Z0-9-])`).test(text)).map(gateId));
  }
  /** Every content pack (ADR-0028) by id, each spec/data/<pack>/pack.json read through `read`, so the descriptors
   *  are queue inputs. Decoded strictly, as the loaders decode them; a directory without pack.json fails. */
  packs(): Map<string, Pack> {
    return this.once("packs", () => {
      const packs = new Map<string, Pack>();
      const dir = join(this.root, "spec/data");
      if (!existsSync(dir)) return packs;
      for (const name of readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(compare)) {
        const path = `spec/data/${name}/pack.json`;
        if (!this.read.exists(path)) throw new Error(`spec/data/${name}/ has no pack.json; every directory under spec/data/ is a content pack (DOCS/content-packs.md)`);
        packs.set(name, decodePack(name, this.read.text(path)));
      }
      return packs;
    });
  }
  /** The pack whose DOCS/rules/<pack>/ directory holds a rule module and whose rules.prefix starts its rule ids. */
  moduleGame(module: string): string {
    const dir = /^DOCS\/rules\/([^/]+)\//.exec(module)?.[1];
    if (dir === undefined || !this.packs().get(dir)?.rules) throw new Error(`rule module ${module} is not inside DOCS/rules/<pack>/ of a content pack with rules.prefix`);
    return dir;
  }
  /** Ids of records in a data collection file (for claimed-asset checks). */
  records(path: string, collection: string): Array<Record<string, unknown>> {
    if (!this.read.exists(path)) return [];
    const value = this.read.json<Record<string, unknown>>(path)[collection];
    return Array.isArray(value) ? value as Array<Record<string, unknown>> : [];
  }
}

/** A rule module's game by the DOCS/rules/<pack>/ convention; ProducerContext.moduleGame checks it against the packs. */
const gameOfModule = (path: string): string => path.split("/")[2] ?? "shared";

const ARTIFACT_ID = /^(?:sortme-)?(?:sp|sh)-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isArtifactId = (id: string): boolean => ARTIFACT_ID.test(id);

/**
 * Split a Source text such as "`a` — p.3; cross-check `b`, p.3" into one
 * {artifactId, locator} per backticked artifact id, in order. Backticked tokens
 * that are not artifact ids stay inside the locator. Exact duplicates collapse.
 */
export function splitSources(text: string, isArtifact: (id: string) => boolean = isArtifactId): QueueSource[] {
  const ids = [...text.matchAll(/`([^`\s]+)`/g)].filter((match) => isArtifact(match[1]!));
  const sources: QueueSource[] = [];
  for (const [index, match] of ids.entries()) {
    const next = ids[index + 1];
    let locator = text.slice(match.index! + match[0].length, next ? next.index! : text.length).replace(/^[\s—–:,;-]+/, "");
    if (next) locator = locator.replace(/(?:[\s;,(]|\b(?:cross-check(?:ed)?|see|and|also|with|against|plus)\b)+$/i, "");
    locator = locator.trim();
    if (!sources.some((source) => source.artifactId === match[1] && source.locator === locator)) sources.push({ artifactId: match[1]!, locator });
  }
  return sources;
}

/** Rule entries of a module. Rule ids carry an open prefix (pack.schema.json rules.prefix, two to four capitals). */
export function ruleHeadings(module: string, text: string, isArtifact: (id: string) => boolean = isArtifactId, game: string = gameOfModule(module)): RuleHeading[] {
  const rules: RuleHeading[] = [];
  for (const match of text.matchAll(/^## ([A-Z]{2,4}-[A-Z]+-\d+) — ([^\r\n]+)([\s\S]*?)(?=^## |$(?![\s\S]))/gm)) {
    const line = /\*\*Source:\*\* ([^\r\n]+)/.exec(match[3]!)?.[1] ?? "";
    const sources = splitSources(line, isArtifact);
    const heading = match[0].split(/\r?\n/)[0]!;
    rules.push({ id: match[1]!, title: match[2]!.trim(), module, game, anchor: [...markdownAnchors(heading)][0] ?? "", source: sources[0] ?? null, sources });
  }
  return rules;
}

/** Any line that looks like it opens an unresolved-interpretation marker, however it is decorated. */
const MARKER_CANDIDATE = /^\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*)*(?:\*\*|__|\*|_)?\s*unresolved\s+interpretation\b/i;
/** The two accepted forms, at the start of a paragraph line, bold including the colon. */
const MARKER = /^\*\*Unresolved interpretation(?: — ([^*:]+):| \(([^)]*)\):)\*\*/;
const MARKER_CODE = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+$/;
const TASK_ID = /^T-[A-Z]+-\d+$/;
/** The first task citation with its slash siblings, in short (`T-RULES-1/2`) or full (`T-RULES-1/T-RULES-2`) form. */
const TASK_GROUP = /T-([A-Z]+)-\d+(?:\/(?:T-\1-)?\d+)*/;
const MARKER_FORMS = "**Unresolved interpretation — CODE:** (CODE is UPPER-KEBAB with at least one hyphen) or **Unresolved interpretation (T-AREA-NNN[/NNN]):** at the start of a paragraph line";

/**
 * `**Unresolved interpretation — CODE:**` and `**Unresolved interpretation (T-RULES-NNN[/NNN], ...):**` markers.
 * Fails closed: a line that looks like a marker but does not parse throws, and so does a rule entry whose
 * heading or **Rule:** bullet says "unresolved" without carrying a marker.
 */
export function gateMarkers(module: string, text: string, isArtifact: (id: string) => boolean = isArtifactId, game: string = gameOfModule(module)): GateMarker[] {
  const lines = text.split(/\r?\n/);
  const rules = new Map(ruleHeadings(module, text, isArtifact, game).map((rule) => [rule.id, rule]));
  const markers: GateMarker[] = [];
  const declared = new Map<string, number>();
  const marked = new Set<string>();
  let current: RuleHeading | null = null;
  for (const [index, line] of lines.entries()) {
    const at = `${module}:${index + 1}`;
    const heading = /^## ([A-Z]{2,4}-[A-Z]+-\d+) — (.*)$/.exec(line);
    if (heading) {
      current = rules.get(heading[1]!) ?? null;
      if (current && /\bunresolved\b/i.test(heading[2]!)) declared.set(current.id, index + 1);
    } else if (/^## /.test(line)) current = null;
    if (current && /^\s*[-*]\s+\*\*Rule:\*\*.*\bunresolved\b/i.test(line) && !declared.has(current.id)) declared.set(current.id, index + 1);
    if (!MARKER_CANDIDATE.test(line)) continue;
    const marker = MARKER.exec(line);
    if (!marker) throw new Error(`${at}: malformed unresolved interpretation marker; write ${MARKER_FORMS}`);
    let code: string;
    let cites: string[];
    if (marker[1] !== undefined) {
      code = marker[1];
      if (!MARKER_CODE.test(code)) throw new Error(`${at}: unresolved interpretation CODE "${code}" must be UPPER-KEBAB with at least one hyphen`);
      cites = TASK_ID.test(code) ? [code] : [];
    } else {
      // The first task citation (with its /NNN siblings) names the gate; later ones ("inherited ...") are context.
      const group = TASK_GROUP.exec(marker[2]!)?.[0];
      if (!group) throw new Error(`${at}: unresolved interpretation marker (${marker[2]}) names no T- task id; write ${MARKER_FORMS}`);
      cites = citedTaskIds(group);
      code = cites[0]!;
    }
    if (current) marked.add(current.id);
    markers.push({ code, cites, module, game, rule: current, line: index + 1, text: line });
  }
  for (const [rule, line] of declared) {
    if (!marked.has(rule)) throw new Error(`${module}:${line}: ${rule} is described as unresolved but carries no marker; add ${MARKER_FORMS}`);
  }
  return markers;
}

export const gateId = (gate: GateMarker): string => `gate:${gate.code}`;
export const guideFor = (type: string): string => `${GUIDE_PATH}#${type}`;

const IMPLEMENTATION_PATH = "spec/knowledge/implementation.json";
const SOURCE_CATALOG_PATH = "DOCS/artifacts/source-catalog.json";
/** Engine work changes behaviour in both mirrors, their domain models and loaders, and possibly the rules data.
 *  `spec/data/<game>` is the pack directory, so it covers the pack's pack.json (a directory covers its contents). */
const ENGINE_TOUCHES = (game: string) => [
  "impl/go/internal/engine", "impl/go/internal/domain", "impl/go/internal/data", "impl/ts/src/engine", "impl/ts/src/domain", "impl/ts/src/data", "impl/ts/test", "golden",
  `spec/data/${game}`, "spec/schema", `spec/provenance/${game}.json`, "spec/validation/manifest.json", "DOCS/domain-model.md", `DOCS/rules/${game}`,
];
/** Generated knowledge files that any spec/data, doc or registry change can make stale. */
const KNOWLEDGE_TOUCHES = ["spec/knowledge/catalog.json", "spec/knowledge/relations.json"];
const LEDGER_TOUCHES = [IMPLEMENTATION_PATH, "spec/knowledge/coverage.json", ...KNOWLEDGE_TOUCHES, "DOCS/parity.md", "DOCS/rulebook-compatibility-matrix.md", "tasks/BACKLOG.md", QUEUE_PATH];
const QUEUE_CHECK = "bun tools/work-queue.ts --check";
const KNOWLEDGE_CHECK = "bun tools/build-knowledge.ts --check";
const ENGINE_ACCEPTANCE = ["bun tools/validate-spec.ts", KNOWLEDGE_CHECK, "bun tools/rules-coverage.ts --check", "bun test", "(cd impl/go && go test ./...)", "(cd impl/ts && bun run typecheck)", "bun tools/validate-docs.ts", QUEUE_CHECK];
const DATA_ACCEPTANCE = (game: string) => ["bun tools/validate-spec.ts", KNOWLEDGE_CHECK, `bun tools/promote.ts drift --game ${game} --strict`];
/** Tracked import acceptance needs no git-ignored vision candidates (drift skips artifacts without them). */
const IMPORT_ACCEPTANCE = (game: string) => [...DATA_ACCEPTANCE(game), "bun tools/rules-coverage.ts --check", "bun test impl/ts/test/content_inventory.test.ts", QUEUE_CHECK];
const IMPORT_TOUCHES = (game: string) => [`spec/provenance/${game}.json`, "spec/validation/manifest.json", IMPLEMENTATION_PATH, "spec/knowledge/coverage.json", ...KNOWLEDGE_TOUCHES, "DOCS/rulebook-compatibility-matrix.md", "tasks/BACKLOG.md", QUEUE_PATH];

/** Pack collection per record kind (as used in coverage records and provenance keys), derived from pack-lib
 *  COLLECTION_KIND. A `mode` record lives in a pack's `modes` collection unless its `mode` file holds it. Behaviours
 *  are not records the queue verifies. */
export const RECORD_COLLECTIONS: Readonly<Record<string, PackCollection>> = Object.fromEntries(PACK_COLLECTIONS
  .filter((collection) => collection !== "behaviours" && collection !== "mode").map((collection) => [COLLECTION_KIND[collection], collection]));
const KIND_OF_COLLECTION = new Map<string, string>(PACK_COLLECTIONS.filter((collection) => collection !== "behaviours").map((collection) => [collection, COLLECTION_KIND[collection]]));
const IMPORT_KINDS = new Set(["block", "action-card", "control-card"]);
const REVIEW_KINDS = new Set(["pawn-sheet", "marker-sheet", "token-sheet", "supporting-sheet", "mode-reference"]);

/** A blockedBy entry that is not a queue id: the game declares no promotion target for this kind. */
export const recipeTargetBlocker = (game: string, kind: string): string => `recipe-target:${game}/${kind}`;
/** The queue id of the pack-file item that declares `collection` in content pack `pack` (T-DATA-039). Until the pack
 *  declares the collection, validate-spec, the validation manifest and both loaders ignore its file, so an import
 *  into it waits on this item. */
export const packFileId = (pack: string, collection: string): string => `pack-file:${pack}/${collection}`;

type Draft = Omit<QueueItem, "status" | "guide" | "tasks" | "blockedBy" | "sources"> & Partial<Pick<QueueItem, "tasks" | "blockedBy" | "sources">>;
function item(draft: Draft): QueueItem {
  const blockedBy = sortedUniq(draft.blockedBy ?? []);
  return {
    id: draft.id, type: draft.type, title: draft.title, game: draft.game, priority: draft.priority,
    status: blockedBy.length ? "blocked" : "open",
    refs: Object.fromEntries(Object.entries(draft.refs).filter(([, value]) => value !== undefined && value !== "").sort(([a], [b]) => compare(a, b))),
    sources: draft.sources ?? [], tasks: sortedUniq(draft.tasks ?? []), blockedBy,
    touches: uniq(draft.touches), lane: draft.lane, acceptance: uniq(draft.acceptance), guide: guideFor(draft.type),
  };
}
const uniqSources = (sources: QueueSource[]): QueueSource[] =>
  [...new Map(sources.map((source) => [`${source.artifactId}\u0000${source.locator}`, source])).values()]
    .sort((a, b) => compare(a.artifactId, b.artifactId) || compare(a.locator, b.locator));
const assetIdOf = (entry: CoverageEntry): string => entry.id.slice("asset/".length);
/** The data file of a `<kind>/<id>` record in pack `game`: the file the pack declares for the record's collection
 *  (a mode in the pack's `mode` file resolves there), else the collection's conventional file name. */
const recordFile = (ctx: ProducerContext, game: string, record: string): string | null => {
  const [kind, ...rest] = record.split("/");
  const collection = RECORD_COLLECTIONS[kind!];
  if (!collection) return null;
  const pack = ctx.packs().get(game);
  const declared = (name: PackCollection): string | null => (pack?.files[name] ? `spec/data/${game}/${pack.files[name]!.path}` : null);
  const single = declared("mode");
  if (kind === "mode" && single && ctx.read.exists(single) && ctx.read.json<Record<string, unknown>>(single).id === rest.join("/")) return single;
  return declared(collection) ?? `spec/data/${game}/${DEFAULT_FILE[collection]}`;
};

export function interpretationGates(ctx: ProducerContext): QueueItem[] {
  return ctx.gates().map((gate) => item({
    id: gateId(gate), type: "interpretation-gate", game: gate.game, priority: 10,
    title: `Resolve unresolved interpretation ${gate.code}${gate.rule ? ` (${gate.rule.id})` : ""}`,
    refs: { module: gate.module, rule: gate.rule?.id, anchor: gate.rule?.anchor, code: gate.code },
    sources: gate.rule?.sources ?? [], tasks: [...gate.cites, ...citedTaskIds(gate.text)],
    touches: [gate.module, QUEUE_PATH], lane: gate.module,
    acceptance: ["bun tools/validate-docs.ts", QUEUE_CHECK],
  }));
}

export function implementRules(ctx: ProducerContext): QueueItem[] {
  return ctx.coverage().filter((entry) => entry.kind === "rule" && (entry.runtime === "planned" || entry.runtime === "partial")).map((entry) => {
    const ruleId = entry.id.slice("rule/".length);
    const rule = ctx.rules().get(ruleId);
    return item({
      id: `implement-rule:${ruleId}`, type: "implement-rule", game: entry.game, priority: entry.runtime === "partial" ? 20 : 30,
      title: `Implement ${ruleId}: ${entry.title}`,
      refs: { coverage: entry.id, rule: ruleId, module: rule?.module, anchor: rule?.anchor },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")), blockedBy: ctx.gatesFor(entry.gaps),
      touches: [...(rule ? [rule.module] : []), ...ENGINE_TOUCHES(entry.game), ...LEDGER_TOUCHES], lane: "engine", acceptance: ENGINE_ACCEPTANCE,
    });
  });
}

export function implementModes(ctx: ProducerContext): QueueItem[] {
  return ctx.coverage().filter((entry) => entry.kind === "mode" && (entry.runtime === "planned" || entry.runtime === "partial")).map((entry) => {
    const modeId = entry.id.slice("mode/".length);
    return item({
      id: `implement-mode:${modeId}`, type: "implement-mode", game: entry.game, priority: 40,
      title: `Implement mode ${entry.title}`, refs: { coverage: entry.id, record: `mode/${modeId}` },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")), blockedBy: ctx.gatesFor(entry.gaps),
      touches: [recordFile(ctx, entry.game, `mode/${modeId}`)!, `DOCS/rules/${entry.game}.md`, ...ENGINE_TOUCHES(entry.game), ...LEDGER_TOUCHES], lane: "engine",
      acceptance: ENGINE_ACCEPTANCE,
    });
  });
}

export function closeGaps(ctx: ProducerContext): QueueItem[] {
  return ctx.coverage().filter((entry) => entry.id.startsWith("asset/") && entry.records.length && entry.runtime === "partial").map((entry) => {
    const assetId = assetIdOf(entry);
    return item({
      id: `close-gap:${assetId}`, type: "close-gap", game: entry.game, priority: 25,
      title: `Close runtime gaps for ${entry.title} (${assetId})`,
      refs: { coverage: entry.id, asset: assetId, artifact: entry.source, record: entry.records[0] },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")), blockedBy: ctx.gatesFor(entry.gaps),
      touches: [...entry.records.flatMap((record) => recordFile(ctx, entry.game, record) ?? []), ...ENGINE_TOUCHES(entry.game), ...LEDGER_TOUCHES],
      lane: "engine", acceptance: ENGINE_ACCEPTANCE,
    });
  });
}

/** Asset id -> `<kind>/<id>` records in a recipe target that reference it (the import is done even if coverage lags). */
function claimedAssets(ctx: ProducerContext): Map<string, string[]> {
  const claimed = new Map<string, string[]>();
  const targets = new Map<string, { target: IngestTarget; kind: string }>();
  for (const recipe of ctx.recipes()) for (const profile of recipe.profiles) if (profile.target) targets.set(profile.target.path, { target: profile.target, kind: profile.kind });
  for (const { target, kind } of [...targets.values()].sort((a, b) => compare(a.target.path, b.target.path))) {
    for (const record of ctx.records(target.path, target.collection)) {
      for (const ref of Array.isArray(record.assetRefs) ? record.assetRefs as string[] : []) claimed.set(ref, [...(claimed.get(ref) ?? []), `${kind}/${String(record.id)}`]);
    }
  }
  return claimed;
}
/** Whether content pack `game` declares the recipe target's collection (a pack that does not exist declares nothing). */
const declaresTarget = (ctx: ProducerContext, game: string, target: IngestTarget): boolean =>
  ctx.packs().get(game)?.files[target.collection as PackCollection] !== undefined;
/** An import waits on the recipe target (`recipe-target:`) and then on its pack declaring the target's collection
 *  (the `pack-file:` queue item, so `next` hands out the declaration first). */
const targetBlockers = (ctx: ProducerContext, game: string, kind: string, target: IngestTarget | null): string[] =>
  !target ? [recipeTargetBlocker(game, kind)] : declaresTarget(ctx, game, target) ? [] : [packFileId(game, target.collection)];

export function importRecords(ctx: ProducerContext): QueueItem[] {
  const claimed = claimedAssets(ctx);
  return ctx.coverage().filter((entry) => entry.id.startsWith("asset/") && IMPORT_KINDS.has(entry.kind) && entry.runtime === "planned" && !entry.records.length && !claimed.has(assetIdOf(entry))).map((entry) => {
    const assetId = assetIdOf(entry);
    const target = targetFor(entry.game, entry.kind, ctx.recipes());
    const id = `import-record:${assetId}`;
    return item({
      id, type: "import-record", game: entry.game, priority: 50,
      title: `Import ${entry.kind} record ${entry.title} (${assetId})`,
      refs: { coverage: entry.id, asset: assetId, artifact: entry.source },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")), blockedBy: targetBlockers(ctx, entry.game, entry.kind, target),
      touches: [...(target ? [target.path] : []), ...IMPORT_TOUCHES(entry.game)], lane: target?.path ?? id,
      acceptance: IMPORT_ACCEPTANCE(entry.game),
    });
  });
}

/** An imported record references the asset, but the asset's implementation claim does not list it yet. */
export function linkRecords(ctx: ProducerContext): QueueItem[] {
  const claimed = claimedAssets(ctx);
  return ctx.coverage().filter((entry) => entry.id.startsWith("asset/") && !entry.records.length && claimed.has(assetIdOf(entry))).map((entry) => {
    const assetId = assetIdOf(entry);
    const records = sortedUniq(claimed.get(assetId)!);
    return item({
      id: `link-record:${assetId}`, type: "link-record", game: entry.game, priority: 55,
      title: `Link ${records.join(", ")} to ${entry.title} (${assetId}) in its implementation claim`,
      refs: { coverage: entry.id, asset: assetId, artifact: entry.source, record: records[0] },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")),
      touches: [IMPLEMENTATION_PATH, "spec/knowledge/coverage.json", QUEUE_PATH], lane: IMPLEMENTATION_PATH,
      acceptance: ["bun tools/rules-coverage.ts --check", QUEUE_CHECK],
    });
  });
}

/** The declared data files of every non-homebrew pack (library packs included, so the shared behaviours stay a queue
 *  input), in pack id then canonical collection order. Homebrew packs are provisional by design and get no queue
 *  items; a declared file that does not exist is skipped (validate-spec reports it). */
function dataFiles(ctx: ProducerContext): Array<{ pack: Pack; collection: PackCollection; path: string }> {
  return [...ctx.packs().values()].filter((pack) => pack.kind !== "homebrew").flatMap((pack) => PACK_COLLECTIONS
    .filter((collection) => pack.files[collection] !== undefined)
    .map((collection) => ({ pack, collection, path: `spec/data/${pack.id}/${pack.files[collection]!.path}` }))
    .filter(({ path }) => ctx.read.exists(path)));
}

export function verifyRecords(ctx: ProducerContext): QueueItem[] {
  const items: QueueItem[] = [];
  const byRecord = new Map<string, CoverageEntry[]>();
  for (const entry of ctx.coverage()) for (const record of entry.records) byRecord.set(record, [...(byRecord.get(record) ?? []), entry]);
  // A pack whose single mode file is accepted plays an official mode (ADR-0044): its provisional records with no
  // printed asset are pilots the official bundle leaves out, and its provisional selectable modes are experimental
  // profiles (ADR-0005). Neither has a source to verify against, so neither is a task.
  const officialPacks = new Set(dataFiles(ctx).filter(({ collection, path }) => collection === "mode" && ctx.read.json<{ provisional?: boolean }>(path).provisional !== true).map(({ pack }) => pack.id));
  for (const { pack, collection, path } of dataFiles(ctx)) {
    const game = pack.id;
    // Read every declared file, so each is a queue input; library packs (shared behaviours) hold reusable
    // behaviours, not records with sources to verify, and behaviours have no record kind.
    const data = ctx.read.json<Record<string, unknown>>(path);
    const kind = KIND_OF_COLLECTION.get(collection);
    const records = collection === "mode" ? [data] : data[collection];
    if (pack.kind === "library" || !kind || !Array.isArray(records)) continue;
    for (const record of records as Array<Record<string, unknown>>) {
      if (record.provisional !== true) continue;
      if (officialPacks.has(game) && (collection === "modes" || !(Array.isArray(record.assetRefs) && record.assetRefs.length))) continue;
      const key = `${kind}/${String(record.id)}`;
      const entries = (byRecord.get(key) ?? []).filter((entry) => entry.game === game || entry.game === "shared").sort((a, b) => compare(a.id, b.id));
      const gaps = entries.flatMap((entry) => entry.gaps);
      const provenancePath = `spec/provenance/${game}.json`;
      const provenance = ctx.read.exists(provenancePath) ? ctx.read.json<{ records?: Record<string, { sources?: QueueSource[] }> }>(provenancePath).records?.[key] : undefined;
      const assetRefs = Array.isArray(record.assetRefs) ? record.assetRefs as string[] : [];
      items.push(item({
        id: `verify-record:${key}`, type: "verify-record", game, priority: 60,
        title: `Verify provisional ${kind} ${String(record.name ?? record.id)} against its sources`,
        refs: { record: key, coverage: entries[0]?.id, asset: assetRefs[0] },
        sources: provenance?.sources?.length
          ? provenance.sources.map(({ artifactId, locator }) => ({ artifactId, locator }))
          : uniqSources(entries.flatMap((entry) => ctx.sourcesFor(entry))),
        tasks: citedTaskIds(gaps.join("\n")), blockedBy: ctx.gatesFor(gaps),
        touches: [path, provenancePath, "spec/validation/manifest.json", ...KNOWLEDGE_TOUCHES, QUEUE_PATH], lane: path,
        acceptance: [...DATA_ACCEPTANCE(game), "bun tools/rules-coverage.ts --check", "bun test", "(cd impl/go && go test ./...)", QUEUE_CHECK],
      }));
    }
  }
  return items;
}

export function reviewComponents(ctx: ProducerContext): QueueItem[] {
  return ctx.coverage().filter((entry) => entry.id.startsWith("asset/") && REVIEW_KINDS.has(entry.kind) && entry.runtime === "planned").map((entry) => {
    const assetId = assetIdOf(entry);
    return item({
      id: `review-component:${assetId}`, type: "review-component", game: entry.game, priority: 90,
      title: `Review ${entry.kind} ${entry.title} (${assetId}) and record its runtime claim`,
      refs: { coverage: entry.id, asset: assetId, artifact: entry.source },
      sources: ctx.sourcesFor(entry), tasks: citedTaskIds(entry.gaps.join("\n")),
      // Every review edits the hand-maintained implementation claims, so reviews share that file's lane.
      touches: [IMPLEMENTATION_PATH, "spec/knowledge/coverage.json", "DOCS/rulebook-compatibility-matrix.md", "tasks/BACKLOG.md", QUEUE_PATH], lane: IMPLEMENTATION_PATH,
      acceptance: ["bun tools/rules-coverage.ts --check", "bun tools/validate-docs.ts", QUEUE_CHECK],
    });
  });
}

export const OPS_PATH = "spec/engine/ops.json";
/** The parts of a spec/engine/ops.json op entry the implement-op producer reads (tools/ops-lib.ts checks the rest). */
interface CatalogOpEntry {
  id: string; status: "implemented" | "blocked" | "planned"; summary: string; rules: string[]; gaps?: string[]; dependsOn?: string[];
  port?: { surface: string; kinds: string[]; legacy: { go: string[]; ts: string[] }; order: number };
}
interface OpsCatalog {
  surfaces: Array<{ id: string; dispatch: "registry" | "legacy" }>; ops: CatalogOpEntry[];
  bindings: Array<{ surface: string; kind: string; op?: string }>;
}
/** A blockedBy entry that is not a queue id: the surface still runs its legacy dispatcher (catalog dispatch "legacy"). */
export const surfaceHookBlocker = (surface: string): string => `surface-hook:${surface}`;
export const pascal = (slug: string): string => slug.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
/** The pack whose rules.prefix starts the op's first rule; an op without rules is shared. */
const opGame = (ctx: ProducerContext, op: CatalogOpEntry): string => {
  const rule = op.rules[0];
  if (rule === undefined) return "shared";
  const pack = packByRulePrefix({ packs: ctx.packs(), errors: [] }).get(rule.split("-")[0]!);
  if (!pack) throw new Error(`${OPS_PATH} op ${op.id} cites rule ${rule}, whose prefix no content pack declares as rules.prefix`);
  return pack.id;
};
const OP_ACCEPTANCE = (op: CatalogOpEntry): string[] => [
  "bun tools/validate-spec.ts",
  `bun test impl/ts/test/ops-catalog.test.ts impl/ts/test/op-${op.id}.test.ts`,
  `(cd impl/go && go test ./internal/engine -run 'TestOpRegistryMatchesCatalog|TestOpCatalogVectors|TestBlockContentValidatorsCoverCatalog|TestOp${pascal(op.id)}')`,
  "bun test", "(cd impl/go && go test ./...)", "(cd impl/ts && bun run typecheck && bun run typecheck:tools)",
  "bun tools/verify-regression.ts",
  // A port moves behaviour verbatim: every existing golden stays byte-identical.
  ...(op.port ? [`git diff --exit-code $(git merge-base HEAD main) -- golden ':(exclude)golden/op-${op.id}.json'`] : []),
  "bun tools/validate-docs.ts", QUEUE_CHECK,
];

/**
 * One item per planned op in spec/engine/ops.json: a port of a legacy dispatcher (`port`) or a new op.
 * Blocked by planned ops it depends on, by `surface-hook:<surface>` while a surface it lands on is still
 * legacy, and by the gates its gaps cite. Ports share their surface's lane, so edits to one legacy
 * dispatcher run one at a time.
 */
export function implementOps(ctx: ProducerContext): QueueItem[] {
  if (!ctx.read.exists(OPS_PATH)) return [];
  const catalog = ctx.read.json<OpsCatalog>(OPS_PATH);
  const planned = new Set(catalog.ops.filter((op) => op.status === "planned").map((op) => op.id));
  const legacySurfaces = new Set(catalog.surfaces.filter((surface) => surface.dispatch === "legacy").map((surface) => surface.id));
  return catalog.ops.filter((op) => op.status === "planned").map((op) => {
    const snake = op.id.replaceAll("-", "_");
    const rule = op.rules[0] ? ctx.rules().get(op.rules[0]) : undefined;
    const surfaces = op.port ? [op.port.surface] : catalog.bindings.filter((binding) => binding.op === op.id).map((binding) => binding.surface);
    return item({
      id: `implement-op:${op.id}`, type: "implement-op", game: opGame(ctx, op), priority: op.port ? 70 + op.port.order : 35,
      title: op.port ? `Port ${op.port.surface} ${op.port.kinds.join("/")} onto effect op ${op.id}` : `Implement effect op ${op.id}: ${op.summary}`,
      refs: { op: op.id, rule: rule?.id, module: rule?.module, anchor: rule?.anchor },
      sources: rule?.sources ?? [], tasks: citedTaskIds((op.gaps ?? []).join("\n")),
      blockedBy: [
        ...(op.dependsOn ?? []).filter((id) => planned.has(id)).map((id) => `implement-op:${id}`),
        ...surfaces.filter((surface) => legacySurfaces.has(surface)).map(surfaceHookBlocker),
        ...ctx.gatesFor(op.gaps ?? []),
      ],
      touches: [OPS_PATH, `impl/go/internal/engine/op_${snake}.go`, `impl/go/internal/engine/op_${snake}_test.go`,
        `impl/ts/src/engine/op-${op.id}.ts`, `impl/ts/test/op-${op.id}.test.ts`, "impl/ts/src/engine/ops-index.ts", `golden/op-${op.id}.json`,
        ...(op.port ? [...op.port.legacy.go, ...op.port.legacy.ts] : []), "DOCS/parity.md", "DOCS/domain-model.md", "tasks/BACKLOG.md", QUEUE_PATH],
      lane: op.port ? `ops:${op.port.surface}` : `op:${op.id}`,
      acceptance: OP_ACCEPTANCE(op),
    });
  });
}

const liveTarget = (ctx: ProducerContext, artifact: ArtifactDrift): IngestTarget | null => {
  try { return profileForArtifact(artifact.artifactId, ctx.root).profile.target ?? null; } catch { return null; }
};

/** Live: candidate tiles no canonical record references yet (needs tmp/ vision candidates). */
export function reviewCandidates(ctx: ProducerContext): QueueItem[] {
  const covered = new Set(ctx.coverage().map((entry) => entry.id));
  return ctx.drift().flatMap((artifact) => artifact.unclaimed.map((assetId) => {
    const target = liveTarget(ctx, artifact);
    const id = `review-candidate:${assetId}`;
    return item({
      id, type: "review-candidate", game: artifact.game, priority: 50,
      title: `Review unclaimed ${artifact.analyzer} candidate ${assetId}`,
      refs: { asset: assetId, artifact: artifact.artifactId, coverage: covered.has(`asset/${assetId}`) ? `asset/${assetId}` : undefined },
      sources: [{ artifactId: artifact.artifactId, locator: `vision candidate ${assetId}` }],
      blockedBy: targetBlockers(ctx, artifact.game, artifact.analyzer, target),
      touches: [...(target ? [target.path] : []), ...IMPORT_TOUCHES(artifact.game)], lane: target?.path ?? id,
      // Live items have candidates by definition, so they also hold the import to the vision check.
      acceptance: [`bun tools/promote.ts check ${artifact.artifactId}`, ...IMPORT_ACCEPTANCE(artifact.game)],
    });
  }));
}

/** Live: canonical records whose fields disagree with their vision candidate tile. */
export function fixDrift(ctx: ProducerContext): QueueItem[] {
  return ctx.drift().flatMap((artifact) => artifact.records.filter((record) => record.findings.length).map((record) => {
    const target = liveTarget(ctx, artifact);
    const id = `fix-drift:${record.assetId}`;
    return item({
      id, type: "fix-drift", game: artifact.game, priority: record.provisional ? 45 : 15,
      title: `Reconcile ${record.provisional ? "provisional" : "verified"} ${artifact.analyzer} ${record.id} with its candidate (${record.findings.map((finding) => finding.field).join(", ")})`,
      refs: { record: `${artifact.analyzer}/${record.id}`, asset: record.assetId, artifact: artifact.artifactId },
      sources: [{ artifactId: artifact.artifactId, locator: `vision candidate ${record.assetId}` }],
      touches: [...(target ? [target.path] : []), `spec/provenance/${artifact.game}.json`, "spec/validation/manifest.json", ...KNOWLEDGE_TOUCHES, QUEUE_PATH], lane: target?.path ?? id,
      acceptance: [...DATA_ACCEPTANCE(artifact.game), "bun test", QUEUE_CHECK],
    });
  }));
}

/**
 * One item per recipe promotion target whose collection pack `<recipe.game>` does not declare (T-DATA-039): declare
 * the collection with `bun tools/scaffold.ts pack-file <pack> <collection>`, which writes the empty file, its
 * pack.json declaration and its provenance entry. The import-record and review-candidate items of that target are
 * blocked by this item's id. Several profiles naming one collection give one item.
 */
export function packFileItems(ctx: ProducerContext): QueueItem[] {
  const pending = new Map<string, { pack: string; collection: PackCollection; path: string }>();
  for (const recipe of [...ctx.recipes()].sort((a, b) => compare(a.game, b.game))) {
    for (const profile of recipe.profiles) {
      const target = profile.target;
      if (!target || declaresTarget(ctx, recipe.game, target)) continue;
      if (!(PACK_COLLECTIONS as readonly string[]).includes(target.collection)) throw new Error(`spec/ingest/${recipe.game}.recipe.json: ${profile.role} target collection ${target.collection} is not a content-pack collection (${PACK_COLLECTIONS.join(", ")})`);
      const id = packFileId(recipe.game, target.collection);
      if (!pending.has(id)) pending.set(id, { pack: recipe.game, collection: target.collection as PackCollection, path: target.path });
    }
  }
  return [...pending.entries()].map(([id, { pack, collection, path }]) => item({
    id, type: "pack-file", game: pack, priority: 45,
    title: `Declare the ${collection} file of pack ${pack}`,
    refs: { pack, collection },
    touches: [`spec/data/${pack}/pack.json`, path, `spec/provenance/${pack}.json`, "spec/validation/manifest.json", ...KNOWLEDGE_TOUCHES, QUEUE_PATH],
    lane: `spec/data/${pack}/pack.json`,
    acceptance: ["bun tools/validate-spec.ts", KNOWLEDGE_CHECK, "bun test impl/ts/src/data", "(cd impl/go && go test ./internal/data)", QUEUE_CHECK],
  }));
}

export interface Producer { type: string; live: boolean; produce: (ctx: ProducerContext) => QueueItem[] }
/** Ordered producer registry. New producers are appended; existing entries are never reordered. */
export const PRODUCERS: Producer[] = [
  { type: "interpretation-gate", live: false, produce: interpretationGates },
  { type: "implement-rule", live: false, produce: implementRules },
  { type: "implement-mode", live: false, produce: implementModes },
  { type: "close-gap", live: false, produce: closeGaps },
  { type: "import-record", live: false, produce: importRecords },
  { type: "link-record", live: false, produce: linkRecords },
  { type: "verify-record", live: false, produce: verifyRecords },
  { type: "review-component", live: false, produce: reviewComponents },
  { type: "implement-op", live: false, produce: implementOps },
  { type: "review-candidate", live: true, produce: reviewCandidates },
  { type: "fix-drift", live: true, produce: fixDrift },
  { type: "pack-file", live: false, produce: packFileItems },
];

const byPriority = (a: QueueItem, b: QueueItem): number => a.priority - b.priority || compare(a.id, b.id);
const countBy = (items: QueueItem[], key: (item: QueueItem) => string): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const value of items.map(key).sort(compare)) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
};

/** Run producers and return sorted items. Throws on duplicate ids. */
export function produceItems(ctx: ProducerContext, options: { live?: boolean; producers?: Producer[] } = {}): QueueItem[] {
  const items = (options.producers ?? PRODUCERS).filter((producer) => !producer.live || options.live).flatMap((producer) => producer.produce(ctx));
  const seen = new Set<string>();
  for (const entry of items) {
    if (seen.has(entry.id)) throw new Error(`duplicate work-queue id ${entry.id}`);
    seen.add(entry.id);
  }
  return items.sort(byPriority);
}

/** The tracked queue (no live producers): deterministic for identical inputs. */
export function buildQueue(root = repoRoot, producers = PRODUCERS): WorkQueue {
  const ctx = new ProducerContext(root);
  const items = produceItems(ctx, { producers });
  // Every item's game is a content pack (the shared library pack included); the schema only constrains its shape.
  for (const entry of items) if (!ctx.packs().has(entry.game)) throw new Error(`work-queue item ${entry.id} has game ${entry.game}, which is not a content pack; every game is a spec/data/<pack>/ directory with a pack.json`);
  return {
    queueVersion: 1, generatedBy: "tools/work-queue.ts", inputs: ctx.read.list(),
    counts: { byType: countBy(items, (entry) => entry.type), byGame: countBy(items, (entry) => entry.game), byStatus: countBy(items, (entry) => entry.status) },
    items,
  };
}

export const serializeQueue = (queue: WorkQueue): string => `${JSON.stringify(queue, null, 2)}\n`;

/** Items from the tracked queue file plus, with live, the live producers. */
export function loadItems(root = repoRoot, options: { live?: boolean } = {}): QueueItem[] {
  const tracked = existsSync(join(root, QUEUE_PATH)) ? (JSON.parse(readFileSync(join(root, QUEUE_PATH), "utf8")) as WorkQueue).items : [];
  if (!options.live) return tracked;
  const ctx = new ProducerContext(root);
  return [...tracked, ...produceItems(ctx, { live: true, producers: PRODUCERS.filter((producer) => producer.live) })].sort(byPriority);
}

export interface ItemFilter { type?: string; game?: string; status?: string }
export const filterItems = (items: QueueItem[], filter: ItemFilter): QueueItem[] =>
  items.filter((entry) => (!filter.type || entry.type === filter.type) && (!filter.game || entry.game === filter.game) && (!filter.status || entry.status === filter.status));

/** First open item whose queue-id blockers are all gone and whose lane is not busy. */
export function nextItem(items: QueueItem[], filter: ItemFilter & { busy?: string[] } = {}): QueueItem | null {
  const ids = new Set(items.map((entry) => entry.id));
  const busy = new Set(filter.busy ?? []);
  return filterItems([...items].sort(byPriority), { type: filter.type, game: filter.game })
    .find((entry) => entry.status === "open" && !busy.has(entry.lane) && !entry.blockedBy.some((blocker) => ids.has(blocker))) ?? null;
}

/** Closest ids to a mistyped one: substring matches first, then by edit distance. */
export function suggestIds(query: string, ids: string[], limit = 5): string[] {
  const distance = (a: string, b: string): number => {
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
    return previous[b.length]!;
  };
  const lower = query.toLowerCase();
  return ids.map((id) => ({ id, score: id.toLowerCase().includes(lower) ? -1 : distance(lower, id.toLowerCase()) }))
    .sort((a, b) => a.score - b.score || compare(a.id, b.id)).slice(0, limit).map((entry) => entry.id);
}

/** Guide anchors (type sections) missing from DOCS/work-queue.md. */
export function missingGuides(root = repoRoot, types = PRODUCERS.map((producer) => producer.type)): string[] {
  const path = join(root, GUIDE_PATH);
  if (!existsSync(path)) return types.map(guideFor);
  const anchors = markdownAnchors(readFileSync(path, "utf8"));
  return types.filter((type) => !anchors.has(type)).map(guideFor);
}

