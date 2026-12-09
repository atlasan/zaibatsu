#!/usr/bin/env bun
// One-screen project status for people and agents. Read-only: it summarizes the committed ledgers (rules coverage,
// work queue, backlog, packs) and the two mirrors without rebuilding anything. Run `bun tools/verify.ts docs` first
// if the generated files may be stale.
//
//   bun tools/status.ts          human summary
//   bun tools/status.ts --json   the same numbers as JSON
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { repoRoot } from "./ingest-lib.ts";
import { readPackRegistry } from "./pack-lib.ts";

type Counts = Record<string, number>;
const tally = <T>(items: readonly T[], key: (item: T) => string): Counts =>
  items.reduce<Counts>((acc, item) => { const k = key(item); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
const readJson = <T>(root: string, path: string): T => JSON.parse(readFileSync(join(root, path), "utf8")) as T;

/** Checkbox states per backlog `##` section, and open (`[ ]`/`[~]`) task ids per `T-AREA` prefix. */
export function backlogSummary(text: string): { sections: { title: string; todo: number; doing: number; done: number }[]; openByArea: Counts } {
  const sections: { title: string; todo: number; doing: number; done: number }[] = [];
  const openByArea: Counts = {};
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) { sections.push({ title: heading[1]!.trim(), todo: 0, doing: 0, done: 0 }); continue; }
    const box = /^\s*- \[([ ~x])\]/.exec(line);
    if (!box || !sections.length) continue;
    const section = sections.at(-1)!;
    if (box[1] === "x") { section.done++; continue; }
    if (box[1] === "~") section.doing++; else section.todo++;
    const area = /\*\*T-([A-Z]+(?:-[A-Z]+)*)-\d+/.exec(line)?.[1] ?? "untagged";
    openByArea[area] = (openByArea[area] ?? 0) + 1;
  }
  return { sections, openByArea };
}

/** Non-test and test line counts for every file with `ext` under `dir`, skipping node_modules. */
export function lineCounts(dir: string, ext: string, isTest: (path: string) => boolean): { files: number; src: number; test: number } {
  const out = { files: 0, src: 0, test: 0 };
  const walk = (path: string) => {
    for (const name of readdirSync(path)) {
      if (name === "node_modules") continue;
      const full = join(path, name);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!name.endsWith(ext)) continue;
      const lines = readFileSync(full, "utf8").split("\n").length;
      out.files++;
      if (isTest(full)) out.test += lines; else out.src += lines;
    }
  };
  walk(dir);
  return out;
}

function git(root: string, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", ...args], { cwd: root, stderr: "ignore" });
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : "";
}

export function collectStatus(root = repoRoot) {
  const coverage = readJson<{ entries: { game: string; kind: string; sourceStatus: string; runtime: string }[] }>(root, "spec/knowledge/coverage.json").entries;
  const queue = readJson<{ counts: { byType: Counts; byStatus: Counts; byGame: Counts }; items: { type: string; status: string }[] }>(root, "tasks/queue.json");
  const registry = readPackRegistry(root);
  const byGame: Record<string, { total: number; implemented: number; partial: number; verified: number }> = {};
  for (const entry of coverage) {
    const game = (byGame[entry.game] ??= { total: 0, implemented: 0, partial: 0, verified: 0 });
    game.total++;
    if (entry.runtime === "implemented") game.implemented++;
    if (entry.runtime === "partial") game.partial++;
    if (entry.sourceStatus === "verified") game.verified++;
  }
  const dirty = git(root, "status", "--porcelain");
  return {
    git: { branch: git(root, "rev-parse", "--abbrev-ref", "HEAD"), head: git(root, "log", "-1", "--format=%h %s"), changedFiles: dirty ? dirty.split("\n").length : 0 },
    coverage: { total: coverage.length, byRuntime: tally(coverage, (e) => e.runtime), bySource: tally(coverage, (e) => e.sourceStatus), byGame },
    queue: { total: queue.items.length, byStatus: queue.counts.byStatus, openByType: tally(queue.items.filter((i) => i.status === "open"), (i) => i.type) },
    backlog: backlogSummary(readFileSync(join(root, "tasks/BACKLOG.md"), "utf8")),
    packs: [...registry.packs.values()].map((pack) => `${pack.id} (${pack.kind})`).sort(),
    mirrors: {
      go: lineCounts(join(root, "impl/go"), ".go", (p) => p.endsWith("_test.go")),
      ts: lineCounts(join(root, "impl/ts"), ".ts", (p) => p.endsWith(".test.ts") || relative(join(root, "impl/ts"), p).startsWith("test")),
    },
  };
}

const pct = (n: number, d: number): string => (d ? `${Math.round((100 * n) / d)}%` : "-");
const pairs = (counts: Counts): string => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");

export function render(s: ReturnType<typeof collectStatus>): string[] {
  const lines = [`branch ${s.git.branch} @ ${s.git.head}${s.git.changedFiles ? ` (${s.git.changedFiles} changed files)` : " (clean)"}`, ""];
  lines.push(`rules coverage: ${s.coverage.total} items · runtime ${pairs(s.coverage.byRuntime)} · source ${pairs(s.coverage.bySource)}`);
  for (const [game, g] of Object.entries(s.coverage.byGame).sort()) {
    lines.push(`  ${game.padEnd(14)} ${String(g.implemented).padStart(3)}/${String(g.total).padEnd(3)} implemented (${pct(g.implemented, g.total).padStart(4)}), ${g.partial} partial, ${g.verified} source-verified`);
  }
  lines.push("", `work queue: ${s.queue.total} items · ${pairs(s.queue.byStatus)}`, `  open by type: ${pairs(s.queue.openByType)}`, `  next: bun tools/work-queue.ts next`);
  lines.push("", "backlog (todo / in progress / done):");
  for (const section of s.backlog.sections.filter((x) => x.todo + x.doing + x.done)) lines.push(`  ${String(section.todo).padStart(3)} / ${String(section.doing).padStart(3)} / ${String(section.done).padStart(3)}  ${section.title}`);
  lines.push(`  open ids by area: ${pairs(s.backlog.openByArea)}`);
  lines.push("", `packs: ${s.packs.join(", ")}`);
  const { go, ts } = s.mirrors;
  lines.push(`mirrors: go ${go.src} src + ${go.test} test lines (${go.files} files) · ts ${ts.src} src + ${ts.test} test lines (${ts.files} files)`);
  return lines;
}

if (import.meta.main) {
  const status = collectStatus();
  console.log(process.argv.includes("--json") ? JSON.stringify(status, null, 2) : render(status).join("\n"));
}
